import {useEffect,useMemo,useRef,useState} from 'react'
import {Button,DateRangePicker} from '@heroui/react'
import {parseDate} from '@internationalized/date'
import {I18nProvider} from '@react-aria/i18n'
import {Clock3,X} from 'lucide-react'
import type {Entry} from 'pixcall'
import type {Geo} from './core'
import {type TimeRange,type TimeViewport,timelineHistogram,timelineRatioToDay,timelineDayToRatio,utcToDay,clampTimelineViewport,zoomTimelineViewport,dayToUtc} from './timeFilter'
import {t} from './i18n'
import ActionTooltip from './ActionTooltip'

type Props={
  enabled:boolean
  entries:Entry[]
  rows:Record<string,Geo>
  range:TimeRange|null
  visibleCount:number
  onChange:(range:TimeRange|null)=>void
}
const W=720,LEFT=14,RIGHT=706,H=92,CHART_TOP=12,CHART_BOTTOM=67
export default function TimeTimeline({enabled,entries,rows,range,visibleCount,onChange}:Props){
  const fullHistogram=useMemo(()=>timelineHistogram(entries,rows,72),[entries,rows])
  const [requestedView,setRequestedView]=useState<TimeViewport|null>(null)
  const full=fullHistogram?{start:fullHistogram.min,end:fullHistogram.max}:null
  const view=useMemo(()=>full?clampTimelineViewport(full,requestedView??full):null,
    [fullHistogram?.min,fullHistogram?.max,requestedView])
  const histogram=useMemo(()=>timelineHistogram(entries,rows,72,view??undefined),
    [entries,rows,view?.start,view?.end])
  const [open,setOpen]=useState(false)
  const [pickerOpen,setPickerOpen]=useState(false)
  const hostLocale=document.documentElement.lang||'zh-CN'
  const pickerLocale=hostLocale==='zh-HK'?'zh-TW':hostLocale.startsWith('zh')?(hostLocale==='zh-TW'?'zh-TW':'zh-CN'):(hostLocale.startsWith('en')?'en-CA':hostLocale)
  const [draft,setDraft]=useState<TimeRange|null>(null)
  const hideRef=useRef<ReturnType<typeof setTimeout>|null>(null)
  const startRef=useRef('')
  const svgRef=useRef<SVGSVGElement|null>(null)
  const zoneRef=useRef<HTMLDivElement|null>(null)
  useEffect(()=>()=>{if(hideRef.current)clearTimeout(hideRef.current)},[])
  useEffect(()=>{setDraft(null)},[range,enabled])
  // A different folder or facet scope starts at the full date extent.
  useEffect(()=>setRequestedView(null),[entries])
  // Use a native non-passive listener: React's delegated wheel event can be
  // passive, allowing the underlying map to zoom despite preventDefault().
  useEffect(()=>{
    const svg=svgRef.current
    if(!svg||!enabled||!fullHistogram||!view)return
    const onWheel=(event:WheelEvent)=>{
      if(!event.deltaY)return
      event.preventDefault()
      event.stopPropagation()
      const box=svg.getBoundingClientRect()
      if(!box.width)return
      const cursor=(event.clientX-box.left)/box.width
      const focusRatio=(cursor*W-LEFT)/(RIGHT-LEFT)
      const extent={start:fullHistogram.min,end:fullHistogram.max}
      setRequestedView(current=>zoomTimelineViewport(extent,
        clampTimelineViewport(extent,current??extent),focusRatio,event.deltaY<0?0.8:1.25))
    }
    svg.addEventListener('wheel',onWheel,{passive:false})
    return()=>svg.removeEventListener('wheel',onWheel)
  },[enabled,fullHistogram?.min,fullHistogram?.max,view?.start,view?.end])
  if(!enabled||!histogram||!fullHistogram||histogram.dated<2)return null

  const min=utcToDay(fullHistogram.min),max=utcToDay(fullHistogram.max)
  const viewMin=utcToDay(histogram.min),viewMax=utcToDay(histogram.max)
  const active=draft||range
  const begin=active?.start||min,end=active?.end||max
  const clampedBegin=begin<min?min:begin>max?max:begin
  const clampedEnd=end<min?min:end>max?max:end
  const from=Math.min(timelineDayToRatio(clampedBegin,histogram),timelineDayToRatio(clampedEnd,histogram))
  const to=Math.max(timelineDayToRatio(clampedBegin,histogram),timelineDayToRatio(clampedEnd,histogram))
  // A selection outside the zoomed viewport must not paint a false full-width
  // highlight; the inputs still show the selected global dates.
  const selectionInView=dayToUtc(clampedEnd)>=histogram.min&&dayToUtc(clampedBegin)<=histogram.max
  const barWidth=(RIGHT-LEFT)/histogram.bins.length
  function pointerDay(event:React.PointerEvent<SVGSVGElement>){
    const rect=svgRef.current?.getBoundingClientRect()
    if(!rect)return min
    const ratio=(event.clientX-rect.left)/Math.max(1,rect.width)
    return timelineRatioToDay((ratio*W-LEFT)/(RIGHT-LEFT),histogram!)
  }
  function pointerDown(event:React.PointerEvent<SVGSVGElement>){
    if(event.button!==0)return
    event.preventDefault()
    startRef.current=pointerDay(event)
    setDraft({start:startRef.current,end:startRef.current})
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function pointerMove(event:React.PointerEvent<SVGSVGElement>){
    if(!event.currentTarget.hasPointerCapture(event.pointerId)||!startRef.current)return
    const now=pointerDay(event)
    setDraft(startRef.current<=now?{start:startRef.current,end:now}:{start:now,end:startRef.current})
  }
  function pointerUp(event:React.PointerEvent<SVGSVGElement>){
    if(!startRef.current)return
    const now=pointerDay(event),start=startRef.current
    startRef.current=''
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)
    const next=start<=now?{start,end:now}:{start:now,end:start}
    setDraft(null)
    onChange(next.start<=min&&next.end>=max?null:next)
  }
  function show(){
    if(hideRef.current){clearTimeout(hideRef.current);hideRef.current=null}
    setOpen(true)
  }
  function hide(){
    if(pickerOpen)return
    if(hideRef.current)clearTimeout(hideRef.current)
    hideRef.current=setTimeout(()=>setOpen(false),140)
  }
  return <div ref={zoneRef} className={'mophotos-timeline-zone '+(open?'is-open':'')} onMouseEnter={show} onMouseLeave={hide}
    data-testid="timeline-hover-zone">
    <div className="mophotos-timeline-handle" title={t('timelineHover')} aria-hidden="true"/>
    <div className="mophotos-timeline-shell">
      <section className="rounded-xl border border-divider bg-content1/95 px-3 pb-2 pt-2 shadow-xl backdrop-blur-md"
        role="group" aria-label={t('timelineTitle')}>
        <div className="flex items-center justify-between gap-3 text-xs text-default-600">
          <span className="flex items-center gap-1.5 font-medium"><Clock3 size={14}/>{t('timelineTitle')}</span>
          <span className="truncate text-default-500" title={t('timelineWheelHint')}>{visibleCount}/{entries.length} {t('photos')} · {t('timelineWheelHint')}</span>
          <ActionTooltip label={t('timelineClear')}><Button size="sm" variant="light" isIconOnly className="size-6 min-w-6" isDisabled={!range}
            onPress={()=>onChange(null)} aria-label={t('timelineClear')}><X size={14}/></Button></ActionTooltip>
        </div>
        <svg ref={svgRef} viewBox={'0 0 '+W+' '+H} preserveAspectRatio="none"
          className="mt-1 block h-[92px] w-full cursor-crosshair touch-none select-none"
          role="slider" aria-label={t('timelineBrush')}
          aria-valuemin={histogram.min} aria-valuemax={histogram.max}
          aria-valuenow={range?histogram.min+(histogram.max-histogram.min)*from:histogram.max}
          aria-valuetext={clampedBegin+' — '+clampedEnd}
          onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
          onPointerCancel={()=>{startRef.current='';setDraft(null)}}>
          {histogram.bins.map((count,index)=>{
            const height=histogram.maxCount?Math.max(count?2:0,count/histogram.maxCount*(CHART_BOTTOM-CHART_TOP)):0
            return <rect key={index} x={LEFT+index*barWidth+.5} y={CHART_BOTTOM-height}
              width={Math.max(1,barWidth-1.6)} height={height}
              rx="1" className="fill-primary/60" pointerEvents="none"/>
          })}
          {(range||draft)&&selectionInView?<rect x={LEFT+from*(RIGHT-LEFT)} y={CHART_TOP-2}
            width={Math.max(2,(to-from)*(RIGHT-LEFT))} height={CHART_BOTTOM-CHART_TOP+4}
            fill="currentColor" className="text-primary/15" stroke="currentColor" strokeWidth="1" pointerEvents="none"/>:null}
          <line x1={LEFT} x2={RIGHT} y1={CHART_BOTTOM+1} y2={CHART_BOTTOM+1} stroke="currentColor" className="text-default-300" strokeWidth="1"/>
          <text x={LEFT} y={H-3} className="fill-default-500 text-[11px]">{viewMin.slice(0,10)}</text>
          <text x={W/2} y={H-3} textAnchor="middle" className="fill-default-500 text-[11px]">{timelineRatioToDay(.5,histogram).slice(0,10)}</text>
          <text x={RIGHT} y={H-3} textAnchor="end" className="fill-default-500 text-[11px]">{viewMax.slice(0,10)}</text>
        </svg>
        <div className="flex items-center justify-center pt-1">
          <I18nProvider locale={pickerLocale}>
          <DateRangePicker
            size="sm" variant="bordered" className="w-[min(100%,310px)]"
            aria-label={t('timelineTitle')}
            value={{start:parseDate(clampedBegin),end:parseDate(clampedEnd)}}
            minValue={parseDate(min)} maxValue={parseDate(max)}
            visibleMonths={1} showMonthAndYearPickers
            popoverProps={{placement:'top',className:'z-[1600]'}}
            isOpen={pickerOpen}
            onOpenChange={value=>{
              setPickerOpen(value)
              if(value)show()
              else if(!zoneRef.current?.matches(':hover'))setOpen(false)
            }}
            onChange={value=>{
              if(!value)return
              const start=value.start.toString(),end=value.end.toString()
              onChange(start<=min&&end>=max?null:{start,end})
            }}
          />
          </I18nProvider>
        </div>
      </section>
    </div>
  </div>
}
