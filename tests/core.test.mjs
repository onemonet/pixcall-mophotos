import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {folderTree,DB_RELATIVE_PATH,schema,upsert,metadataColumns,coordinates,validCoordinates,normalizePath,fresh,folderScope,folderLabels,sqliteCoordinate,normalizeGeoRow} from '../src/core.ts'
test('database uses a distinct, fixed nested SQLite file',()=>{ assert.equal(DB_RELATIVE_PATH,'.pixcall/database/custom-mophotos.sqlite') })
test('folder tree supports depth, stable parent order, trash exclusion and malformed cycles',()=>{
  const folders=[
    {id:'b',name:'Child',parentId:'a',inTrash:false},
    {id:'g',name:'Grandchild',parentId:'b',inTrash:false},
    {id:'a',name:'Album',parentId:'root',inTrash:false},
    {id:'outside',name:'Outside',parentId:'root',inTrash:false},
    {id:'trash',name:'Trash',parentId:'root',inTrash:true},
    {id:'underTrash',name:'Hidden',parentId:'trash',inTrash:false},
    {id:'cycleA',name:'CycleA',parentId:'cycleB',inTrash:false},
    {id:'cycleB',name:'CycleB',parentId:'cycleA',inTrash:false}
  ]
  const roots=folderTree(folders)
  assert.deepEqual(roots.map(r=>r.id),['a','cycleA','cycleB','outside'])
  assert.deepEqual(roots[0].children.map(r=>r.id),['b'])
  assert.deepEqual(roots[0].children[0].children.map(r=>r.id),['g'])
  assert.equal(roots.some(r=>r.id==='trash'||r.id==='underTrash'),false)
})
test('folder scope includes descendants, excludes siblings and trash, tolerates cycles',()=>{
  const folders=[['a','root'],['b','a'],['c','b'],['outside','root'],['trash','a']].map(([id,parentId])=>({id,parentId,name:id,inTrash:id==='trash'}))
  assert.deepEqual([...folderScope(folders,'a')],['a','b','c'])
  assert.equal(folderScope(folders,'missing').size,0)
  assert.equal(folderScope(folders,'trash').size,0)
  assert.equal(folderLabels(folders).find(f=>f.id==='c').label,'a / b / c')
  assert.deepEqual([...folderScope([{id:'a',parentId:'b',name:'a',inTrash:false},{id:'b',parentId:'a',name:'b',inTrash:false}],'a')],['a','b'])
})
test('SQLite REAL text serialization is safely normalized into usable GPS coordinates',()=>{
  const record={entry_id:'pic1',fingerprint:'hash1',lat:'31.440927777777777',lng:'121.12952222222222',manual_lat:null,manual_lng:null,status:'ok',error:'',scanned_at:''}
  const value=normalizeGeoRow(record)
  assert.deepEqual(coordinates(value),[31.440927777777777,121.12952222222222])
  assert.deepEqual(normalizeGeoRow({...record,manual_lat:'0',manual_lng:'-0'}),{...value,manual_lat:0,manual_lng:-0})
  assert.deepEqual(coordinates(normalizeGeoRow({...record,lat:'',lng:'120'})),null)
  assert.deepEqual(coordinates(normalizeGeoRow({...record,lat:'null',lng:'120'})),null)
  assert.deepEqual(coordinates(normalizeGeoRow({...record,lat:'91',lng:'120'})),null)
  assert.deepEqual(coordinates(normalizeGeoRow({...record,lat:'Infinity',lng:'120'})),null)
  assert.equal(sqliteCoordinate(' 31.5 '),31.5)
  assert.equal(sqliteCoordinate(null),null)
  assert.equal(sqliteCoordinate(' '),null)
  assert.equal(sqliteCoordinate('0'),0)
})
test('per-library SQLite, scan invalidation, manual edits and coordinate boundaries',()=>{
  const a=new DatabaseSync(':memory:'),b=new DatabaseSync(':memory:')
  for(const db of [a,b])db.exec(schema)
  a.prepare(upsert).run('same-id','hash1',0,0,'ok','','now','Canon','R5','RF 50mm','2023-10-01',1)
  assert.deepEqual(coordinates(a.prepare('SELECT * FROM mophotos_geo').get()),[0,0])
  assert.equal(b.prepare('SELECT count(*) n FROM mophotos_geo').get().n,0)
  a.exec("UPDATE mophotos_geo SET manual_lat=-33,manual_lng=151 WHERE entry_id='same-id'")
  a.prepare(upsert).run('same-id','hash2',null,null,'no_gps','','later','Sony','A7','FE 35mm','2024-10-01',1)
  const row=a.prepare('SELECT * FROM mophotos_geo').get()
  assert.deepEqual(coordinates(row),[-33,151])
  assert.equal(row.camera_model,'A7')
  assert.equal(row.metadata_scanned,1)
  assert.equal(fresh({contentHash:'hash2'},row),true)
  assert.equal(fresh({contentHash:'hash3'},row),false)
  assert.equal(fresh({contentHash:'hash2'},{...row,status:'error'}),false)
  a.exec('UPDATE mophotos_geo SET manual_lat=NULL,manual_lng=NULL')
  assert.equal(coordinates(a.prepare('SELECT * FROM mophotos_geo').get()),null)
  assert.throws(()=>a.prepare(upsert).run('bad','hash',91,0,'ok','','now','','','','',1))
  assert.throws(()=>a.prepare(upsert).run('bad','hash',null,20,'ok','','now','','','','',1))
  assert.equal(validCoordinates(NaN,0),false);assert.equal(validCoordinates(0,181),false)
  assert.equal(validCoordinates('0',0),false);assert.equal(validCoordinates(-90,180),true)
  assert.equal(normalizePath('E:\\Library\\MoPhotos\\',true),'e:/library/mophotos')
  a.close();b.close()
})

test('WGS-84 photo coordinates are shifted to GCJ-02 for licensed basemaps',async()=>{
  const {wgs84ToGcj02,gcj02ToWgs84,outOfChina}=await import('../src/coords.ts')
  assert.equal(outOfChina(48.8566,2.3522),true)
  const [lat,lng]=wgs84ToGcj02(39.908722,116.397499)
  assert.ok(lat>39.9087&&lat<39.9125,`lat offset ${lat}`)
  assert.ok(lng>116.4000&&lng<116.4075,`lng offset ${lng}`)
  const [backLat,backLng]=gcj02ToWgs84(lat,lng)
  assert.ok(Math.abs(backLat-39.908722)<1e-6&&Math.abs(backLng-116.397499)<1e-6,'round trip')
  assert.deepEqual(wgs84ToGcj02(48.8566,2.3522),[48.8566,2.3522])
})

test('upgrading old GPS-only SQLite adds EXIF facets without removing manual coordinates',()=>{
  const db=new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE mophotos_geo (
    entry_id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,lat REAL,lng REAL,
    manual_lat REAL,manual_lng REAL,status TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',scanned_at TEXT NOT NULL
  )`)
  db.prepare(`INSERT INTO mophotos_geo (entry_id,fingerprint,lat,lng,manual_lat,manual_lng,status,error,scanned_at)
    VALUES ('old-photo','fingerprint',35,110,22,113,'ok','','old-scan')`).run()
  for(let iteration=0;iteration<2;iteration++){
    const columns=new Set(db.prepare("SELECT name FROM pragma_table_info('mophotos_geo')").all().map(row=>row.name))
    for(const [name,definition] of Object.entries(metadataColumns)){
      if(!columns.has(name))db.exec('ALTER TABLE mophotos_geo ADD COLUMN '+name+' '+definition)
    }
  }
  const existing=db.prepare('SELECT * FROM mophotos_geo WHERE entry_id=?').get('old-photo')
  assert.deepEqual(coordinates(existing),[22,113])
  assert.equal(existing.camera_model,'')
  assert.equal(existing.metadata_scanned,0)
  db.prepare(upsert).run('old-photo','fingerprint2',36,111,'ok','','new-scan','Canon','R5','RF 35mm','2023-11-01',1)
  const scanned=db.prepare('SELECT * FROM mophotos_geo WHERE entry_id=?').get('old-photo')
  assert.equal(scanned.camera_model,'R5')
  assert.deepEqual(coordinates(scanned),[22,113])
  db.close()
})
