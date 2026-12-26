import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {registerHooks} from 'node:module'
import {DB_DIRECTORY,DB_NAME,DB_RELATIVE_PATH,LEGACY_DB_NAME,LEGACY_DB_RELATIVE_PATH,fresh,schema} from '../src/core.ts'
import {DatabaseConflict,databaseState,migrateLegacyTableNames} from '../src/databaseMigration.ts'
import {matchesLibraryPath} from '../src/libraryRoot.ts'
import {findPermanentlyMissingIds} from '../src/scanCleanup.ts'

// Use the public plugin entry points against an in-memory SQLite host. No Pixcall
// installation, actual library, network, photo files, or on-disk DB needed.
const mockSdk='data:text/javascript,export default {}'
const sdk=(await import(mockSdk)).default
const src=new URL('../src/',import.meta.url).href
const hooks=registerHooks({
  resolve(specifier,context,next){
    if(context.parentURL?.startsWith(src)){
      if(specifier==='pixcall')return {url:mockSdk,shortCircuit:true}
      if(specifier==='./i18n')return {url:'data:text/javascript,export const t=key=>key',shortCircuit:true}
      if(specifier.startsWith('.')&&!specifier.endsWith('.ts'))return next(specifier+'.ts',context)
    }
    return next(specifier,context)
  }
})
const {authorize,bootstrap,connect,isAuthorized,resetAuthorization}=await import('../src/sqliteClient.ts')
const {folderImages,scan,saveScan}=await import('../src/data.ts')
hooks.deregister()

const file=(name,size=4096)=>({name,size,kind:'file'})
const context=(path="E:\\Alice's Photos",platform='win32')=>({library:{path},env:{platform}})
function fixture(t,files=[file(DB_NAME)]){
  resetAuthorization()
  const db=new DatabaseSync(':memory:')
  t.after(()=>{resetAuthorization();db.close()})
  const ctx=context()
  const dir={kind:'directory',id:'chosen'}
  const state={active:ctx,selected:ctx.library.path,opens:[],writes:[],removals:[],files}
  const conn={
    async query(sql,params=[]){return db.prepare(sql).all(...params)},
    async run(sql,params=[]){return {rowsAffected:db.prepare(sql).run(...params).changes}},
    async close(){}
  }
  sdk.getContext=async()=>state.active
  sdk.fs={
    async showOpenDialog(){return {canceled:false,handles:[dir]}},
    async resolvePath(handle,path){
      assert.equal(handle,dir)
      return path?state.selected+'\\'+path.replaceAll('/','\\'):state.selected
    },
    async stat(handle,path){assert.equal(path,'.pixcall');return {isDirectory:true}},
    async readdir(handle,path){assert.equal(path,DB_DIRECTORY);return state.files},
    async rm(...args){state.removals.push(args)}
  }
  sdk.zip={async extractEntry(...args){state.writes.push(args);files.push(file(DB_NAME,0))}}
  sdk.sqlite={async open(handle,path){
    assert.equal(handle,dir)
    state.opens.push(path)
    if(path===DB_RELATIVE_PATH)return conn
    assert.equal(path,LEGACY_DB_RELATIVE_PATH)
    return {
      async run(sql){
        assert.equal(sql,"VACUUM INTO 'E:\\Alice''s Photos\\.pixcall\\database\\"+DB_NAME+"'")
        files.push(file(DB_NAME))
        db.exec(schema.replace('dodophotos_geo','dodomap_geo'))
      },
      async close(){}
    }
  }}
  return {ctx,state,db,conn,async open(){await authorize(ctx);return (await connect(ctx)).connection}}
}

test('library root comparison: absolute Windows, UNC, macOS and invalid paths',()=>{
  assert.ok(matchesLibraryPath(context('D:\\A\\B'),'d:/a/b/'))
  assert.ok(matchesLibraryPath(context('D:\\A\\B'),'\\\\?\\D:\\A\\B'))
  assert.ok(matchesLibraryPath(context('\\\\share\\disk\\A'),'\\\\?\\UNC\\Share\\disk\\a\\'))
  assert.ok(matchesLibraryPath(context('/Users/A/Photos','darwin'),'/Users/A/Photos/'))
  assert.ok(!matchesLibraryPath(context('/Users/A/Photos','darwin'),'/users/A/Photos'))
  assert.ok(!matchesLibraryPath(context('/Users/A/Photos','darwin'),'/Users/A\\Photos'))
  for(const bad of ['','relative','C:','C:/A/../B','\\\\.\\disk\\name']){
    assert.ok(!matchesLibraryPath(context(bad),bad))
  }
})

test('folder listing accepts the same Windows library and rejects a switch during the final page',async t=>{
  const {ctx,state}=fixture(t)
  const folders=[{id:'f',parentId:'root',name:'Album',inTrash:false}]
  const entry={id:'item',parentId:'f',mediaType:'image'}
  const read=()=>folderImages(ctx,folders,'f',new AbortController().signal)
  state.active=context("e:/alice's photos/")
  sdk.entries={async list(){return {entries:[entry],nextCursor:null}}}
  assert.deepEqual(await read(),[entry])
  sdk.entries.list=async()=>{state.active=context('D:\\Changed');return {entries:[entry],nextCursor:null}}
  await assert.rejects(read(),/libraryChanged/)
})

test('wrong .pixcall root, unreadable handle or switch during authorization cannot bind',async t=>{
  const {ctx,state}=fixture(t)
  state.selected='E:\\Another Library'
  await assert.rejects(authorize(ctx),{code:'needAuth'})
  state.selected=ctx.library.path
  state.active=context('E:\\Switched')
  await assert.rejects(authorize(ctx),{code:'needAuth'})
  state.active=ctx
  sdk.fs.resolvePath=async()=>{throw Error('offline')}
  await assert.rejects(authorize(ctx),{code:'needAuth'})
  assert.equal(isAuthorized(ctx),false)
  assert.deepEqual(state.opens,[])
})

test('recheck before opening or extracting, and never bootstrap after a permission failure',async t=>{
  const {ctx,state}=fixture(t,[])
  await authorize(ctx)
  state.selected='E:\\Other'
  await assert.rejects(connect(ctx),{code:'needAuth'})
  state.selected=ctx.library.path
  await assert.rejects(connect(ctx),{code:'needBootstrap'})
  sdk.fs.showOpenDialog=async()=>{state.active=context('E:\\Other');return {handles:[file('bootstrap.zip')]}}
  await assert.rejects(bootstrap(ctx),{code:'needAuth'})
  state.active=ctx
  sdk.fs.readdir=async()=>{throw Error('permission denied')}
  await assert.rejects(bootstrap(ctx),/permission denied/)
  assert.deepEqual(state.writes,[])
  assert.deepEqual(state.opens,[])
})

test('new blank template is valid; a database created while choosing the ZIP is not overwritten',async t=>{
  const {ctx,state}=fixture(t,[])
  await authorize(ctx)
  const zip=file('bootstrap.zip')
  sdk.fs.showOpenDialog=async()=>{state.files.push(file(DB_NAME));return {handles:[zip]}}
  await bootstrap(ctx)
  assert.deepEqual(state.writes,[])
  state.files.length=0
  sdk.fs.showOpenDialog=async()=>({handles:[zip]})
  await bootstrap(ctx)
  assert.equal(state.writes.length,1)
  assert.equal(state.writes[0][3],DB_RELATIVE_PATH)
  await (await connect(ctx)).connection.close()
})

test('legacy snapshot is only imported once and preserves rollback database and sidecars',async t=>{
  const legacyFiles=[LEGACY_DB_NAME,LEGACY_DB_NAME+'-wal',LEGACY_DB_NAME+'-shm'].map(name=>file(name))
  const {ctx,state,open}=fixture(t,[...legacyFiles])
  await (await open()).close()
  await (await connect(ctx)).connection.close()
  assert.deepEqual(state.opens,[LEGACY_DB_RELATIVE_PATH,DB_RELATIVE_PATH,DB_RELATIVE_PATH])
  assert.deepEqual(state.removals,[])
  assert.deepEqual(state.files.slice(0,3),legacyFiles)
})

test('legacy name collisions and abandoned journals fail before unsafe initialization',async t=>{
  const {open,state,db,conn}=fixture(t,[file(DB_NAME,0),file(LEGACY_DB_NAME)])
  await assert.rejects(open(),/databaseConflict/)
  assert.deepEqual(state.opens,[])
  assert.throws(()=>databaseState([file(DB_NAME+'-wal')],true),DatabaseConflict)
  db.exec('CREATE TABLE dodomap_geo(a);CREATE TABLE dodophotos_geo(a);CREATE TABLE face_scans(a)')
  await assert.rejects(migrateLegacyTableNames(conn),DatabaseConflict)
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='face_scans'").get().n,1)
})

const good={entry_id:'photo',fingerprint:'v1',lat:31,lng:121,status:'ok',error:'',scanned_at:'earlier',
  camera_make:'Canon',camera_model:'R5',lens_model:'RF',taken_at:'2026-09-06',metadata_scanned:1}
test('same-file failed refresh retains GPS and EXIF, retries, and never owns manual edits',async t=>{
  const {open,ctx}=fixture(t)
  const store=await open()
  await saveScan(store,good)
  await store.saveManual(good.entry_id,good.fingerprint,20,80)
  const entry={id:good.entry_id,name:'test.jpg',contentHash:'v1',size:1}
  const failure=await scan({...ctx,current:{entry,originalUrl:'data:image/jpeg,'}},entry,new AbortController().signal)
  assert.equal(failure.status,'error')
  assert.equal(failure.error,'emptyOriginal')
  for(let retry=0;retry<2;retry++){
    const saved=await saveScan(store,failure)
    assert.equal(saved.status,'error')
    assert.equal(saved.metadata_scanned,0)
    assert.equal(fresh(entry,saved),false)
    assert.ok(!('manual_lat' in saved)&&!('manual_lng' in saved))
    for(const field of ['lat','lng','camera_make','camera_model','lens_model','taken_at'])assert.equal(saved[field],good[field])
  }
  const changed=await saveScan(store,{...failure,fingerprint:'v2'})
  assert.equal(changed.lat,null)
  assert.equal(changed.camera_make,'')
  const row=(await store.readRows([entry])).photo
  assert.deepEqual([row.manual_lat,row.manual_lng],[20,80])
  await saveScan(store,good)
  const absent=await saveScan(store,{...failure,status:'no_gps',error:'',metadata_scanned:1})
  assert.equal(absent.lat,null)
  assert.ok(fresh(entry,absent))
})

const box={x:1,y:1,width:4,height:4,confidence:0.9,embedding:'test'}
test('cross-index cleanup includes face-only records and rolls back a later batch',async t=>{
  const {open,db}=fixture(t)
  const store=await open()
  await saveScan(store,good)
  await store.faces.saveScan('photo','v1','m',[box])
  await store.faces.saveScan('trash','v1','m',[box])
  await store.faces.saveScan('detection-only','v1','m',[box])
  db.exec("DELETE FROM dodophotos_face_scans WHERE entry_id='detection-only'")
  for(let i=0;i<201;i++)await store.faces.saveScan('scan-'+i,'v1','m',[])
  const tracked=await store.listTrackedIds()
  assert.equal(tracked.length,204)
  const {deletable}=await findPermanentlyMissingIds(tracked,{
    async list(){return {entries:[{id:'other'}],nextCursor:null}},
    async getByIds(ids){return ids.includes('trash')?[{id:'trash',isDeleted:true}]:[]}
  },async()=>{})
  assert.equal(deletable.length,203)
  db.exec("CREATE TRIGGER fail_last BEFORE DELETE ON dodophotos_face_scans WHEN OLD.entry_id='scan-99' BEGIN SELECT RAISE(ABORT,'write failed');END")
  await assert.rejects(store.deletePermanentlyMissing(deletable),/write failed/)
  assert.deepEqual(await store.listTrackedIds(),tracked)
  assert.equal((await store.readRows([{id:'photo'}])).photo.lat,31)
  assert.equal((await store.faces.listFaces()).length,3)
  db.exec('DROP TRIGGER fail_last')
  assert.equal(await store.deletePermanentlyMissing([...deletable,'photo','unknown']),203)
  assert.deepEqual(await store.listTrackedIds(),['trash'])
  assert.equal(await store.deletePermanentlyMissing(deletable),0)
})

test('confirmed face reset is atomic and scoped to face tables',async t=>{
  const {open,db}=fixture(t)
  const store=await open()
  await saveScan(store,good)
  await store.faces.saveScan('photo','v1','m',[box])
  const person=await store.faces.addPerson('Alice')
  await store.faces.assignFace('photo:0',person)
  db.exec("CREATE TRIGGER fail_person BEFORE DELETE ON dodophotos_face_persons BEGIN SELECT RAISE(ABORT,'disk full');END")
  await assert.rejects(store.faces.clearAll(),/disk full/)
  assert.equal((await store.faces.listPeople()).length,1)
  assert.ok((await store.faces.readScans(['photo'])).photo)
  db.exec('DROP TRIGGER fail_person')
  await store.faces.clearAll()
  await store.faces.clearAll()
  for(const table of ['detections','scans','persons']){
    assert.equal(db.prepare('SELECT COUNT(*) n FROM dodophotos_face_'+table).get().n,0)
  }
  assert.equal((await store.readRows([{id:'photo'}])).photo.lat,31)
})
