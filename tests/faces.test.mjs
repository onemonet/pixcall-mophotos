import {DEFAULT_FACE_SETTINGS,normalizeFaceNumber,parseFaceSettings} from '../src/modules/faces/settings.ts'
import {avatarCacheGeneration,cachedAvatarKey,clearCachedAvatars,loadCachedAvatar,saveCachedAvatar} from '../src/modules/faces/avatarCache.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {faceSchema,faceIsFresh} from '../src/modules/faces/schema.ts'
import {boxIoU,initFaceSchema,FaceStore,normalizeFaceRecord} from '../src/modules/faces/store.ts'
import {cosineSimilarity,suggestFaceGroups,totalAnonymousClusters} from '../src/modules/faces/grouping.ts'
import {decodeScrfd,nonMaxSuppression} from '../src/modules/faces/detectorMath.ts'
import {arcFaceTransform,ARC_FACE_TEMPLATE} from '../src/modules/faces/alignment.ts'
import {FACE_MODEL_DOWNLOAD_SOURCES,faceModelFileUrl,faceModelTotalSize} from '../src/modules/faces/modelAssets.ts'
import {resolvePersonCovers,avatarCrop,faceCoverScore} from '../src/modules/faces/covers.ts'

test('face schema creates multiple tables in a single Pixcall SQLite database',()=>{
  const db=new DatabaseSync(':memory:')
  for(const stmt of faceSchema)db.exec(stmt)
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(x=>x.name)
  assert.deepEqual(tables,['dodophotos_face_detections','dodophotos_face_persons','dodophotos_face_scans'])
  db.close()
})
test('fingerprint and model version independently invalidate a face scan',()=>{
  const row={status:'ok',fingerprint:'abc',model_key:'m1'}
  assert.equal(faceIsFresh(row,'abc','m1'),true)
  assert.equal(faceIsFresh(row,'def','m1'),false)
  assert.equal(faceIsFresh(row,'abc','m2'),false)
})
test('IoU preserves verified person labels for overlapping face detections',()=>{
  const a={x:10,y:20,width:40,height:40}
  assert.equal(boxIoU(a,a),1)
  assert.equal(boxIoU(a,{x:100,y:20,width:30,height:30}),0)
})
test('embeddings use cosine similarity; group same person across photos but not same image',()=>{
  const emb=(arr)=>btoa(String.fromCharCode(...new Uint8Array(new Float32Array(arr).buffer)))
  const faces=[
    {face_id:'a',entry_id:'1',person_id:null,embedding:emb([1,0,0])},
    {face_id:'b',entry_id:'2',person_id:null,embedding:emb([0.97,0.2,0])},
    {face_id:'other-in-same-photo',entry_id:'1',person_id:null,embedding:emb([0.98,0.2,0])},
    {face_id:'c',entry_id:'3',person_id:null,embedding:emb([0,1,0])}
  ]
  const results=suggestFaceGroups(faces,0.7,2)
  assert.equal(results.length,1)
  assert.ok(results[0].faceIds.includes('b'))
  assert.equal(results[0].faceIds.length,2)
  assert.equal(results[0].faceIds.filter(id=>id==='a'||id==='other-in-same-photo').length,1)
  assert.ok(cosineSimilarity(new Float32Array([1,0]),new Float32Array([0,1]))<0.1)
})
test('NMS suppresses duplicate overlapping boxes',()=>{
  assert.deepEqual(nonMaxSuppression([
    {x:0,y:0,width:50,height:50,confidence:0.9},
    {x:1,y:1,width:50,height:50,confidence:0.8}
  ]).length,1)
  assert.throws(()=>decodeScrfd([],640,640,640,1),/Invalid/)
})

test('face store persists with GPS in one database; errors do not erase face labels',async()=>{
  const db=new DatabaseSync(':memory:')
  const conn={
    async run(sql,args=[]){
      if(['BEGIN IMMEDIATE','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rowsAffected:0}}
      const result=db.prepare(sql).run(...args)
      return {rowsAffected:result.changes}
    },
    async query(sql,args=[]){return db.prepare(sql).all(...args)}
  }
  await initFaceSchema(conn)
  const store=new FaceStore(conn)
  const detected=[{x:10,y:20,width:80,height:80,confidence:0.9,embedding:'AABB'}]
  await store.saveScan('photo1','hash1','model1',detected)
  assert.equal((await store.readScans(['photo1'])).photo1.face_count,1)
  assert.equal((await store.listFacesForPhoto('photo1')).length,1)
  const person=await store.addPerson('相册里的朋友')
  await store.assignFace('photo1:0',person)
  await store.saveScan('photo1','hash1','model1',[],'temporary decoder failure')
  assert.equal((await store.listFacesForPhoto('photo1'))[0].person_id,person)
  await store.saveScan('photo1','hash2','model1',detected)
  assert.equal((await store.listFacesForPhoto('photo1'))[0].person_id,person)
  assert.equal((await store.listPeople())[0].name,'相册里的朋友')
  await store.removePermanentlyDeleted(['photo1'])
  assert.equal((await store.listFacesForPhoto('photo1')).length,0)
  db.close()
})

test('five-point ArcFace transform maps landmarks into standard 112px coordinates',()=>{
  const same=arcFaceTransform(ARC_FACE_TEMPLATE)
  assert.ok(Math.abs(same.a-1)<1e-7)
  assert.ok(Math.abs(same.b)<1e-7)
  assert.ok(Math.abs(same.e)<1e-6)
  assert.ok(Math.abs(same.f)<1e-6)
  const source=ARC_FACE_TEMPLATE.map(p=>({x:p.x*2+35,y:p.y*2+19}))
  const t=arcFaceTransform(source)
  for(let i=0;i<5;i++){
    const mapped={x:t.a*source[i].x+t.c*source[i].y+t.e,y:t.b*source[i].x+t.d*source[i].y+t.f}
    assert.ok(Math.abs(mapped.x-ARC_FACE_TEMPLATE[i].x)<1e-4)
    assert.ok(Math.abs(mapped.y-ARC_FACE_TEMPLATE[i].y)<1e-4)
  }
})
test('SCRFD five landmarks decoded at each stride for a confident detection',()=>{
  const outputs=[
    new Float32Array(12800),new Float32Array(3200),new Float32Array(800),
    new Float32Array(12800*4),new Float32Array(3200*4),new Float32Array(800*4),
    new Float32Array(12800*10),new Float32Array(3200*10),new Float32Array(800*10),
  ]
  const anchorIndex=(10*80+20)*2
  outputs[0][anchorIndex]=0.98
  outputs[3].set([4,4,4,4],anchorIndex*4)
  for(let i=0;i<5;i++){
    outputs[6][anchorIndex*10+i*2]=1+i
    outputs[6][anchorIndex*10+i*2+1]=2+i
  }
  const faces=decodeScrfd(outputs,640,1280,1280,0.5)
  assert.equal(faces.length,1)
  assert.equal(faces[0].landmarks.length,5)
  assert.equal(faces[0].landmarks[0].x,(20*8+1*8)/0.5)
  assert.equal(faces[0].landmarks[0].y,(10*8+2*8)/0.5)
})
test('face cover candidates are ranked and resolved across folders without full photo reads',async()=>{
  const face=(id,entryId,conf,side)=>({
    face_id:id,entry_id:entryId,face_index:0,person_id:'person',confidence:conf,
    x:25,y:30,width:side,height:side,embedding:'',model_key:'test'
  })
  const faces=[face('small','current',0.8,28),face('large','outside',0.98,105)]
  assert.ok(faceCoverScore(faces[1])>faceCoverScore(faces[0]))
  let lookedUp=[]
  const entries=[{id:'current',imageWidth:600,imageHeight:400,isDeleted:false,isFolder:false}]
  const people=[{person_id:'person',name:'',created_at:'',face_count:2,cover_entry_id:'current'}]
  const covers=await resolvePersonCovers(people,faces,entries,async ids=>{
    lookedUp=ids
    return [{id:'outside',imageWidth:800,imageHeight:600,isDeleted:false,isFolder:false}]
  })
  assert.ok(lookedUp.includes('outside'))
  assert.equal(covers.person.face.face_id,'large')
  assert.equal(covers.person.entry.id,'outside')
})
test('face crop is square, bounded inside the image, and contains the detected face',()=>{
  const face={x:440,y:320,width:48,height:60}
  const crop=avatarCrop(face,500,400)
  assert.ok(crop)
  assert.ok(crop.x>=0&&crop.y>=0)
  assert.ok(crop.x+crop.size<=500&&crop.y+crop.size<=400)
  assert.ok(crop.x<=face.x && crop.x+crop.size>=face.x+face.width)
  assert.ok(crop.y<=face.y && crop.y+crop.size>=face.y+face.height)
})
test('regroup clears anonymous auto groups but retains manually named persons',async()=>{
  const db=new DatabaseSync(':memory:')
  const conn={
    async run(sql,args=[]){const r=db.prepare(sql).run(...args);return {rowsAffected:r.changes}},
    async query(sql,args=[]){return db.prepare(sql).all(...args)}
  }
  await initFaceSchema(conn)
  const store=new FaceStore(conn)
  await store.saveScan('photo','x','model',[{x:1,y:1,width:40,height:40,confidence:0.9,embedding:'a'}])
  const automatic=await store.addPerson('')
  await store.assignFace('photo:0',automatic)
  const named=await store.addPerson('Alice')
  await store.resetUnnamedGroups()
  assert.equal((await store.listFacesForPhoto('photo'))[0].person_id,null)
  assert.equal(db.prepare('SELECT count(*) c FROM dodophotos_face_persons WHERE person_id=?').get(automatic).c,0)
  assert.equal(db.prepare('SELECT name FROM dodophotos_face_persons WHERE person_id=?').get(named).name,'Alice')
  db.close()
})

test('Pixcall SQLite numeric text fields are normalized before generating a face crop',()=>{
 const stringy={
  face_id:'a',entry_id:'b',face_index:'1',x:'105.5',y:'20.25',
  width:'70',height:'82',confidence:'0.977',embedding:'',model_key:'v2',person_id:'p'
 }
 const face=normalizeFaceRecord(stringy)
 assert.equal(face.x,105.5)
 assert.equal(face.y,20.25)
 assert.equal(face.width,70)
 assert.equal(face.face_index,1)
 assert.ok(avatarCrop(face,400,300))
})
test('face regroup can roll back errors instead of erasing previous groups',async()=>{
 const db=new DatabaseSync(':memory:')
 let fail=false
 const conn={
  async run(sql,args=[]){
   if(['BEGIN IMMEDIATE','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rowsAffected:0}}
   if(fail && sql.startsWith('DELETE FROM dodophotos_face_persons WHERE TRIM'))throw Error('synthetic write error')
   const r=db.prepare(sql).run(...args)
   return {rowsAffected:r.changes}
  },
  async query(sql,args=[]){return db.prepare(sql).all(...args)}
 }
 const store=new FaceStore(conn)
 await initFaceSchema(conn)
 await store.saveScan('p','hash','v2',[{x:1,y:2,width:80,height:80,confidence:0.9,embedding:''}])
 const anonymous=await store.addPerson('')
 await store.assignFace('p:0',anonymous)
 fail=true
 await assert.rejects(()=>store.regroup(0.58),/synthetic write/)
 assert.equal((await store.listFacesForPhoto('p'))[0].person_id,anonymous)
 assert.equal(db.prepare('SELECT COUNT(*) c FROM dodophotos_face_persons WHERE person_id=?').get(anonymous).c,1)
 db.close()
})

test('distance graph is independent of scanning order and larger thresholds only merge groups',()=>{
  const emb=xs=>btoa(String.fromCharCode(...new Uint8Array(new Float32Array(xs).buffer)))
  const faces=[]
  for(let i=0;i<16;i++){
    const angle=i*0.13
    faces.push({face_id:'face-'+String(i).padStart(2,'0'),entry_id:'photo-'+i,
      person_id:null,embedding:emb([Math.cos(angle),Math.sin(angle),0,0])})
  }
  const signature=items=>suggestFaceGroups(items,0.32,2).map(g=>g.faceIds.join(',')).sort()
  assert.deepEqual(signature(faces),signature([...faces].reverse()))
  assert.deepEqual(signature(faces),signature([faces[5],...faces.filter((_,i)=>i!==5)].reverse()))
  const counts=[0,0.1,0.2,0.3,0.4,0.6,1,2]
    .map(t=>totalAnonymousClusters(faces,t,2))
  for(let i=1;i<counts.length;i++)assert.ok(counts[i]<=counts[i-1],
    'larger distance thresholds cannot split existing graph components: '+counts)
})
test('cannot-link faces from the same photograph survive intermediary connections',()=>{
  const emb=xs=>btoa(String.fromCharCode(...new Uint8Array(new Float32Array(xs).buffer)))
  const faces=[
    {face_id:'A',entry_id:'shared',person_id:null,embedding:emb([1,0])},
    {face_id:'B',entry_id:'other',person_id:null,embedding:emb([.9,.2])},
    {face_id:'C',entry_id:'shared',person_id:null,embedding:emb([.95,.1])},
  ]
  const groups=suggestFaceGroups(faces,0.5,2)
  assert.equal(groups.length,1)
  assert.equal(groups[0].faceIds.length,2)
  assert.equal(groups[0].faceIds.filter(id=>id==='A'||id==='C').length,1)
})

test('manual merge preserves chosen person identity and all photos atomically',async()=>{
  const db=new DatabaseSync(':memory:')
  const conn={
    async run(sql,args=[]){
      if(['BEGIN IMMEDIATE','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rowsAffected:0}}
      const r=db.prepare(sql).run(...args);return {rowsAffected:r.changes}
    },
    async query(sql,args=[]){return db.prepare(sql).all(...args)}
  }
  const store=new FaceStore(conn)
  await initFaceSchema(conn)
  const face={x:15,y:30,width:55,height:60,confidence:.95,embedding:''}
  await store.saveScan('photo-A','a','model',[face])
  await store.saveScan('photo-B','b','model',[face])
  const keeper=await store.addPerson('Alice')
  const removed=await store.addPerson('Same person, different pose')
  await store.assignFace('photo-A:0',keeper)
  await store.assignFace('photo-B:0',removed)
  assert.equal(await store.mergePeopleMany(keeper,[removed]),1)
  assert.equal((await store.listFacesForPhoto('photo-A'))[0].person_id,keeper)
  assert.equal((await store.listFacesForPhoto('photo-B'))[0].person_id,keeper)
  assert.deepEqual((await store.listPeople()).map(p=>p.name),['Alice'])
  db.close()
})
test('manual merge transaction rolls back when target or source person no longer exists',async()=>{
  const db=new DatabaseSync(':memory:')
  const conn={
    async run(sql,args=[]){
      if(['BEGIN IMMEDIATE','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rowsAffected:0}}
      const r=db.prepare(sql).run(...args);return {rowsAffected:r.changes}
    },
    async query(sql,args=[]){return db.prepare(sql).all(...args)}
  }
  const store=new FaceStore(conn)
  await initFaceSchema(conn)
  const first=await store.addPerson('first')
  const second=await store.addPerson('second')
  await assert.rejects(()=>store.mergePeopleMany(first,[second,'invalid-id']),/source person/)
  const names=db.prepare('SELECT name FROM dodophotos_face_persons ORDER BY name').all().map(p=>p.name)
  assert.deepEqual(names,['first','second'])
  db.close()
})

test('face model download sources share verified model definitions and expose expected sizes',()=>{
  assert.equal(faceModelFileUrl('huggingface','buffalo_s','detection'),'https://huggingface.co/immich-app/buffalo_s/resolve/main/detection/model.onnx')
  assert.equal(faceModelFileUrl('hfMirror','buffalo_s','recognition'),'https://hf-mirror.com/immich-app/buffalo_s/resolve/main/recognition/model.onnx')
  assert.equal(faceModelTotalSize('buffalo_s'),16120000)
  assert.equal(faceModelTotalSize('antelopev2'),277900000)
  assert.equal(FACE_MODEL_DOWNLOAD_SOURCES.hfMirror,'https://hf-mirror.com')
})


test('cached face previews are cleared only for the selected library and reject old writes',async()=>{
  const make=(lib,id)=>cachedAvatarKey(lib,id,'photo-hash','face-id','model-key','0:0:15:15')
  const selected=make('/library','one'),otherPhoto=make('/library','two'),otherLibrary=make('/library|backup','one')
  for(const key of [selected,otherPhoto,otherLibrary])await saveCachedAvatar(key,key)
  const old=avatarCacheGeneration(selected)
  await clearCachedAvatars('/library',new Set(['one']))
  assert.equal(await loadCachedAvatar(selected),null)
  assert.equal(await loadCachedAvatar(otherPhoto),otherPhoto)
  assert.equal(await loadCachedAvatar(otherLibrary),otherLibrary)
  await saveCachedAvatar(selected,'stale',old)
  assert.equal(await loadCachedAvatar(selected),null)
  await clearCachedAvatars('/library')
  assert.equal(await loadCachedAvatar(otherPhoto),null)
  assert.equal(await loadCachedAvatar(otherLibrary),otherLibrary)
})

test('person recognition stays off until enabled and shares a single set of limits',()=>{
  assert.equal(parseFaceSettings(null).enabled,false)
  assert.equal(parseFaceSettings('{"enabled":true}').enabled,true)
  assert.equal(parseFaceSettings('{"enabled":"true"}').enabled,false)
  assert.equal(parseFaceSettings('{"minDetectionThreshold":""}').minDetectionThreshold,DEFAULT_FACE_SETTINGS.minDetectionThreshold)
  assert.equal(normalizeFaceNumber('minDetectionThreshold',1.1),1)
  assert.equal(normalizeFaceNumber('maxRecognitionThreshold',-1),0)
  assert.equal(normalizeFaceNumber('minRecognitionCount',3.8),3)
})
