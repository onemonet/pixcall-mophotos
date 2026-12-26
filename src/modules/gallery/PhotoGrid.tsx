import {useEffect,useMemo,useRef,useState} from 'react'
import type {Entry,PluginContext} from 'pixcall'
import type {Geo} from '../../core.ts'
import {openPhotoPreview} from './openPhotoPreview'
import {PhotoThumbnail,useDayLabel} from './photoVisuals'
import {urls} from '../../mediaUrls'
import {groupPhotosByDay,sortPhotos} from './catalog'
import {buildJustifiedRows,JUSTIFIED_GAP,MIN_GALLERY_WIDTH} from './justifiedRows'
import {t} from '../../i18n'

export default function PhotoGrid({entries,rows,context,grouped=true}:{
  entries:Entry[];rows:Record<string,Geo>;context:PluginContext;grouped?:boolean
}){
  const [error,setError]=useState('')
  const [width,setWidth]=useState(900)
  const host=useRef<HTMLDivElement|null>(null)
  const dayLabel=useDayLabel()
  const groups=useMemo(()=>grouped?groupPhotosByDay(entries,rows):[{key:'all',items:sortPhotos(entries,rows)}],[entries,rows,grouped])
  const ordered=useMemo(()=>groups.flatMap(group=>group.items),[groups])
  useEffect(()=>{
    const node=host.current
    if(!node)return
    const update=()=>setWidth(Math.max(MIN_GALLERY_WIDTH,node.clientWidth))
    update()
    const observer=new ResizeObserver(update);observer.observe(node)
    return()=>observer.disconnect()
  },[])
  const open=(id:string)=>setError(openPhotoPreview(context,ordered,id)?'':t('previewUnavailable'))
  return <div ref={host} className="space-y-7">
    {!!error&&<p role="alert" className="text-sm text-danger">{error}</p>}
    {groups.map(group=>{
      const photoRows=buildJustifiedRows(group.items,width)
      return <section key={group.key} aria-label={group.key}>
        {grouped&&<div className="mb-3 flex items-center gap-3">
          <h3 className="text-sm font-semibold text-foreground">{dayLabel(group.key)}</h3>
          <span className="text-xs text-default-400">{group.items.length}</span>
        </div>}
        <div className="flex flex-col" style={{gap:JUSTIFIED_GAP}}>
          {photoRows.map((row,rowIndex)=><div key={group.key+'-'+rowIndex} className="relative" style={{height:row.height}}>
            {row.tiles.map(tile=>{
              const src=urls(context,tile.entry).thumb
              return <button key={tile.entry.id} type="button" onClick={()=>open(tile.entry.id)}
                title={tile.entry.name} aria-label={tile.entry.name}
                className="photo-hover-overlay group absolute top-0 overflow-hidden rounded-none bg-default-100 outline-none focus-visible:ring-2 focus-visible:ring-primary"
                style={{left:tile.left,width:tile.width,height:row.height}}>
                <PhotoThumbnail src={src}/>
              </button>
            })}
          </div>)}
        </div>
      </section>
    })}
    {!ordered.length&&<div className="py-12 text-center text-sm text-default-500">{t('noPhotos')}</div>}
  </div>
}
