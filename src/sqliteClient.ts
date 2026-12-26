import pixcall,{type DirectoryHandle,type Entry,type PluginContext,type SqliteConnection} from 'pixcall'
import {DB_DIRECTORY,DB_RELATIVE_PATH,DB_NAME,LEGACY_DB_RELATIVE_PATH,normalizeGeoRow,schema,upsert,metadataColumns,type Geo,type GeoScan} from './core'
import {t} from './i18n'
import {FaceStore,faceEntryTables,initFaceSchema} from './modules/faces/store'
import {PlaceStore,initPlaceSchema} from './modules/places/store'
import {DatabaseConflict,databaseState,migrateLegacyTableNames} from './databaseMigration'
import {isWindows,matchesLibraryPath,sameLibrary} from './libraryRoot'
import {idBatches,withWriteTransaction} from './sqliteTransaction'

// The host refuses sqlite.open() on a path that is not an existing file
// (`SQLite path must resolve to a file`) and keeps at most 5 connections.
// So: authorize once per session, open -> work -> close, never hold idle.
const UPSERT_MANUAL=`INSERT INTO dodophotos_geo (entry_id,fingerprint,status,error,scanned_at,manual_lat,manual_lng) VALUES (?,?,'pending','','',?,?)
 ON CONFLICT(entry_id) DO UPDATE SET manual_lat=excluded.manual_lat,manual_lng=excluded.manual_lng`

export type DatabaseErrorCode='needAuth'|'needBootstrap'|'cancelled'
export class DatabaseError extends Error {
  code:DatabaseErrorCode
  constructor(code:DatabaseErrorCode,message:string){super(message);this.code=code}
}

export type Database={
  faces:FaceStore
  places:PlaceStore
  readRows(entries:Entry[]):Promise<Record<string,Geo>>
  saveScan(row:GeoScan):Promise<GeoScan>
  saveManual(entryId:string,fingerprint:string,lat:number|null,lng:number|null):Promise<void>
  listTrackedIds():Promise<string[]>
  deletePermanentlyMissing(ids:string[]):Promise<number>
  close():Promise<void>
}

// Handle is opaque and session-scoped: it cannot be persisted across restarts.
let handle:DirectoryHandle|null=null
let handleLibraryPath=''

export function resetAuthorization(){handle=null;handleLibraryPath=''}

export function isAuthorized(context:PluginContext){return !!handle&&matchesLibraryPath(context,handleLibraryPath)}

async function verifyRoot(context:PluginContext,dir:DirectoryHandle){
  const expected=new DatabaseError('needAuth',t('expectedDirectory')+context.library.path)
  try{
    const resolved=await pixcall.fs.resolvePath(dir)
    if(!matchesLibraryPath(context,resolved)||!(await pixcall.fs.stat(dir,'.pixcall')).isDirectory)throw expected
  }catch{throw expected}
  if(!sameLibrary(context,await pixcall.getContext()))throw new DatabaseError('needAuth',t('libraryChanged'))
}

async function currentHandle(context:PluginContext){
  const dir=handle
  if(!dir||!isAuthorized(context))throw new DatabaseError('needAuth',t('authorizationNeeded'))
  await verifyRoot(context,dir)
  if(dir!==handle)throw new DatabaseError('needAuth',t('authorizationNeeded'))
  return dir
}

function databaseError(error:unknown){
  return error instanceof DatabaseConflict?new Error(t('databaseConflict')):error
}

async function databaseFiles(context:PluginContext,dir:DirectoryHandle){
  // Never turn an I/O or permission failure into "missing": bootstrap writes a file.
  const entries=await pixcall.fs.readdir(dir,DB_DIRECTORY)
  try{return databaseState(entries,isWindows(context))}
  catch(error){throw databaseError(error)}
}

function sqlString(value:string){return "'"+value.replace(/'/g,"''")+"'"}
async function copyLegacyDatabase(context:PluginContext,dir:DirectoryHandle){
  // SQLite snapshots committed WAL content as well. Leave the legacy database
  // and its sidecars under SQLite's control; never unlink the rollback copy.
  const databaseDir=await pixcall.fs.resolvePath(dir,DB_DIRECTORY)
  const separator=isWindows(context)?'\\':'/'
  const destination=databaseDir.replace(isWindows(context)?/[\\/]+$/:/\/+$/,'')+separator+DB_NAME
  const legacy=await pixcall.sqlite.open(dir,LEGACY_DB_RELATIVE_PATH)
  try{
    await legacy.run('VACUUM INTO '+sqlString(destination))
  }finally{await legacy.close()}
}

/** Ask the user for the library root folder and verify it really is one. */
export async function authorize(context:PluginContext):Promise<void>{
  const result=await pixcall.fs.showOpenDialog({
    title:t('chooseDirectory'),
    defaultPath:context.library.path,
    properties:['openDirectory']
  })
  if(result.canceled)throw new DatabaseError('cancelled',t('authorizationCancelled'))
  const dir=result.handles.find(item=>item.kind==='directory')
  if(!dir)throw new DatabaseError('cancelled',t('directoryRequired'))
  await verifyRoot(context,dir)
  handle=dir
  handleLibraryPath=context.library.path
}

/**
 * Folder that holds this plugin's own files, when the host serves the page from
 * disk. Used only to pre-point the bootstrap dialog at the bundled zip.
 */
function pageDirectory(){
  try{
    const url=new URL(location.href)
    if(url.protocol!=='file:')return undefined
    const path=decodeURIComponent(url.pathname).replace(/\/[^/]*$/,'')
    if(/^\/[a-z]:\//i.test(path))return path.slice(1).replace(/\//g,'\\')
    return path||undefined
  }catch{return undefined}
}

/**
 * Create the database file from the zip shipped with the plugin.
 * The host exposes no write API, and getHandleForFile() rejects in-memory Files,
 * so the user has to point at bootstrap.zip once per new library.
 */
export async function bootstrap(context:PluginContext):Promise<void>{
  const dir=await currentHandle(context)
  if(await databaseFiles(context,dir)!=='missing')return
  const result=await pixcall.fs.showOpenDialog({
    title:t('bootstrapPick'),
    defaultPath:pageDirectory(),
    properties:['openFile'],
    filters:[{name:'ZIP',extensions:['zip']}]
  })
  if(result.canceled)throw new DatabaseError('cancelled',t('authorizationCancelled'))
  const zipHandle=result.handles.find(item=>item.kind==='file')
  if(!zipHandle)throw new DatabaseError('cancelled',t('bootstrapPick'))
  // A modal dialog can outlive the active library or another plugin instance.
  if(await currentHandle(context)!==dir)throw new DatabaseError('needAuth',t('libraryChanged'))
  if(await databaseFiles(context,dir)!=='missing')return
  try{
    await pixcall.zip.extractEntry(zipHandle,'template.sqlite',dir,DB_RELATIVE_PATH)
  }catch(e){
    throw new Error(`${t('bootstrapFailed')} ${e instanceof Error?e.message:String(e)}`)
  }
  if(await databaseFiles(context,dir)!=='current')throw new Error(t('bootstrapFailed'))
}

// SQL identifiers are fixed schema constants. UNION de-duplicates photos found
// in both indexes and includes face-only entries, even zero-face scan records.
const trackedTables=['dodophotos_geo',...faceEntryTables]
async function trackedIds(connection:SqliteConnection,batch?:{ids:string[];placeholders:string}){
  const filter=batch?` WHERE entry_id IN (${batch.placeholders})`:''
  const sql=trackedTables.map(table=>`SELECT entry_id FROM ${table}${filter}`).join(' UNION ')
  const params=batch?trackedTables.flatMap(()=>batch.ids):[]
  const rows=await connection.query<{entry_id:string}>(sql,params)
  return rows.map(row=>row.entry_id)
}

function wrap(connection:SqliteConnection):Database{
  const faces=new FaceStore(connection)
  return {
    faces,
    places:new PlaceStore(connection),
    async readRows(entries){
      const ids=entries.map(entry=>entry.id),rows:Geo[]=[]
      for(const batch of idBatches(ids)){
        const found=await connection.query<Geo>(`SELECT * FROM dodophotos_geo WHERE entry_id IN (${batch.placeholders})`,batch.ids)
        rows.push(...found)
      }
      return Object.fromEntries(rows.map(row=>[row.entry_id,normalizeGeoRow(row)]))
    },
    async saveScan(input){
      const row=input.status==='error'?{...input,metadata_scanned:0}:input
      await connection.run(upsert,[row.entry_id,row.fingerprint,row.lat,row.lng,row.status,row.error,row.scanned_at,
        row.camera_make,row.camera_model,row.lens_model,row.taken_at,row.metadata_scanned])
      if(row.status!=='error')return row
      // Read back only on a failed scan: SQL may have kept known GPS and EXIF.
      const [stored]=await connection.query<Geo>('SELECT * FROM dodophotos_geo WHERE entry_id=?',[row.entry_id])
      if(!stored)return row
      const {manual_lat,manual_lng,...saved}=normalizeGeoRow(stored)
      return {...row,...saved}
    },
    async saveManual(entryId,fingerprint,lat,lng){
      await connection.run(UPSERT_MANUAL,[entryId,fingerprint,lat,lng])
    },
    listTrackedIds(){return trackedIds(connection)},
    async deletePermanentlyMissing(ids){
      if(!ids.length)return 0
      // Only IDs verified against the complete library and getByIds reach here.
      // Keep manual names and places; no Pixcall files are modified.
      return withWriteTransaction(connection,async()=>{
        const unique=[...new Set(ids)]
        let count=0
        for(const batch of idBatches(unique)){
          count+=(await trackedIds(connection,batch)).length
          await connection.run(`DELETE FROM dodophotos_geo WHERE entry_id IN (${batch.placeholders})`,batch.ids)
        }
        await faces.removePermanentlyDeleted(unique)
        return count
      })
    },
    async close(){await connection.close()}
  }
}

export type DatabaseSession={connection:Database;path:string}

export async function connect(context:PluginContext):Promise<DatabaseSession>{
  const dir=await currentHandle(context)
  let state=await databaseFiles(context,dir)
  if(state==='missing')throw new DatabaseError('needBootstrap',t('databaseMissing'))
  if(state==='legacy'){
    await copyLegacyDatabase(context,dir)
    state=await databaseFiles(context,dir)
    if(state!=='both')throw new Error(t('databaseConflict'))
  }
  const opened=await pixcall.sqlite.open(dir,DB_RELATIVE_PATH)
  try{
    await migrateLegacyTableNames(opened,state==='both')
    // Cheap and idempotent: guarantees the table exists on a freshly bootstrapped file.
    await opened.run(schema)
    // Existing databases lack EXIF facets. Additive only: preserve manual GPS.
    const columns=new Set((await opened.query<{name:string}>("SELECT name FROM pragma_table_info('dodophotos_geo')")).map(item=>item.name))
    for(const [name,definition] of Object.entries(metadataColumns)){
      if(!columns.has(name))await opened.run('ALTER TABLE dodophotos_geo ADD COLUMN '+name+' '+definition)
    }
    await initFaceSchema(opened)
    await initPlaceSchema(opened)
  }catch(e){
    await opened.close().catch(()=>{})
    throw databaseError(e)
  }
  return {connection:wrap(opened),path:DB_NAME}
}
