import type {PlaceRecord} from './store.ts'
import type {ReversePlace} from '../../reverseGeocode.ts'

type Point={lat:number;lng:number}
const CONCURRENT_LOOKUPS=3

// Place names are on by default; only an explicit stored opt-out disables.
export function reverseGeocodingOptedIn(value:unknown):boolean{
  return value!=='false'
}

export async function lookupMissingPlaces(
  cells:ReadonlyMap<string,Point>,
  existing:Readonly<Record<string,PlaceRecord>>,
  options:{
    enabled:boolean
    lookup:(lat:number,lng:number)=>Promise<ReversePlace>
    signal:AbortSignal
    onError?:(error:unknown)=>void
    now?:()=>string
  }
):Promise<PlaceRecord[]>{
  if(!options.enabled||options.signal.aborted)return []
  const missing=[...cells].filter(([key])=>!existing[key])
  const generated:PlaceRecord[]=[]
  const now=options.now??(()=>new Date().toISOString())
  let next=0
  await Promise.all(Array.from({length:Math.min(CONCURRENT_LOOKUPS,missing.length)},async()=>{
    while(next<missing.length&&!options.signal.aborted){
      const [key,{lat,lng}]=missing[next++]!
      try{
        const place=await options.lookup(lat,lng)
        if(options.signal.aborted)return
        if(place.address||place.city||place.province||place.country){
          generated.push({cell_key:key,lat,lng,...place,updated_at:now()})
        }
      }catch(error){
        if(!options.signal.aborted)options.onError?.(error)
      }
    }
  }))
  return options.signal.aborted?[]:generated
}
