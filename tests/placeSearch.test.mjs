import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildPlaceSearchUrl,normalizePlaceTips,searchPlaces} from '../src/placeSearch.ts'

test('place search builds the same AMap input-tips request used by the Eagle plugin',()=>{
  const url=new URL(buildPlaceSearchUrl('上海博物馆','web-key'))
  assert.equal(url.origin+url.pathname,'https://restapi.amap.com/v3/assistant/inputtips')
  assert.equal(url.searchParams.get('key'),'web-key')
  assert.equal(url.searchParams.get('keywords'),'上海博物馆')
  assert.equal(url.searchParams.get('datatype'),'all')
})

test('place tips keep only results with coordinates and normalize address arrays',()=>{
  const results=normalizePlaceTips([
    {id:'a',name:'外滩',district:'黄浦区',address:'中山东一路',location:'121.4903,31.2416'},
    {id:'b',name:'无坐标',location:[]},
    {id:'c',name:'数组地址',address:[],location:'120.1,30.2'}
  ])
  assert.equal(results.length,2)
  assert.deepEqual(results[0],{id:'a',name:'外滩',district:'黄浦区',address:'中山东一路',lng:121.4903,lat:31.2416})
  assert.equal(results[1].address,'')
})

test('place search requires two characters and surfaces AMap errors',async()=>{
  let calls=0
  assert.deepEqual(await searchPlaces('上','key',async()=>{calls++;return {status:'1',tips:[]}}),[])
  assert.equal(calls,0)
  await assert.rejects(searchPlaces('上海','bad',async()=>({status:'0',info:'INVALID_USER_KEY'})),/INVALID_USER_KEY/)
})
