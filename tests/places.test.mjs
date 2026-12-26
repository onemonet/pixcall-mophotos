import {lookupMissingPlaces,reverseGeocodingOptedIn} from '../src/modules/places/lookup.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {placeCellKey,placeSchema} from '../src/modules/places/store.ts'
import {groupPhotosByPlace} from '../src/modules/places/catalog.ts'

const photo=(id,date)=>({id,name:id+'.jpg',parentId:'f',isDeleted:false,isFolder:false,mediaType:'image',contentType:'image/jpeg',creation:date,createdAt:date})
test('nearby coordinates share a persistent place cache cell',()=>{
  assert.equal(placeCellKey(31.23041,121.47371),placeCellKey(31.231,121.474))
  assert.notEqual(placeCellKey(31.23041,121.47371),placeCellKey(31.24,121.48))
  assert.match(placeSchema,/CREATE TABLE IF NOT EXISTS dodophotos_places/)
})
test('Explore place groups use cached city and pick newest cover',()=>{
  const entries=[photo('old','2024-01-01'),photo('new','2025-01-01'),photo('other','2025-03-01')]
  const rows={
    old:{lat:31.2304,lng:121.4737,manual_lat:null,manual_lng:null,taken_at:'2024-01-01'},
    new:{lat:31.231,lng:121.474,manual_lat:null,manual_lng:null,taken_at:'2025-01-01'},
    other:{lat:30.2741,lng:120.1551,manual_lat:null,manual_lng:null,taken_at:'2025-03-01'}
  }
  const places={
    [placeCellKey(31.2304,121.4737)]:{cell_key:placeCellKey(31.2304,121.4737),lat:31.23,lng:121.47,country:'中国',province:'上海市',city:'上海市',district:'黄浦区',address:'上海市',updated_at:''},
    [placeCellKey(30.2741,120.1551)]:{cell_key:placeCellKey(30.2741,120.1551),lat:30.27,lng:120.15,country:'中国',province:'浙江省',city:'杭州市',district:'西湖区',address:'杭州市',updated_at:''}
  }
  const groups=groupPhotosByPlace(entries,rows,places)
  assert.deepEqual(groups.map(group=>[group.label,group.items.map(item=>item.id)]),[['上海市',['new','old']],['杭州市',['other']]])
})

test('reverse geocoding requires an explicit recorded preference',()=>{
  for(const value of [null,undefined,'','false',true,'a-saved-map-key']){
    assert.equal(reverseGeocodingOptedIn(value),false)
  }
  assert.equal(reverseGeocodingOptedIn('true'),true)
})

test('missing place lookup neither sends coordinates without opt-in nor writes cancelled work',async()=>{
  const points=new Map([['missing',{lat:31,lng:121}]])
  const controller=new AbortController()
  let calls=0
  const lookup=async()=>{
    calls++
    controller.abort()
    return {address:'A',city:'B',province:'C',country:'D',district:'E'}
  }
  assert.deepEqual(await lookupMissingPlaces(points,{}, {enabled:false,lookup,signal:controller.signal}),[])
  assert.equal(calls,0)
  assert.deepEqual(await lookupMissingPlaces(points,{}, {enabled:true,lookup,signal:controller.signal}),[])
  assert.equal(calls,1)
})

test('missing place lookup reuses cached locations and normalizes newly resolved records',async()=>{
  const result={address:'Sample',city:'City',province:'Province',country:'Country',district:''}
  const cached={cell_key:'hit',lat:20,lng:110,...result,updated_at:'before'}
  const calls=[]
  const rows=await lookupMissingPlaces(new Map([['hit',{lat:20,lng:110}],['miss',{lat:31,lng:121}]]),{hit:cached},{
    enabled:true,signal:new AbortController().signal,now:()=> 'test-time',
    lookup:async(lat,lng)=>{calls.push([lat,lng]);return result}
  })
  assert.deepEqual(calls,[[31,121]])
  assert.deepEqual(rows,[{cell_key:'miss',lat:31,lng:121,...result,updated_at:'test-time'}])
})
