import {useEffect,useRef,useState} from 'react'
import {t} from '../../i18n'
import {sectionAt,type PhotoTimelineLayout,timelineMonthLabel} from './photoTimeline.ts'

function clamp(value:number){return Math.max(0,Math.min(1,value))}
export default function TimeScrubber({layout,scrollTop,scrollHeight,viewportHeight,onSeek,onScrollBy}:{
  layout:PhotoTimelineLayout;scrollTop:number;scrollHeight:number;viewportHeight:number;onSeek:(position:number)=>void
  onScrollBy:(delta:number)=>void
}){
  const rail=useRef<HTMLDivElement|null>(null)
  const [railHeight,setRailHeight]=useState(0)
  const [hover,setHover]=useState<{key:string;ratio:number}|null>(null)
  const gesture=useRef<{id:number;startY:number;marker:HTMLButtonElement|null}|null>(null)
  const maxScroll=Math.max(0,scrollHeight-viewportHeight)
  const scrollSpan=maxScroll||layout.totalHeight
  const progress=scrollSpan?clamp(scrollTop/scrollSpan):0
  const activeSection=sectionAt(layout,scrollTop+4)
  const activeMonth=activeSection>=0?layout.sections[activeSection].monthKey:''
  const activeYear=activeSection>=0?layout.sections[activeSection].year:''
  const tooltip=gesture.current&&!gesture.current.marker?{key:activeMonth,ratio:progress}:hover
  const locale=document.documentElement.lang||'zh-CN'
  useEffect(()=>{
    const node=rail.current
    if(!node)return
    const update=()=>setRailHeight(node.clientHeight)
    update()
    const observer=new ResizeObserver(update)
    observer.observe(node)
    return()=>observer.disconnect()
  },[layout.sections.length])
  if(!layout.sections.length)return null
  const height=railHeight||640
  const markerTop=(ratio:number)=>12+clamp(ratio)*Math.max(0,height-24)
  const monthTicks:{key:string;top:number;ratio:number}[]=[]
  let lastDotTop=-Infinity
  for(const month of layout.months){
    const ratio=scrollSpan?month.top/scrollSpan:0
    const top=markerTop(ratio)
    if(top-lastDotTop>=8){monthTicks.push({key:month.key,top,ratio});lastDotTop=top}
  }
  const yearLabels:{key:string;top:number;ratio:number}[]=[]
  let lastYearTop=-Infinity
  for(const year of layout.years){
    const ratio=scrollSpan?year.top/scrollSpan:0
    const top=markerTop(ratio)
    if(top-lastYearTop>=16){yearLabels.push({key:year.key,top,ratio});lastYearTop=top}
  }
  function scrubAt(clientY:number,jump:boolean){
    const rect=rail.current?.getBoundingClientRect()
    if(!rect||rect.height<=24)return
    const ratio=clamp((clientY-rect.top-12)/(rect.height-24))
    const index=sectionAt(layout,ratio*scrollSpan)
    if(index<0)return
    setHover({key:layout.sections[index].monthKey,ratio})
    if(jump)onSeek(ratio*maxScroll)
  }
  return <aside aria-label={t('galleryTimelineTitle')}
    onWheel={event=>{
      if(event.ctrlKey)return
      const unit=event.deltaMode===1?16:event.deltaMode===2?viewportHeight:1
      onScrollBy(event.deltaY*unit)
    }}
    className="flex w-[60px] shrink-0 flex-col overflow-visible border-l border-divider bg-content1/40">
    <div ref={rail} role="slider" tabIndex={0}
      aria-label={t('galleryTimelineTitle')} aria-orientation="vertical"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress*100)}
      aria-valuetext={timelineMonthLabel(activeMonth,locale)}
      onKeyDown={event=>{
        const index=layout.months.findIndex(month=>month.key===activeMonth)
        let next=index
        if(event.key==='ArrowUp'||event.key==='PageUp')next=Math.max(0,index-(event.key==='PageUp'?6:1))
        else if(event.key==='ArrowDown'||event.key==='PageDown')next=Math.min(layout.months.length-1,index+(event.key==='PageDown'?6:1))
        else if(event.key==='Home')next=0
        else if(event.key==='End'){event.preventDefault();onSeek(maxScroll);return}
        else return
        event.preventDefault()
        if(layout.months[next])onSeek(layout.months[next].top)
      }}
      onPointerDown={event=>{
        if(event.button!==0||gesture.current)return
        event.preventDefault()
        const marker=(event.target as Element).closest('button')
        gesture.current={id:event.pointerId,startY:event.clientY,marker}
        event.currentTarget.setPointerCapture(event.pointerId)
        if(!marker)scrubAt(event.clientY,true)
      }}
      onPointerMove={event=>{
        const active=gesture.current
        if(active){
          if(active.id!==event.pointerId)return
          if(active.marker&&Math.abs(event.clientY-active.startY)<3)return
          active.marker=null
        }
        scrubAt(event.clientY,!!active)
      }}
      onPointerUp={event=>{
        const active=gesture.current
        if(active?.id!==event.pointerId)return
        gesture.current=null
        if(active.marker&&Math.abs(event.clientY-active.startY)<3)active.marker.click()
        else scrubAt(event.clientY,true)
      }}
      onLostPointerCapture={event=>{
        if(gesture.current?.id===event.pointerId){gesture.current=null;setHover(null)}
      }}
      onPointerLeave={()=>{if(!gesture.current)setHover(null)}}
      className="relative min-h-0 w-full flex-1 cursor-ns-resize select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-primary">
      {monthTicks.map(month=><button key={month.key} type="button" tabIndex={-1}
        aria-label={timelineMonthLabel(month.key,locale)}
        onPointerEnter={()=>setHover({key:month.key,ratio:month.ratio})}
        onClick={()=>onSeek(layout.months.find(item=>item.key===month.key)?.top??0)}
        className="absolute right-0 z-10 grid size-3 -translate-y-1/2 place-items-center rounded-sm hover:bg-default-100"
        style={{top:month.top+'px'}}>
        <span aria-hidden="true" className="block size-1.5 rounded-full bg-default-300"/>
      </button>)}
      {yearLabels.map(year=><button key={year.key} type="button" tabIndex={-1}
        title={year.key==='unknown'?t('noDate'):year.key}
        onClick={()=>onSeek(layout.years.find(item=>item.key===year.key)?.top??0)}
        className={'absolute right-5 text-sm tabular-nums '+(year.key===activeYear?'text-primary':'text-default-600')}
        style={{top:year.top+'px',transform:year.ratio<0.02?'none':year.ratio>0.98?'translateY(-100%)':'translateY(-50%)'}}>
        {year.key==='unknown'?t('galleryUnknownShort'):year.key}
      </button>)}
      <span aria-hidden="true" className="pointer-events-none absolute right-0 z-10 h-[3px] w-10 -translate-y-1/2 bg-primary"
        style={{top:markerTop(progress)+'px'}}/>
      {tooltip&&<div role="status" aria-live="off"
        className="pointer-events-none absolute right-[58px] z-20 w-max -translate-y-1/2 rounded-lg bg-foreground px-3 py-2 text-xs font-medium text-background shadow-xl"
        style={{top:markerTop(tooltip.ratio)+'px'}}>
        {timelineMonthLabel(tooltip.key,locale)}
      </div>}
    </div>
  </aside>
}
