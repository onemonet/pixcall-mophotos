import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {folderTree,DB_RELATIVE_PATH,schema,upsert,metadataColumns,coordinates,validCoordinates,normalizePath,fresh,folderScope,folderLabels,sqliteCoordinate,normalizeGeoRow} from '../src/core.ts'
import {migrateLegacyTableNames} from '../src/databaseMigration.ts'
test('database uses a distinct, fixed nested SQLite file',()=>{ assert.equal(DB_RELATIVE_PATH,'.pixcall/database/custom-dodophotos.sqlite') })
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
  assert.deepEqual(coordinates(a.prepare('SELECT * FROM dodophotos_geo').get()),[0,0])
  assert.equal(b.prepare('SELECT count(*) n FROM dodophotos_geo').get().n,0)
  a.exec("UPDATE dodophotos_geo SET manual_lat=-33,manual_lng=151 WHERE entry_id='same-id'")
  a.prepare(upsert).run('same-id','hash2',null,null,'no_gps','','later','Sony','A7','FE 35mm','2024-10-01',1)
  const row=a.prepare('SELECT * FROM dodophotos_geo').get()
  assert.deepEqual(coordinates(row),[-33,151])
  assert.equal(row.camera_model,'A7')
  assert.equal(row.metadata_scanned,1)
  assert.equal(fresh({contentHash:'hash2'},row),true)
  assert.equal(fresh({contentHash:'hash3'},row),false)
  assert.equal(fresh({contentHash:'hash2'},{...row,status:'error'}),false)
  a.exec('UPDATE dodophotos_geo SET manual_lat=NULL,manual_lng=NULL')
  assert.equal(coordinates(a.prepare('SELECT * FROM dodophotos_geo').get()),null)
  assert.throws(()=>a.prepare(upsert).run('bad','hash',91,0,'ok','','now','','','','',1))
  assert.throws(()=>a.prepare(upsert).run('bad','hash',null,20,'ok','','now','','','','',1))
  assert.equal(validCoordinates(NaN,0),false);assert.equal(validCoordinates(0,181),false)
  assert.equal(validCoordinates('0',0),false);assert.equal(validCoordinates(-90,180),true)
  assert.equal(normalizePath('E:\\Library\\DodoMap\\',true),'e:/library/dodomap')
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
  db.exec(`CREATE TABLE dodophotos_geo (
    entry_id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,lat REAL,lng REAL,
    manual_lat REAL,manual_lng REAL,status TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',scanned_at TEXT NOT NULL
  )`)
  db.prepare(`INSERT INTO dodophotos_geo (entry_id,fingerprint,lat,lng,manual_lat,manual_lng,status,error,scanned_at)
    VALUES ('old-photo','fingerprint',35,110,22,113,'ok','','old-scan')`).run()
  for(let iteration=0;iteration<2;iteration++){
    const columns=new Set(db.prepare("SELECT name FROM pragma_table_info('dodophotos_geo')").all().map(row=>row.name))
    for(const [name,definition] of Object.entries(metadataColumns)){
      if(!columns.has(name))db.exec('ALTER TABLE dodophotos_geo ADD COLUMN '+name+' '+definition)
    }
  }
  const existing=db.prepare('SELECT * FROM dodophotos_geo WHERE entry_id=?').get('old-photo')
  assert.deepEqual(coordinates(existing),[22,113])
  assert.equal(existing.camera_model,'')
  assert.equal(existing.metadata_scanned,0)
  db.prepare(upsert).run('old-photo','fingerprint2',36,111,'ok','','new-scan','Canon','R5','RF 35mm','2023-11-01',1)
  const scanned=db.prepare('SELECT * FROM dodophotos_geo WHERE entry_id=?').get('old-photo')
  assert.equal(scanned.camera_model,'R5')
  assert.deepEqual(coordinates(scanned),[22,113])
  db.close()
})


test('legacy DodoMap tables migrate atomically to DodoPhotos without losing GPS, places or face identity',async()=>{
  const db=new DatabaseSync(':memory:')
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE dodomap_geo (entry_id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,lat REAL,lng REAL,manual_lat REAL,manual_lng REAL,status TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',scanned_at TEXT NOT NULL);
    CREATE TABLE dodomap_places (cell_key TEXT PRIMARY KEY,lat REAL NOT NULL,lng REAL NOT NULL,country TEXT NOT NULL DEFAULT '',province TEXT NOT NULL DEFAULT '',city TEXT NOT NULL DEFAULT '',district TEXT NOT NULL DEFAULT '',address TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL);
    CREATE TABLE face_persons (person_id TEXT PRIMARY KEY,name TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
    CREATE TABLE face_scans (entry_id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,model_key TEXT NOT NULL,status TEXT NOT NULL,face_count INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',scanned_at TEXT NOT NULL);
    CREATE TABLE face_detections (face_id TEXT PRIMARY KEY,entry_id TEXT NOT NULL,face_index INTEGER NOT NULL,x REAL NOT NULL,y REAL NOT NULL,width REAL NOT NULL,height REAL NOT NULL,confidence REAL NOT NULL,embedding TEXT NOT NULL DEFAULT '',model_key TEXT NOT NULL,person_id TEXT REFERENCES face_persons(person_id) ON DELETE SET NULL,UNIQUE(entry_id,face_index));
    CREATE INDEX ix_face_detect_entry ON face_detections(entry_id);
    CREATE INDEX ix_face_detect_person ON face_detections(person_id);
    INSERT INTO dodomap_geo VALUES ('photo-1','fp',31.2,121.5,NULL,NULL,'ok','', '2026-11-13');
    INSERT INTO dodomap_places VALUES ('cell',31.2,121.5,'中国','上海市','上海市','','上海','2026-11-13');
    INSERT INTO face_persons VALUES ('person-1','Alice','2026-11-13');
    INSERT INTO face_scans VALUES ('photo-1','fp','antelopev2_arcface_v2_det_0.70','ok',1,'','2026-11-13');
    INSERT INTO face_detections VALUES ('photo-1:0','photo-1',0,0.1,0.1,0.2,0.2,0.99,'AAAA','antelopev2_arcface_v2_det_0.70','person-1');`)
  const connection={
    async run(sql,args=[]){const stmt=db.prepare(sql);const r=stmt.run(...args);return {rowsAffected:r.changes}},
    async query(sql,args=[]){return db.prepare(sql).all(...args)}
  }
  assert.equal(await migrateLegacyTableNames(connection),true)
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row=>row.name)
  assert.ok(tables.includes('dodophotos_geo'))
  assert.ok(tables.includes('dodophotos_places'))
  assert.ok(tables.includes('dodophotos_face_scans'))
  assert.ok(tables.includes('dodophotos_face_persons'))
  assert.ok(tables.includes('dodophotos_face_detections'))
  assert.equal(tables.includes('dodomap_geo'),false)
  assert.equal(db.prepare("SELECT city FROM dodophotos_places WHERE cell_key='cell'").get().city,'上海市')
  assert.equal(db.prepare("SELECT name FROM dodophotos_face_persons WHERE person_id='person-1'").get().name,'Alice')
  assert.equal(db.prepare("SELECT person_id FROM dodophotos_face_detections WHERE face_id='photo-1:0'").get().person_id,'person-1')
  const fk=db.prepare("PRAGMA foreign_key_list('dodophotos_face_detections')").all()
  assert.equal(fk.some(row=>row.table==='dodophotos_face_persons'),true)
  assert.equal(await migrateLegacyTableNames(connection),false)
  db.close()
})
