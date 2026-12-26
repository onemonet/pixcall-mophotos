import {test} from 'node:test'
import assert from 'node:assert/strict'
import {urls} from '../src/mediaUrls.ts'
import {nearbyPhotos,indexPhotosByDay,sortPhotos,groupPhotosByDay,personEntryIds,isLibraryPhoto,dateGroupKey,onThisDayGroups} from '../src/modules/gallery/catalog.ts'

const photo=(id,date,overrides={})=>({
  id,name:id+'.jpg',parentId:'folder-'+id,isDeleted:false,isFolder:false,
  mediaType:'image',contentType:'image/jpeg',creation:date,modification:null,
  createdAt:date,...overrides
})

test('album includes photos without GPS and excludes folders/trash/non-images',()=>{
  const all=[
    photo('no-gps','2026-11-11T12:00:00'),
    photo('has-gps','2026-11-12T11:00:00',{gpsLatitude:31.2,gpsLongitude:121.5}),
    photo('trashed','2026-11-13T11:00:00',{isDeleted:true}),
    photo('folder','2026-11-11T12:00:00',{isFolder:true}),
    photo('video','2026-11-11T12:00:00',{mediaType:'video',contentType:'video/mp4'}),
    photo('no-gps','2026-11-11T12:00:00')
  ]
  const sorted=sortPhotos(all)
  assert.deepEqual(sorted.map(e=>e.id),['has-gps','no-gps'])
  assert.ok(isLibraryPhoto(sorted[1]))
  assert.equal(dateGroupKey(sorted[1]),'2026-11-11')
})
test('photo day groups sort newest-first and are deduplicated by resource ID',()=>{
  const groups=groupPhotosByDay([photo('a','2026-11-09'),photo('b','2026-11-11'),photo('a','2026-11-09')])
  assert.deepEqual(groups.map(g=>[g.key,g.items.length]),[['2026-11-11',1],['2026-11-09',1]])
})
test('person photos are joined by entry ID and include other folders without GPS',()=>{
  const faces=[
    {person_id:'P',entry_id:'photo-no-gps'},
    {person_id:'P',entry_id:'photo-no-gps'},
    {person_id:'P',entry_id:'photo-other-folder'},
    {person_id:'Q',entry_id:'photo-ignored'}
  ]
  assert.deepEqual(personEntryIds(faces,'P'),['photo-no-gps','photo-other-folder'])
})

test('on this day uses capture date, groups previous years, and ignores library-added date',()=>{
  const now=new Date(2026,10,12,12,0,0)
  const entries=[
    photo('2025-a','2025-11-12T09:00:00'),
    photo('2025-b','2025-01-01T09:00:00',{creation:'2025-11-12T10:00:00'}),
    photo('2024','2024-11-12T09:00:00'),
    photo('today','2026-11-12T09:00:00'),
    photo('added-today','2026-11-12T09:00:00',{creation:null,createdAt:'2026-11-12T09:00:00'})
  ]
  const rows={'2025-b':{taken_at:'2025-11-12T11:00:00'}}
  const groups=onThisDayGroups(entries,rows,now)
  assert.deepEqual(groups.map(group=>[group.year,group.yearsAgo,group.items.map(item=>item.id)]),[
    [2025,1,['2025-b','2025-a']],[2024,2,['2024']]
  ])
})

test('virtual preview only resolves adjacent IDs and never substitutes a missing item',()=>{
  const photos=Array.from({length:1200},(_,i)=>photo(String(i),'2026-09-16'))
  assert.deepEqual(nearbyPhotos(photos,'missing'),[])
  const center=nearbyPhotos(photos,'600')
  assert.equal(center.length,201)
  assert.equal(center[100],photos[600])
  assert.equal(nearbyPhotos(photos,'0')[0],photos[0])
  assert.equal(nearbyPhotos(photos,'1199').at(-1),photos.at(-1))
})

test('a preordered day index and the gallery agree without changing the input',()=>{
  const entries=[photo('older','2024-01-01'),photo('newer','2026-01-01'),photo('unknown',''),photo('older','2024-01-01')]
  const rows={older:{taken_at:'2026-02-01T19:00:00'}}
  assert.deepEqual(Array.from(indexPhotosByDay(sortPhotos(entries,rows),rows),([key,items])=>({key,items})),
    groupPhotosByDay(entries,rows))
  assert.equal(entries[0].id,'older')
  assert.equal(entries.length,4)
})

test('media URLs use context overrides only for the matching item and preserve encoded IDs',()=>{
  const entry={id:'asset/01',hasThumb:true,contentHash:'A+B'}
  const context={library:{fileServer:'https://assets.invalid///'},current:{entry:{id:'other'},originalUrl:'unrelated',thumbUrl:'wrong'}}
  assert.deepEqual(urls(context,entry),{
    original:'https://assets.invalid/masters/asset%2F01',
    thumb:'https://assets.invalid/thumbs/A%2BB?thumb=true'
  })
  assert.deepEqual(urls({library:{},current:{entry,originalUrl:'current',thumbUrl:'thumbnail'}},entry),
    {original:'current',thumb:'thumbnail'})
  assert.deepEqual(urls({library:{}},entry),{original:'',thumb:''})
})
