import type {Entry} from 'pixcall'
import {coordinates,type Geo} from '../../core.ts'
import {sortPhotos} from '../gallery/catalog.ts'
import {placeCellKey,type PlaceRecord} from './store.ts'

export type PlaceGroup={key:string;label:string;country:string;province:string;city:string;district:string;items:Entry[]}
export function groupPhotosByPlace(entries:Entry[],rows:Readonly<Record<string,Geo>>,places:Readonly<Record<string,PlaceRecord>>):PlaceGroup[]{
  const groups=new Map<string,PlaceGroup>()
  for(const entry of entries){
    const point=coordinates(rows[entry.id])
    if(!point)continue
    const place=places[placeCellKey(point[0],point[1])]
    if(!place)continue
    const label=place.city||place.district||place.province||place.country
    if(!label)continue
    const key=[place.country,place.province,place.city||place.district].join('|')
    const group=groups.get(key)??{key,label,country:place.country,province:place.province,city:place.city,district:place.district,items:[]}
    group.items.push(entry);groups.set(key,group)
  }
  return [...groups.values()].map(group=>({...group,items:sortPhotos(group.items,rows)}))
    .sort((a,b)=>b.items.length-a.items.length||a.label.localeCompare(b.label,'zh-CN'))
}
