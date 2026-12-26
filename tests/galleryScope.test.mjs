import {test} from 'node:test'
import assert from 'node:assert/strict'
import {folderScope} from '../src/core.ts'
import {isLibraryPhoto,sortPhotos} from '../src/modules/gallery/catalog.ts'
import {scopedFaceCatalog,scopedPersonPhotos} from '../src/modules/gallery/scope.ts'

const photo=(id,parentId,extra={})=>({
  id,name:id+'.jpg',parentId,mediaType:'image',contentType:'image/jpeg',
  creation:'2026-11-01T12:00:00',modification:null,createdAt:'2026-11-01T12:00:00',
  isDeleted:false,isFolder:false,imageWidth:800,imageHeight:500,...extra
})
const folders=[
  {id:'root-a',parentId:'library',name:'A',inTrash:false},
  {id:'child',parentId:'root-a',name:'Child',inTrash:false},
  {id:'grandchild',parentId:'child',name:'Grandchild',inTrash:false},
  {id:'root-b',parentId:'library',name:'B',inTrash:false},
  {id:'trash',parentId:'root-a',name:'Trash',inTrash:true}
]
const library=[
  photo('root','root-a'),
  photo('child-no-gps','child'),
  photo('grandchild-no-gps','grandchild'),
  photo('sibling','root-b'),
  photo('deleted','child',{isDeleted:true}),
  photo('trashed','trash'),
  photo('video','child',{mediaType:'video',contentType:'video/mp4'})
]
const scope=id=>{
  const allowed=folderScope(folders,id)
  return sortPhotos(library.filter(entry=>allowed.has(entry.parentId)&&isLibraryPhoto(entry)))
}
const face=(id,entryId,personId,confidence=0.91)=>({
  face_id:id,entry_id:entryId,person_id:personId,face_index:0,
  x:30,y:60,width:120,height:130,confidence,embedding:'',
  model_key:'test'
})
const faces=[
  face('face-a','child-no-gps','person-a'),
  face('face-a2','grandchild-no-gps','person-a',0.97),
  face('face-b','sibling','person-a',0.98),
  face('face-b2','sibling','person-b')
]
const people=[
  {person_id:'person-a',name:'Alice',face_count:3,created_at:''},
  {person_id:'person-b',name:'Bob',face_count:1,created_at:''}
]
test('one selected folder shares recursive scope across photos including no-GPS, excluding sibling, trash and videos',()=>{
  assert.deepEqual(scope('root-a').map(e=>e.id).sort(),
    ['child-no-gps','grandchild-no-gps','root'])
  assert.deepEqual(scope('root-b').map(e=>e.id),['sibling'])
  assert.deepEqual(scope('missing'),[])
})
test('people and face covers follow the same photo scope after changing folders',()=>{
  const left=scopedFaceCatalog(scope('root-a'),faces,people)
  assert.deepEqual(left.people.map(p=>[p.name,p.face_count]),[['Alice',2]])
  assert.deepEqual(left.faces.map(face=>face.face_id),['face-a','face-a2'])
  assert.equal(left.covers['person-a'].entry.id,'grandchild-no-gps')
  assert.equal(left.covers['person-b'],undefined)
  const right=scopedFaceCatalog(scope('root-b'),faces,people)
  assert.deepEqual(right.people.map(p=>[p.name,p.face_count]),[['Alice',1],['Bob',1]])
  assert.equal(right.covers['person-a'].entry.id,'sibling')
  assert.equal(scopedFaceCatalog([],faces,people).people.length,0)
})

test('detail view cannot re-fetch out-of-scope IDs, duplicate one photo, or include removed files',()=>{
  const detections=[...faces,face('other-face','child-no-gps','person-a'),
    face('orphan','deleted','person-a'),face('movie','video','person-a')]
  const entries=[...scope('root-a'),photo('child-no-gps','child'),photo('deleted','child',{isDeleted:true}),
    photo('video','child',{mediaType:'video',contentType:'video/mp4'})]
  assert.deepEqual(scopedPersonPhotos(entries,detections,'person-a').map(item=>item.id).sort(),
    ['child-no-gps','grandchild-no-gps'])
  assert.deepEqual(scopedPersonPhotos(entries,detections,'person-b'),[])
  assert.deepEqual(scopedPersonPhotos(scope('root-b'),detections,'person-a').map(item=>item.id),['sibling'])
})

test('cover ranking ignores invalid boxes while counts remain scoped per person',()=>{
  const detections=[...faces,{...face('tiny','child-no-gps','person-a',1),width:0}]
  const result=scopedFaceCatalog(scope('root-a'),detections,people)
  assert.equal(result.people[0].face_count,3)
  assert.equal(result.covers['person-a'].face.face_id,'face-a2')
  assert.equal(result.covers['person-b'],undefined)
})
