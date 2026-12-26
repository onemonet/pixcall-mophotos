import type {Entry} from 'pixcall'
import type {Geo} from './core.ts'

export type TimeRange={start:string;end:string}
export const MS_DAY=86_400_000
function dateText(value:unknown):string{
  if(typeof value==='number'&&Number.isFinite(value)){
    const time=value>1e12?value:value>1e9?value*1000:NaN
    return Number.isFinite(time)?new Date(time).toISOString().slice(0,10):''
  }
  if(typeof value!=='string')return ''
  const raw=value.trim()
  const match=/^(\d{4})[-/:](\d{1,2})[-/:](\d{1,2})/.exec(raw)
  if(!match)return ''
  const year=Number(match[1]),month=Number(match[2]),day=Number(match[3])
  if(year<1900||year>2100||month<1||month>12||day<1||day>31)return ''
  const time=new Date(Date.UTC(year,month-1,day))
  if(time.getUTCFullYear()!==year||time.getUTCMonth()!==month-1||time.getUTCDate()!==day)return ''
  return time.toISOString().slice(0,10)
}
export function photoDay(entry:Entry,geo?:Geo):string{
  return dateText(geo?.taken_at)||dateText(entry.creation)||dateText(entry.createdAt)||dateText(entry.modification)
}
export function dayToUtc(day:string):number{
  const value=dateText(day)
  return value?Date.parse(value+'T00:00:00Z'):NaN
}
export function utcToDay(time:number):string{
  return Number.isFinite(time)?new Date(time).toISOString().slice(0,10):''
}
export function filterByTime<T extends Entry>(entries:T[],rows:Record<string,Geo>,range:TimeRange|null):T[]{
  if(!range)return entries
  const start=Math.min(dayToUtc(range.start),dayToUtc(range.end))
  const end=Math.max(dayToUtc(range.start),dayToUtc(range.end))
  if(!Number.isFinite(start)||!Number.isFinite(end))return entries
  return entries.filter(entry=>{
    const date=dayToUtc(photoDay(entry,rows[entry.id]))
    return Number.isFinite(date)&&date>=start&&date<=end
  })
}
export type TimeViewport={start:number;end:number}
export type TimeHistogram={min:number;max:number;bins:number[];dated:number;maxCount:number}

/** Keep the zoomed window within the full photo-date extent while preserving
 * its span. The viewport is independent from the photo filter range. */
export function clampTimelineViewport(full:TimeViewport,viewport:TimeViewport):TimeViewport{
  const fullSpan=full.end-full.start
  if(!Number.isFinite(fullSpan)||fullSpan<=0)return {...full}
  const requestedSpan=viewport.end-viewport.start
  if(!Number.isFinite(requestedSpan)||requestedSpan<=0)return {...full}
  const span=Math.min(fullSpan,requestedSpan)
  const start=Math.max(full.start,Math.min(full.end-span,viewport.start))
  return {start,end:start+span}
}
/** Eagle-style wheel zoom anchored at the cursor's date.
 * Negative wheel movement zooms in (0.8), positive zooms out (1.25).
 * One day is the minimum zoomable extent, unless the whole extent is shorter. */
export function zoomTimelineViewport(full:TimeViewport,view:TimeViewport,ratio:number,factor:number):TimeViewport{
  if(!Number.isFinite(ratio)||!Number.isFinite(factor)||factor<=0)return clampTimelineViewport(full,view)
  const current=clampTimelineViewport(full,view)
  const fullSpan=full.end-full.start
  if(fullSpan<=0)return {...full}
  const nextSpan=Math.min(fullSpan,Math.max(Math.min(MS_DAY,fullSpan),(current.end-current.start)*factor))
  const focusRatio=Math.max(0,Math.min(1,ratio))
  const focus=current.start+(current.end-current.start)*focusRatio
  const start=focus-nextSpan*focusRatio
  return clampTimelineViewport(full,{start,end:start+nextSpan})
}

export function timelineHistogram(entries:Entry[],rows:Record<string,Geo>,binCount=72,viewport?:TimeViewport):TimeHistogram|null{
  const values=entries.map(entry=>dayToUtc(photoDay(entry,rows[entry.id]))).filter(Number.isFinite)
  if(!values.length)return null
  // Avoid spreading large libraries into the call argument stack.
  let min=Infinity,max=-Infinity
  for(const value of values){if(value<min)min=value;if(value>max)max=value}
  const view=viewport?clampTimelineViewport({start:min,end:max},viewport):{start:min,end:max}
  const bins=Array.from({length:Math.max(1,binCount)},()=>0)
  // Include the ending day in the last bar at any zoom level.
  const span=Math.max(MS_DAY,view.end-view.start+MS_DAY)
  for(const day of values){
    if(day<view.start||day>view.end)continue
    const n=Math.min(bins.length-1,Math.max(0,Math.floor((day-view.start)/span*bins.length)))
    bins[n]++
  }
  return {min:view.start,max:view.end,bins,dated:values.length,maxCount:Math.max(...bins)}
}
export function timelineRatioToDay(ratio:number,histogram:TimeHistogram):string{
  const normalized=Math.max(0,Math.min(1,ratio))
  const span=Math.max(0,histogram.max-histogram.min)
  return utcToDay(histogram.min+Math.round(span*normalized/MS_DAY)*MS_DAY)
}
export function timelineDayToRatio(day:string,histogram:TimeHistogram):number{
  const span=Math.max(MS_DAY,histogram.max-histogram.min)
  const time=dayToUtc(day)
  return Number.isFinite(time)?Math.max(0,Math.min(1,(time-histogram.min)/span)):0
}
