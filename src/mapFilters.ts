import type {Entry} from 'pixcall'
import {coordinates,type Geo} from './core.ts'

export type FilterDimension='years'|'cameras'|'lenses'|'gpsModes'
export type MapFilters={years:string[];cameras:string[];lenses:string[];gpsModes:string[]}
export type FacetOption={value:string;label:string;count:number;selected:boolean}
export type FilterFacets=Record<FilterDimension,FacetOption[]>
export const EMPTY_FILTERS:MapFilters={years:[],cameras:[],lenses:[],gpsModes:[]}
export function hasActiveFilters(filters:MapFilters){
  return Object.values(filters).some(values=>values.length>0)
}
export function toggleFilter(filters:MapFilters,dimension:FilterDimension,value:string,checked:boolean):MapFilters{
  const values=filters[dimension]
  return {...filters,[dimension]:checked?[...new Set([...values,value])]:values.filter(item=>item!==value)}
}
function text(value:unknown){return typeof value==='string'?value.trim():''}
export function yearOf(entry:Entry,geo?:Geo){
  const raw=text(geo?.taken_at)||text(entry.creation)||text(entry.modification)||text(entry.createdAt)
  const match=/^(\d{4})[-/:]/.exec(raw)
  return match && Number(match[1])>=1900 && Number(match[1])<=2100?match[1]:''
}
export function cameraKey(geo?:Geo){
  const make=text(geo?.camera_make),model=text(geo?.camera_model)
  return make||model?make+'\u0000'+model:''
}
function cameraLabel(key:string){
  const [make,model]=key.split('\u0000')
  return make&&model&&model.toLocaleLowerCase().startsWith(make.toLocaleLowerCase())?model:[make,model].filter(Boolean).join(' ')
}
export function gpsMode(geo?:Geo){return coordinates(geo)?'mapped':'missing'}
export function matchesFilter(entry:Entry,geo:Geo|undefined,filters:MapFilters,search='',except?:FilterDimension){
  const q=search.trim().toLocaleLowerCase()
  if(q&&!entry.name.toLocaleLowerCase().includes(q))return false
  if(except!=='years' && filters.years.length && !filters.years.includes(yearOf(entry,geo)))return false
  if(except!=='cameras' && filters.cameras.length && !filters.cameras.includes(cameraKey(geo)))return false
  if(except!=='lenses' && filters.lenses.length && !filters.lenses.includes(text(geo?.lens_model)))return false
  if(except!=='gpsModes' && filters.gpsModes.length && !filters.gpsModes.includes(gpsMode(geo)))return false
  return true
}
export function filterEntries<T extends Entry>(entries:T[],rows:Record<string,Geo>,filters:MapFilters,search=''):T[]{
  return entries.filter(entry=>matchesFilter(entry,rows[entry.id],filters,search))
}
/** As in Eagle: a facet's options are counted after applying all OTHER facets.
 * Selected zero-count options remain in the menu for easy deselection.
 */
export function buildFacets(entries:Entry[],rows:Record<string,Geo>,filters:MapFilters,search=''):FilterFacets{
  const dims:FilterDimension[]=['years','cameras','lenses','gpsModes']
  const result={} as FilterFacets
  for(const dimension of dims){
    const values=new Map<string,number>()
    for(const entry of entries){
      const geo=rows[entry.id]
      if(!matchesFilter(entry,geo,filters,search,dimension))continue
      const value=dimension==='years'?yearOf(entry,geo)
        :dimension==='cameras'?cameraKey(geo)
        :dimension==='lenses'?text(geo?.lens_model)
        :gpsMode(geo)
      if(value)values.set(value,(values.get(value)??0)+1)
    }
    if(dimension==='gpsModes'){
      for(const mode of ['mapped','missing'])if(!values.has(mode))values.set(mode,0)
    }
    for(const selected of filters[dimension])if(!values.has(selected))values.set(selected,0)
    const options=[...values].map(([value,count])=>({
      value,count,selected:filters[dimension].includes(value),
      label:dimension==='cameras'?cameraLabel(value):value
    }))
    options.sort((left,right)=>{
      if(dimension==='years')return Number(right.value)-Number(left.value)
      if(dimension==='gpsModes')return left.value==='mapped'?-1:right.value==='mapped'?1:0
      return left.label.localeCompare(right.label,'zh-CN')
    })
    result[dimension]=options
  }
  return result
}

