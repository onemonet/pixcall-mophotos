import {wgs84ToGcj02} from './coords.ts'

type AmapResponse={
  info?:string
  regeocode?:{
    formattedAddress?:string
    formatted_address?:string
    addressComponent?:{
      country?:string
      province?:string
      city?:string|string[]
      district?:string
      township?:string
      streetNumber?:{street?:string;number?:string}
    }
  }
}
type GeocoderPlugin={getAddress(location:[number,number],callback:(status:string,result:AmapResponse)=>void):void}
export type GeocoderAmap={
  plugin(names:string|string[],callback:()=>void):void
  Geocoder?:new(options:Record<string,unknown>)=>GeocoderPlugin
}
const TIMEOUT=7500
export function formatReverseAddress(result:AmapResponse):string{
  const regeo=result?.regeocode
  if(!regeo)return ''
  const formal=regeo.formattedAddress||regeo.formatted_address
  if(typeof formal==='string'&&formal.trim())return formal.trim()
  const c=regeo.addressComponent
  if(!c)return ''
  const parts=[c.province,Array.isArray(c.city)?c.city.join(''):c.city,c.district,c.township,c.streetNumber?.street,c.streetNumber?.number]
    .filter((x):x is string=>typeof x==='string'&&!!x.trim()&&x!=='[]')
  const text:string[]=[]
  for(const part of parts){if(!text.join('').includes(part))text.push(part)}
  return text.join('')
}
const valid=(lat:number,lng:number)=>Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180

/** AMap JS Geocoder reports status==='complete'. In many versions result.info
 * is absent, so we must not additionally require info==='OK'. */
export async function reverseWithAmap(AMap:GeocoderAmap,lat:number,lng:number):Promise<string>{
  if(!valid(lat,lng))return ''
  const geocoder=await new Promise<GeocoderPlugin|null>(resolve=>{
    let settled=false
    const done=(value:GeocoderPlugin|null)=>{
      if(settled)return
      settled=true
      clearTimeout(timer)
      resolve(value)
    }
    const timer=setTimeout(()=>done(null),TIMEOUT)
    const create=()=>{
      try{done(AMap.Geocoder?new AMap.Geocoder({radius:1000,extensions:'base'}):null)}
      catch{done(null)}
    }
    try{
      // Map.ts loads Geocoder with the main JS API request. Use it directly
      // when present; dynamic plugin loading remains only as a compatibility
      // fallback for an already-loaded older AMap instance.
      if(AMap.Geocoder)create()
      else AMap.plugin('AMap.Geocoder',create)
    }catch{done(null)}
  })
  if(!geocoder)return ''
  const [gcjLat,gcjLng]=wgs84ToGcj02(lat,lng)
  return new Promise(resolve=>{
    let settled=false
    const done=(address:string)=>{
      if(settled)return
      settled=true
      clearTimeout(timer)
      resolve(address)
    }
    const timer=setTimeout(()=>done(''),TIMEOUT)
    try{
      geocoder.getAddress([gcjLng,gcjLat],(status,result)=>{
        done(status==='complete'?formatReverseAddress(result):'')
      })
    }catch{done('')}
  })
}

export type AmapRestRegeoResponse={
  status?:string|number
  info?:string
  infocode?:string
  regeocode?:{
    formatted_address?:string
    formattedAddress?:string
    addressComponent?:{
      country?:string
      province?:string
      city?:string|string[]
      district?:string
      township?:string
      streetNumber?:{street?:string;number?:string}
    }
  }
}
export type ReverseJsonp=(url:string)=>Promise<AmapRestRegeoResponse>
const REST_REVERSE_URL='https://restapi.amap.com/v3/geocode/regeo'

export type ReversePlace={address:string;country:string;province:string;city:string;district:string}
export function parseRestReversePlace(result:AmapRestRegeoResponse):ReversePlace{
  const component=result?.regeocode?.addressComponent
  const city=Array.isArray(component?.city)?component?.city.join(''):component?.city
  const province=typeof component?.province==='string'?component.province.trim():''
  return {
    address:formatRestReverseAddress(result),
    country:typeof component?.country==='string'?component.country.trim():'',
    province,
    city:typeof city==='string'&&city.trim()?city.trim():province,
    district:typeof component?.district==='string'?component.district.trim():''
  }
}

export function formatRestReverseAddress(result:AmapRestRegeoResponse):string{
  const regeo=result?.regeocode
  if(!regeo)return ''
  const formal=regeo.formatted_address||regeo.formattedAddress
  if(typeof formal==='string'&&formal.trim())return formal.trim()
  const component=regeo.addressComponent
  if(!component)return ''
  const parts=[component.province,Array.isArray(component.city)?component.city.join(''):component.city,
    component.district,component.township,component.streetNumber?.street,component.streetNumber?.number]
    .filter((value):value is string=>typeof value==='string'&&!!value.trim()&&value!=='[]')
  const output:string[]=[]
  for(const part of parts){
    const value=part.trim()
    if(value&&!output.join('').includes(value))output.push(value)
  }
  return output.join('')
}

export function buildRestReverseUrl(lat:number,lng:number,key:string):string{
  const [gcjLat,gcjLng]=wgs84ToGcj02(lat,lng)
  const params=new URLSearchParams({
    key:key.trim(),
    location:`${gcjLng},${gcjLat}`,
    extensions:'all',
    radius:'1000',
    output:'json'
  })
  return `${REST_REVERSE_URL}?${params.toString()}`
}

export function requestReverseJsonp(url:string):Promise<AmapRestRegeoResponse>{
  return new Promise((resolve,reject)=>{
    const parent=document.head||document.body
    if(!parent){reject(new Error('AMap JSONP unavailable'));return}
    const callbackName=`__mophotosAmapRegeo${Date.now()}${Math.floor(Math.random()*100000)}`
    const script=document.createElement('script')
    let settled=false
    const cleanup=()=>{
      clearTimeout(timer)
      delete (window as unknown as Record<string,unknown>)[callbackName]
      script.remove()
    }
    const done=(fn:()=>void)=>{
      if(settled)return
      settled=true
      cleanup()
      fn()
    }
    const timer=setTimeout(()=>done(()=>reject(new Error('AMap reverse geocode timeout'))),TIMEOUT)
    ;(window as unknown as Record<string,unknown>)[callbackName]=(data:AmapRestRegeoResponse)=>done(()=>resolve(data))
    script.async=true
    script.onerror=()=>done(()=>reject(new Error('AMap reverse geocode request failed')))
    script.src=url+(url.includes('?')?'&':'?')+'callback='+encodeURIComponent(callbackName)
    parent.appendChild(script)
  })
}


// AMap reverse geocoding only covers China; overseas coordinates come back
// empty. Fall back to OpenStreetMap Nominatim (WGS84, no key) so overseas
// photos still get place names. Nominatim usage policy: max 1 request/sec.
export type NominatimResponse={
  display_name?:string
  address?:{
    city?:string;town?:string;village?:string;municipality?:string;county?:string
    state?:string;province?:string;country?:string;suburb?:string;district?:string
  }
}
export function parseNominatimPlace(result:NominatimResponse):ReversePlace{
  const a=result?.address??{}
  const city=(a.city||a.town||a.village||a.municipality||a.county||'').trim()
  const province=(a.state||a.province||'').trim()
  return {
    address:typeof result?.display_name==='string'?result.display_name.trim():'',
    country:(a.country||'').trim(),
    province,
    city:city||province,
    district:(a.suburb||a.district||'').trim()
  }
}
let nominatimChain:Promise<unknown>=Promise.resolve()
let lastNominatimAt=0
export function reversePlaceOsm(lat:number,lng:number,fetcher:typeof fetch=fetch):Promise<ReversePlace>{
  const run=async():Promise<ReversePlace>=>{
    const wait=Math.max(0,lastNominatimAt+1100-Date.now())
    if(wait)await new Promise(r=>setTimeout(r,wait))
    lastNominatimAt=Date.now()
    const url=`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=10&accept-language=zh-CN`
    const response=await fetcher(url,{headers:{Accept:'application/json'}})
    if(!response.ok)throw new Error(`Nominatim ${response.status}`)
    return parseNominatimPlace(await response.json() as NominatimResponse)
  }
  const result=nominatimChain.then(run,run)
  nominatimChain=result.catch(()=>undefined)
  return result
}

const placeSuccess=new Map<string,ReversePlace>()
const placePending=new Map<string,Promise<ReversePlace>>()

/** Same reverse-geocoding path as the Eagle plugin:
 * AMap REST v3 regeo over JSONP. Stored EXIF/manual coordinates are WGS84, so
 * convert them to GCJ-02 before sending longitude,latitude to AMap.
 */
export async function reversePlace(
  lat:number,lng:number,key:string,requestJson:ReverseJsonp=requestReverseJsonp
):Promise<ReversePlace>{
  if(!valid(lat,lng)||!key.trim())return {address:'',country:'',province:'',city:'',district:''}
  const cacheKey=[lat.toFixed(5),lng.toFixed(5),key.trim()].join('|')
  if(placeSuccess.has(cacheKey))return placeSuccess.get(cacheKey)!
  if(placePending.has(cacheKey))return placePending.get(cacheKey)!
  const promise=(async()=>{
    const data=await requestJson(buildRestReverseUrl(lat,lng,key))
    if(String(data?.status)!=='1')throw new Error(data?.info||data?.infocode||'AMap reverse geocode failed')
    const place=parseRestReversePlace(data)
    if(place.address||place.city||place.province||place.country)return place
    // Overseas: AMap has no coverage, try OpenStreetMap instead.
    try{return await reversePlaceOsm(lat,lng)}catch{return place}
  })()
  placePending.set(cacheKey,promise)
  try{
    const value=await promise
    if(value.address||value.city||value.province||value.country){
      if(placeSuccess.size>=200)placeSuccess.delete(placeSuccess.keys().next().value!)
      placeSuccess.set(cacheKey,value)
    }
    return value
  }finally{placePending.delete(cacheKey)}
}
export async function reverseAddress(
  lat:number,lng:number,key:string,requestJson:ReverseJsonp=requestReverseJsonp
):Promise<string>{
  return (await reversePlace(lat,lng,key,requestJson)).address
}

/** Previous adapter retained for compatibility with existing consumers. */
const legacyCache=new Map<string,string>()
export async function cachedReverseWithAmap(AMap:GeocoderAmap,lat:number,lng:number):Promise<string>{
  const key=lat.toFixed(5)+','+lng.toFixed(5)
  if(legacyCache.has(key))return legacyCache.get(key)!
  const address=await reverseWithAmap(AMap,lat,lng)
  if(address)legacyCache.set(key,address)
  return address
}
