import {useMemo,useState} from 'react'
import type {Entry,PluginContext} from 'pixcall'
import {MapPin} from 'lucide-react'
import {openPhotoPreview} from './openPhotoPreview'
import {PhotoThumbnail,useDayLabel} from './photoVisuals'
import {urls} from '../../mediaUrls'
import {t} from '../../i18n'
import {type PhotoTimelineLayout,visibleTimelineRange,TIMELINE_GAP,DAY_HEADER,TIMELINE_OVERSCAN} from './photoTimeline.ts'

export default function VirtualPhotoTimeline({layout,context,scrollTop,viewportHeight,onPhotoClick,onPhotoDoubleClick,onPhotoLocate,locatableIds,selectedId}:{
  layout:PhotoTimelineLayout;context:PluginContext;scrollTop:number;viewportHeight:number
  onPhotoClick?:(entry:Entry)=>void;onPhotoDoubleClick?:(entry:Entry)=>void;onPhotoLocate?:(entry:Entry)=>void;locatableIds?:ReadonlySet<string>;selectedId?:string
}){
  const [error,setError]=useState('')
  const dayLabel=useDayLabel()
  const visible=useMemo(()=>visibleTimelineRange(layout,scrollTop,viewportHeight),[layout,scrollTop,viewportHeight])
  const open=(entry:Entry)=>setError(openPhotoPreview(context,layout.photos,entry.id,'nearby')?'':t('previewUnavailable'))
  return <div aria-label={t('galleryTimelineContent')} style={{minHeight:layout.totalHeight}}>
    {!!error&&<p role="alert" className="mb-3 rounded-lg bg-danger-50 p-2 text-sm text-danger">{error}</p>}
    <div aria-hidden="true" style={{height:visible.before}}/>
    {layout.sections.slice(visible.start,visible.end).map(section=>{
      const totalRows=Math.ceil(section.entries.length/layout.columns)
      const rowHeight=layout.tileSize+TIMELINE_GAP
      const gridHeight=Math.max(0,totalRows*layout.tileSize+(totalRows-1)*TIMELINE_GAP)
      const relativeStart=scrollTop-TIMELINE_OVERSCAN-section.top-DAY_HEADER
      const relativeEnd=scrollTop+viewportHeight+TIMELINE_OVERSCAN-section.top-DAY_HEADER
      const rowStart=Math.max(0,Math.min(totalRows,Math.floor(relativeStart/rowHeight)))
      const rowEnd=Math.max(rowStart,Math.min(totalRows,Math.ceil(relativeEnd/rowHeight)))
      const preloadStart=Math.max(0,Math.floor((scrollTop-section.top-DAY_HEADER)/rowHeight)-1)
      const preloadEnd=Math.min(totalRows,Math.ceil((scrollTop+viewportHeight-section.top-DAY_HEADER)/rowHeight)+1)
      const strip=section.strip
      const thumbnails=strip?section.entries:section.entries.slice(rowStart*layout.columns,rowEnd*layout.columns)
      const label=dayLabel(section.key)
      return <section key={section.entries[0].id} data-timeline-day={section.key}
        style={{height:section.height}} aria-label={label}>
        {strip?strip.header>0&&<div className="relative" style={{height:strip.header}}>
          {strip.tiles.map((tile,i)=>{
            if(!tile.heading)return null
            const next=strip.tiles.slice(i+1).find(other=>other.heading)
            const title=dayLabel(tile.heading)
            return <h3 key={tile.heading} title={title}
              className="absolute inset-y-0 flex items-center overflow-hidden whitespace-nowrap text-xs font-medium"
              style={{left:tile.left,width:next?next.left-tile.left-TIMELINE_GAP:undefined,right:next?undefined:0}}>
              <span className="truncate">{title}</span>
            </h3>
          })}
        </div>:<div style={{height:DAY_HEADER}} className="sticky top-0 z-10 flex items-center gap-2 bg-background/95 backdrop-blur-sm">
          <h3 className="text-sm font-semibold">{label}</h3>
          <span className="text-xs text-default-400">{section.entries.length}</span>
        </div>}
        <div className="relative" style={{height:strip?.height??gridHeight}}>
          {thumbnails.map((entry,index)=>{
            const ordinal=rowStart*layout.columns+index
            const row=Math.floor(ordinal/layout.columns)
            const col=ordinal%layout.columns
            const thumb=urls(context,entry).thumb
            const locatable=!!onPhotoLocate&&(!locatableIds||locatableIds.has(entry.id))
            return <div key={entry.id} data-timeline-photo={entry.id}
              className={'photo-hover-overlay group absolute overflow-hidden rounded-none bg-default-100 '+(selectedId===entry.id?'ring-2 ring-primary':'')}
              style={strip?{left:strip.tiles[index].left,top:0,width:strip.tiles[index].width,height:strip.height}
                :{left:col*rowHeight,top:row*rowHeight,width:layout.tileSize,height:layout.tileSize}}>
              <button type="button" title={entry.name} aria-label={entry.name}
                onClick={()=>onPhotoClick?onPhotoClick(entry):open(entry)}
                onDoubleClick={()=>onPhotoDoubleClick?onPhotoDoubleClick(entry):undefined}
                className="size-full cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                <PhotoThumbnail src={thumb} loading={row>=preloadStart&&row<preloadEnd?'eager':'lazy'}/>
              </button>
              {locatable&&<button type="button" title={t('focusOnMap')} aria-label={t('focusOnMap')}
                onClick={event=>{event.stopPropagation();onPhotoLocate?.(entry)}}
                className="pointer-events-none absolute left-1.5 top-1.5 z-10 grid size-7 place-items-center rounded-md bg-black/55 text-white opacity-0 shadow-sm backdrop-blur-sm transition-opacity hover:bg-black/75 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80">
                <MapPin size={14}/>
              </button>}
            </div>
          })}
        </div>
      </section>
    })}
    <div aria-hidden="true" style={{height:visible.after}}/>
    {!layout.photos.length&&<p className="py-16 text-center text-sm text-default-500">{t('noPhotos')}</p>}
  </div>
}
