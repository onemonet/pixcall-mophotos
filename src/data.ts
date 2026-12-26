import pixcall, {type PluginContext,type Entry,type Folder} from 'pixcall'
import {connect as connectSqlite,type Database,type DatabaseSession} from './sqliteClient'
import exifr from 'exifr'
import {t} from './i18n'
import {DB_RELATIVE_PATH,normalizePath,fingerprint,validCoordinates,folderScope,type GeoScan} from './core'
import {isWindows,sameLibrary} from './libraryRoot'
import {urls} from './mediaUrls'

const MAX_JPEG_BYTES=64*1024*1024
const READ_TIMEOUT_MS=20_000
export async function listFolders(){
  const folders:Folder[]=[];let cursor:string|undefined
  do{const page=await pixcall.folders.list({limit:200,cursor});folders.push(...page.folders);cursor=page.nextCursor??undefined}while(cursor)
  return folders.filter(folder=>!folder.inTrash)
}
export async function folderImages(context:PluginContext,folders:Folder[],id:string,signal:AbortSignal){
  const scope=folderScope(folders,id),entries:Entry[]=[]
  if(!scope.size)return entries
  let cursor:string|undefined
  // SDK 0.2.1 has no folder filter: enumerate metadata only after a folder is chosen.
  // Original bytes and GPS are read later, exclusively for this scoped result.
  do{
    signal.throwIfAborted()
    if(!sameLibrary(context,await pixcall.getContext()))throw new Error(t('libraryChanged'))
    const page=await pixcall.entries.list({limit:200,cursor})
    entries.push(...page.entries.filter(e=>scope.has(e.parentId)&&!e.isFolder&&!e.isDeleted&&(e.mediaType==='image'||e.contentType?.startsWith('image/'))))
    cursor=page.nextCursor??undefined
  }while(cursor)
  signal.throwIfAborted()
  // The final asynchronous page may have completed after a library switch.
  if(!sameLibrary(context,await pixcall.getContext()))throw new Error(t('libraryChanged'))
  signal.throwIfAborted()
  return [...new Map(entries.map(e=>[e.id,e])).values()]
}
export function dataDirectory(context:PluginContext) {
  const path=context.library.path
  return isWindows(context)?path.replace(/[\\/]+$/,''):path.replace(/\/+$/,'')
}
export function databaseFilePath(context:PluginContext){
  const path=dataDirectory(context)+'/'+DB_RELATIVE_PATH
  return isWindows(context)?path.replace(/\//g,'\\'):path
}
export function lastFolderStorageKey(context:PluginContext){
  return 'lastFolder.v1:'+normalizePath(context.library.path,isWindows(context))
}
export type {Database,DatabaseSession}
export const connect=connectSqlite
export async function loadRows(connection:Database,entries:Entry[]){return connection.readRows(entries)}
export function exifField(value:unknown):string{
  if(typeof value==='string')return value.trim().slice(0,255)
  if(typeof value==='number' && Number.isFinite(value))return String(value)
  return ''
}
export function exifDate(value:unknown):string{
  // EXIF DateTimeOriginal represents camera-local civil time, not UTC. Preserve
  // the captured calendar day/year for the year facet and grouped photos.
  const pad=(n:number)=>String(n).padStart(2,'0')
  if(value instanceof Date){
    if(!Number.isFinite(value.getTime()))return ''
    return String(value.getFullYear())+'-'+pad(value.getMonth()+1)+'-'+pad(value.getDate())+
      'T'+pad(value.getHours())+':'+pad(value.getMinutes())+':'+pad(value.getSeconds())
  }
  const raw=exifField(value)
  if(!raw)return ''
  const normalized=raw.replace(/^(\d{4}):(\d{2}):(\d{2})[ T]/,'$1-$2-$3T')
  return Number.isFinite(new Date(normalized).getTime())?normalized:''
}
export async function scan(context:PluginContext,entry:Entry,signal:AbortSignal):Promise<GeoScan> {
  let lat:number|null=null,lng:number|null=null,status='unsupported',error=''
  let camera_make='',camera_model='',lens_model='',taken_at='',metadata_scanned=1
  if(entry.contentType==='image/jpeg' || /\.jpe?g$/i.test(entry.name)) {
    try {
      if(entry.size>MAX_JPEG_BYTES) throw new Error(t('tooLarge'))
      const url=urls(context,entry).original
      if(!url) throw new Error(t('noOriginal'))
      const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(READ_TIMEOUT_MS)])})
      if(!response.ok) throw new Error(`${t('readFailed')} (${response.status})`)
      // Check streamed bytes too: metadata size alone may be stale.
      const chunks:Uint8Array[]=[];let length=0
      if(!response.body) throw new Error(t('emptyOriginal'))
      const reader=response.body.getReader()
      try {while(true) {const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>MAX_JPEG_BYTES)throw new Error(t('tooLarge'));chunks.push(value)}} finally {await reader.cancel().catch(()=>{})}
      signal.throwIfAborted()
      if(!length)throw new Error(t('emptyOriginal'))
      const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
      const parsed=await exifr.parse(bytes,{tiff:true,exif:true,gps:true,xmp:true})
      camera_make=exifField(parsed?.Make)
      camera_model=exifField(parsed?.Model)
      lens_model=exifField(parsed?.LensModel??parsed?.Lens??parsed?.LensInfo)
      taken_at=exifDate(parsed?.DateTimeOriginal??parsed?.CreateDate??parsed?.DateTimeDigitized)
      const gps=parsed
      if(gps && validCoordinates(gps.latitude,gps.longitude)){lat=gps.latitude;lng=gps.longitude;status='ok'}
      else if(gps && (gps.latitude!==undefined || gps.longitude!==undefined)) throw new Error(t('invalidGps'))
      else status='no_gps'
    } catch(e) {if(signal.aborted)throw e;status='error';metadata_scanned=0;error=e instanceof Error?e.message:String(e)}
  }
  signal.throwIfAborted()
  return {entry_id:entry.id,fingerprint:fingerprint(entry),lat,lng,status,error,scanned_at:new Date().toISOString(),camera_make,camera_model,lens_model,taken_at,metadata_scanned}
}
export function saveScan(db:Database,row:GeoScan):Promise<GeoScan> {
  return db.saveScan(row)
}
