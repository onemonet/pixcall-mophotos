export type PlaceSearchResult={id:string;name:string;district:string;address:string;lat:number;lng:number}
type AmapTip={id?:unknown;name?:unknown;district?:unknown;address?:unknown;location?:unknown}
type AmapTipsResponse={status?:string;info?:string;tips?:AmapTip[]}
const INPUT_TIPS_URL='https://restapi.amap.com/v3/assistant/inputtips'
const TIMEOUT=6000

export function buildPlaceSearchUrl(keyword:string,key:string){
  const params=new URLSearchParams({key:key.trim(),keywords:keyword.trim(),datatype:'all',output:'json'})
  return `${INPUT_TIPS_URL}?${params.toString()}`
}
function parseLocation(value:unknown){
  const [lng,lat]=String(value??'').split(',').map(Number)
  return Number.isFinite(lat)&&Number.isFinite(lng)?{lat,lng}:null
}
export function normalizePlaceTips(tips:unknown):PlaceSearchResult[]{
  if(!Array.isArray(tips))return []
  return tips.flatMap((raw,index)=>{
    const tip=raw as AmapTip
    const location=parseLocation(tip.location)
    if(!location)return []
    return [{
      id:String(tip.id||`${index}-${String(tip.name||'')}`),
      name:String(tip.name||''),
      district:String(tip.district||''),
      address:Array.isArray(tip.address)?'':String(tip.address||''),
      ...location
    }]
  }).slice(0,8)
}
export function requestPlaceJsonp(url:string):Promise<AmapTipsResponse>{
  return new Promise((resolve,reject)=>{
    const parent=document.head||document.body
    if(!parent){reject(new Error('AMap place search unavailable'));return}
    const callbackName=`__mophotosAmapTips${Date.now()}${Math.floor(Math.random()*100000)}`
    const script=document.createElement('script')
    let settled=false
    const cleanup=()=>{clearTimeout(timer);delete (window as unknown as Record<string,unknown>)[callbackName];script.remove()}
    const done=(fn:()=>void)=>{if(settled)return;settled=true;cleanup();fn()}
    const timer=setTimeout(()=>done(()=>reject(new Error('AMap place search timeout'))),TIMEOUT)
    ;(window as unknown as Record<string,unknown>)[callbackName]=(data:AmapTipsResponse)=>done(()=>resolve(data))
    script.async=true
    script.onerror=()=>done(()=>reject(new Error('AMap place search failed')))
    script.src=url+(url.includes('?')?'&':'?')+'callback='+encodeURIComponent(callbackName)
    parent.appendChild(script)
  })
}
export async function searchPlaces(keyword:string,key:string,request=requestPlaceJsonp):Promise<PlaceSearchResult[]>{
  const text=keyword.trim()
  if(text.length<2||!key.trim())return []
  const data=await request(buildPlaceSearchUrl(text,key))
  if(data.status!=='1')throw new Error(data.info||'AMap place search failed')
  return normalizePlaceTips(data.tips)
}
