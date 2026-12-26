import type {Entry,PluginContext} from 'pixcall'
import {openImagePreview} from '../../imagePreview'
import {urls} from '../../mediaUrls'
import {nearbyPhotos} from './catalog'

/** Keep virtual timelines bounded; explicit albums retain full navigation. */
export function openPhotoPreview(context:PluginContext,entries:Entry[],id:string,mode:'all'|'nearby'='all'):boolean{
  const list=mode==='nearby'?nearbyPhotos(entries,id):entries
  return openImagePreview(list.map(entry=>{
    const {original,thumb}=urls(context,entry)
    return {id:entry.id,name:entry.name,original,thumbnail:thumb}
  }),id)
}
