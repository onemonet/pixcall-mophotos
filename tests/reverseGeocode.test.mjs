import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  cachedReverseWithAmap,formatReverseAddress,reverseWithAmap,
  reverseAddress,buildRestReverseUrl,formatRestReverseAddress,parseRestReversePlace
} from '../src/reverseGeocode.ts'

test('formats official AMap geocoder response and structured components',()=>{
  assert.equal(formatReverseAddress({regeocode:{formattedAddress:'广州市天河区体育西路'}}),'广州市天河区体育西路')
  assert.equal(formatReverseAddress({regeocode:{formatted_address:'北京市西城区'}}),'北京市西城区')
  assert.equal(formatReverseAddress({regeocode:{addressComponent:{province:'广东省',city:'广州市',district:'天河区',streetNumber:{street:'体育西路',number:'1号'}}}}),'广东省广州市天河区体育西路1号')
  assert.equal(formatReverseAddress({}), '')
})

test('legacy JS reverse geocoder remains compatible',async()=>{
  const visited=[]
  class Geocoder{
    getAddress(coords,callback){visited.push(coords);callback('complete',{info:'OK',regeocode:{formattedAddress:'北京市东城区'}})}
  }
  let pluginCalls=0
  const AMap={plugin(){pluginCalls++},Geocoder}
  assert.equal(await cachedReverseWithAmap(AMap,39.908722,116.397499),'北京市东城区')
  assert.equal(await cachedReverseWithAmap(AMap,39.908722,116.397499),'北京市东城区')
  assert.equal(visited.length,1)
  assert.equal(pluginCalls,0)
  assert.ok(visited[0][0]>116.40)
  assert.ok(visited[0][1]>39.9087)
})

test('reverse geocoder fails softly when the legacy plugin is unavailable',async()=>{
  assert.equal(await reverseWithAmap({plugin(_,cb){cb()}},39.9,116.4),'')
  assert.equal(await reverseWithAmap({plugin(_,cb){},Geocoder:class{}},100,200),'')
})

test('REST reverse URL mirrors Eagle implementation and converts WGS84 to GCJ02',()=>{
  const url=new URL(buildRestReverseUrl(31.2304,121.4737,'web-key'))
  assert.equal(url.origin+url.pathname,'https://restapi.amap.com/v3/geocode/regeo')
  assert.equal(url.searchParams.get('key'),'web-key')
  assert.equal(url.searchParams.get('extensions'),'all')
  assert.equal(url.searchParams.get('output'),'json')
  const [lng,lat]=url.searchParams.get('location').split(',').map(Number)
  assert.ok(Math.abs(lng-121.4737)>.0001,'longitude should be converted from WGS84')
  assert.ok(Math.abs(lat-31.2304)>.0001,'latitude should be converted from WGS84')
})

test('formats REST reverse address and structured fallback',()=>{
  assert.equal(formatRestReverseAddress({status:'1',regeocode:{formatted_address:'上海市浦东新区世纪大道'}}),'上海市浦东新区世纪大道')
  assert.equal(formatRestReverseAddress({status:'1',regeocode:{addressComponent:{province:'浙江省',city:'杭州市',district:'西湖区',township:'西湖街道'}}}),'浙江省杭州市西湖区西湖街道')
})

test('reverseAddress uses REST JSONP requester and caches successful lookups',async()=>{
  let calls=0
  const request=async url=>{
    calls++
    assert.match(url,/restapi\.amap\.com\/v3\/geocode\/regeo/)
    return {status:'1',info:'OK',regeocode:{formatted_address:'上海市浦东新区'}}
  }
  const first=await reverseAddress(31.23,121.47,'web-key-test',request)
  const second=await reverseAddress(31.23,121.47,'web-key-test',async()=>{throw new Error('cache miss')})
  assert.equal(first,'上海市浦东新区')
  assert.equal(second,first)
  assert.equal(calls,1)
})

test('reverseAddress requires a Web Service key and surfaces AMap REST errors',async()=>{
  assert.equal(await reverseAddress(31.23,121.47,'',async()=>({status:'1'})),'')
  await assert.rejects(
    reverseAddress(31.231,121.471,'wrong-platform-key',async()=>({status:'0',info:'USERKEY_PLAT_NOMATCH',infocode:'10009'})),
    /USERKEY_PLAT_NOMATCH/
  )
})

test('structured place fields normalize municipalities for Explore grouping',()=>{
  assert.deepEqual(parseRestReversePlace({status:'1',regeocode:{formatted_address:'上海市浦东新区世纪大道',addressComponent:{country:'中国',province:'上海市',city:[],district:'浦东新区'}}}),{
    address:'上海市浦东新区世纪大道',country:'中国',province:'上海市',city:'上海市',district:'浦东新区'
  })
})

test('Nominatim fallback parses overseas place names',async()=>{
  const {parseNominatimPlace}=await import('../src/reverseGeocode.ts')
  assert.deepEqual(parseNominatimPlace({display_name:'杉並區, 东京都, 日本',address:{city:'杉並區',country:'日本'}}),{
    address:'杉並區, 东京都, 日本',country:'日本',province:'',city:'杉並區',district:''
  })
  assert.equal(parseNominatimPlace({address:{town:'Giverny',state:'诺曼底',country:'法国'}}).city,'Giverny')
  assert.deepEqual(parseNominatimPlace({}),{address:'',country:'',province:'',city:'',district:''})
})
