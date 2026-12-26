import type {Entry} from 'pixcall'
import type {Geo} from '../../core.ts'

export function isLibraryPhoto(entry:Entry):boolean{
  return !entry.isDeleted&&!entry.isFolder&&(entry.mediaType==='image'||entry.contentType?.startsWith('image/'))
}
export function entryDate(entry:Entry,rows:Readonly<Record<string,Geo>>={}):string{
  return rows[entry.id]?.taken_at||entry.creation||entry.createdAt||entry.modification||''
}
export function dateGroupKey(entry:Entry,rows:Readonly<Record<string,Geo>>={}):string{
  const date=entryDate(entry,rows)
  const match=/^(\d{4})[-:/](\d{2})[-:/](\d{2})/.exec(date)
  return match?match[1]+'-'+match[2]+'-'+match[3]:'unknown'
}
function uniquePhotos(entries:Entry[]):Entry[]{
  return [...new Map(entries.filter(isLibraryPhoto).map(entry=>[entry.id,entry])).values()]
}

const PREVIEW_RADIUS=100
/** Return just the adjacent items for virtualized timelines. Never open an unrelated image. */
export function nearbyPhotos(entries:Entry[],id:string):Entry[]{
  const index=entries.findIndex(entry=>entry.id===id)
  return index<0?[]:entries.slice(Math.max(0,index-PREVIEW_RADIUS),index+PREVIEW_RADIUS+1)
}

export function sortPhotos(entries:Entry[],rows:Readonly<Record<string,Geo>>={}):Entry[]{
  return uniquePhotos(entries)
    .sort((a,b)=>entryDate(b,rows).localeCompare(entryDate(a,rows))||a.id.localeCompare(b.id))
}
/** Build the index without re-sorting a timeline that is already in display order. */
export function indexPhotosByDay(ordered:Entry[],rows:Readonly<Record<string,Geo>>={}):Map<string,Entry[]>{
  const groups=new Map<string,Entry[]>()
  for(const photo of ordered){
    const key=dateGroupKey(photo,rows)
    const bucket=groups.get(key)??[]
    bucket.push(photo)
    groups.set(key,bucket)
  }
  return groups
}
export function groupPhotosByDay(entries:Entry[],rows:Readonly<Record<string,Geo>>={}):{key:string;items:Entry[]}[]{
  return Array.from(indexPhotosByDay(sortPhotos(entries,rows),rows),([key,items])=>({key,items}))
}
export function personEntryIds(faces:ReadonlyArray<{person_id:string|null;entry_id:string}>,personId:string):string[]{
  return [...new Set(faces.filter(face=>face.person_id===personId).map(face=>face.entry_id))]
}

export type OnThisDayGroup={year:number;yearsAgo:number;items:Entry[]}
export function onThisDayGroups(entries:Entry[],rows:Readonly<Record<string,Geo>>={},now=new Date()):OnThisDayGroup[]{
  const month=String(now.getMonth()+1).padStart(2,'0'),day=String(now.getDate()).padStart(2,'0'),currentYear=now.getFullYear()
  const groups=new Map<number,Entry[]>()
  // Ignore the Pixcall import date: it is not evidence of when the photo was taken.
  for(const entry of uniquePhotos(entries)){
    const date=rows[entry.id]?.taken_at||entry.creation||''
    const match=/^(\d{4})[-/:](\d{2})[-/:](\d{2})/.exec(date)
    if(!match||match[2]!==month||match[3]!==day)continue
    const year=Number(match[1])
    if(!Number.isFinite(year)||year>=currentYear)continue
    const bucket=groups.get(year)??[]
    bucket.push(entry);groups.set(year,bucket)
  }
  return [...groups].sort(([a],[b])=>b-a).map(([year,items])=>({
    year,yearsAgo:currentYear-year,items:sortPhotos(items,rows)
  }))
}
