import type {Entry} from 'pixcall'
import type {Geo} from '../../core.ts'
import {indexPhotosByDay,sortPhotos} from './catalog.ts'
import {buildJustifiedRows,MIN_GALLERY_WIDTH} from './justifiedRows.ts'

export const TIMELINE_GAP=6
export const DAY_HEADER=34
export const DAY_FOOTER=18
export const MIN_THUMB=132
const MAP_ROW_CAPACITY=3
export const TIMELINE_OVERSCAN=1000

type PhotoGroup={
  key:string
  entries:Entry[]
  strip?:{tiles:{left:number;width:number;heading:string}[];height:number;header:number}
}
export type DateSection=PhotoGroup & {
  monthKey:string
  year:string
  top:number
  height:number
}
export type MonthMarker={key:string;year:string;top:number;section:number;count:number}
export type YearMarker={key:string;top:number;section:number;count:number}
export type PhotoTimelineLayout={
  photos:Entry[]
  sections:DateSection[]
  months:MonthMarker[]
  years:YearMarker[]
  totalHeight:number
  columns:number
  tileSize:number
}
/** Date-only index: scoped Pixcall entry metadata, never original image bytes. */
export function buildPhotoTimeline(entries:Entry[],availableWidth:number,rows:Readonly<Record<string,Geo>>={},mapRows=false,adaptiveRows=false):PhotoTimelineLayout{
  const photos=sortPhotos(entries,rows)
  const width=Math.max(MIN_GALLERY_WIDTH,availableWidth)
  const columns=Math.max(2,Math.floor((width+TIMELINE_GAP)/(MIN_THUMB+TIMELINE_GAP)))
  const tileSize=(width-(columns-1)*TIMELINE_GAP)/columns
  const sections:DateSection[]=[]
  const months:MonthMarker[]=[]
  const years:YearMarker[]=[]
  let offset=0
  let lastMonth=''
  let lastYear=''
  const byDay=indexPhotosByDay(photos,rows)
  const groups=mapRows?mapPhotoRows(byDay,width):adaptiveRows?adaptivePhotoRows(byDay,width):Array.from(byDay,([key,entries]):PhotoGroup=>({key,entries}))
  for(const group of groups){
    const {key,entries:items,strip}=group
    const monthKey=key==='unknown'?'unknown':key.slice(0,7)
    const year=monthKey==='unknown'?'unknown':monthKey.slice(0,4)
    if(monthKey!==lastMonth){
      months.push({key:monthKey,year,top:offset,section:sections.length,count:0})
      lastMonth=monthKey
    }
    if(year!==lastYear){
      years.push({key:year,top:offset,section:sections.length,count:0})
      lastYear=year
    }
    const rows=Math.ceil(items.length/columns)
    const height=strip?strip.header+strip.height+TIMELINE_GAP
      :DAY_HEADER+Math.max(0,rows*tileSize+(rows-1)*TIMELINE_GAP)+DAY_FOOTER
    sections.push({...group,monthKey,year,top:offset,height})
    months[months.length-1].count+=items.length
    years[years.length-1].count+=items.length
    offset+=height
  }
  return {photos,sections,months,years,totalHeight:offset,columns:mapRows||adaptiveRows?MAP_ROW_CAPACITY:columns,tileSize}
}

function adaptivePhotoRows(byDay:Map<string,Entry[]>,width:number):PhotoGroup[]{
  const groups:PhotoGroup[]=[]
  for(const [day,entries] of byDay){
    const rows=buildJustifiedRows(entries,width)
    rows.forEach((row,rowIndex)=>{
      groups.push({
        key:day,
        entries:row.tiles.map(tile=>tile.entry),
        strip:{
          height:row.height,
          header:rowIndex===0?DAY_HEADER:0,
          tiles:row.tiles.map((tile,index)=>({left:tile.left,width:tile.width,heading:rowIndex===0&&index===0?day:''}))
        }
      })
    })
  }
  return groups
}

// Keep month boundaries on row boundaries so the date rail can seek precisely.
function mapPhotoRows(byDay:Map<string,Entry[]>,width:number):PhotoGroup[]{
  const groups:PhotoGroup[]=[]
  let row:{entry:Entry;day:string;ratio:number;heading:string}[]=[]
  let sum=0
  function finish(){
    if(!row.length)return
    const fittedHeight=(width-(row.length-1)*TIMELINE_GAP)/sum
    // A complete three-photo map row should be justified to the full panel width.
    // Keep the height cap only for incomplete rows so one or two portraits do not become enormous.
    const height=row.length===MAP_ROW_CAPACITY?fittedHeight:Math.min(width*.52,fittedHeight)
    let left=0
    const tiles=row.map(({ratio,heading})=>{
      const tile={left,width:ratio*height,heading}
      left+=tile.width+TIMELINE_GAP
      return tile
    })
    groups.push({key:row[0].day,entries:row.map(item=>item.entry),
      strip:{height,header:tiles.some(tile=>tile.heading)?DAY_HEADER:0,tiles}})
    row=[];sum=0
  }
  for(const [day,entries] of byDay){
    if(row.length&&row[0].day.slice(0,7)!==day.slice(0,7))finish()
    for(const [i,entry] of entries.entries()){
      const ratio=entry.imageWidth>0&&entry.imageHeight>0?entry.imageWidth/entry.imageHeight:1
      if(row.length===MAP_ROW_CAPACITY||(row.length&&sum+ratio>3.5&&(sum>=1.8||ratio>=2.5)))finish()
      row.push({entry,day,ratio,heading:i===0?day:''})
      sum+=ratio
    }
  }
  finish()
  return groups
}
export function sectionAt(layout:PhotoTimelineLayout,offset:number):number{
  const arr=layout.sections
  if(!arr.length)return -1
  let lo=0,hi=arr.length-1
  while(lo<=hi){
    const mid=(lo+hi)>>1
    if(arr[mid].top+arr[mid].height<=offset)lo=mid+1
    else if(arr[mid].top>offset)hi=mid-1
    else return mid
  }
  return Math.max(0,Math.min(lo,arr.length-1))
}
export function visibleTimelineRange(layout:PhotoTimelineLayout,top:number,viewportHeight:number,overscan=TIMELINE_OVERSCAN):
  {start:number;end:number;before:number;after:number}{
  if(!layout.sections.length)return {start:0,end:0,before:0,after:0}
  const start=sectionAt(layout,Math.max(0,top-overscan))
  const end=Math.min(layout.sections.length,sectionAt(layout,top+Math.max(1,viewportHeight)+overscan)+1)
  const before=layout.sections[start].top
  const last=layout.sections[end-1]
  const after=Math.max(0,layout.totalHeight-(last.top+last.height))
  return {start,end,before,after}
}
export function findTimelineMonth(layout:PhotoTimelineLayout,monthKey:string):MonthMarker|undefined{
  return layout.months.find(month=>month.key===monthKey)
}
export function timelineMonthLabel(key:string,locale:string):string{
  if(key==='unknown')return locale.startsWith('zh')?'未知日期':'Undated'
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key))return key
  if(locale.startsWith('zh'))return key.slice(0,4)+'年'+Number(key.slice(5))+'月'
  return new Date(key+'-01T12:00:00').toLocaleDateString(locale,{year:'numeric',month:'long'})
}
