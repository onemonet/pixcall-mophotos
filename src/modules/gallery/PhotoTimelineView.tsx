import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type {ReactNode} from 'react'
import {flushSync} from 'react-dom'
import type {Entry,PluginContext} from 'pixcall'
import type {Geo} from '../../core.ts'
import {buildPhotoTimeline,sectionAt,type PhotoTimelineLayout} from './photoTimeline.ts'
import VirtualPhotoTimeline from './VirtualPhotoTimeline'
import {MIN_GALLERY_WIDTH} from './justifiedRows'
import TimeScrubber from './TimeScrubber'
import {t} from '../../i18n'

export default function PhotoTimelineView({entries,rows,context,onPhotoClick,onPhotoDoubleClick,onPhotoLocate,locatableIds,selectedId,resetKey,children,
  contentClassName='',paddingX=40,mapRows=false,adaptiveRows=false}: {
  entries:Entry[];rows:Record<string,Geo>;context:PluginContext
  onPhotoClick?:(entry:Entry)=>void;onPhotoDoubleClick?:(entry:Entry)=>void;onPhotoLocate?:(entry:Entry)=>void;locatableIds?:ReadonlySet<string>;selectedId?:string
  resetKey?:string;contentClassName?:string;paddingX?:number;children?:ReactNode;mapRows?:boolean;adaptiveRows?:boolean
}){
  const [viewport,setViewport]=useState({width:680,height:650})
  const [scrollTop,setScrollTop]=useState(0)
  const [scrollHeight,setScrollHeight]=useState(0)
  const scrollRef=useRef<HTMLDivElement|null>(null)
  const contentRef=useRef<HTMLDivElement|null>(null)
  const renderFrame=useRef<number|null>(null)
  const lastLayout=useRef<{layout:PhotoTimelineLayout;width:number}|null>(null)
  useEffect(()=>{
    const element=scrollRef.current
    if(!element)return
    const update=()=>{
      const width=Math.max(MIN_GALLERY_WIDTH,element.clientWidth-paddingX)
      const height=element.clientHeight
      setViewport(current=>current.width===width&&current.height===height?current:{width,height})
      setScrollHeight(element.scrollHeight)
    }
    update()
    const observer=new ResizeObserver(update)
    observer.observe(element)
    if(contentRef.current)observer.observe(contentRef.current)
    return()=>observer.disconnect()
  },[paddingX])
  useEffect(()=>()=>{
    if(renderFrame.current!=null)cancelAnimationFrame(renderFrame.current)
  },[])
  useEffect(()=>{
    if(resetKey===undefined)return
    if(scrollRef.current)scrollRef.current.scrollTop=0
    setScrollTop(0)
  },[resetKey])
  const layout=useMemo(()=>buildPhotoTimeline(entries,viewport.width,rows,mapRows,adaptiveRows),[entries,rows,viewport.width,mapRows,adaptiveRows])
  useLayoutEffect(()=>{
    const previous=lastLayout.current,node=scrollRef.current
    if(node&&previous&&previous.width!==viewport.width&&previous.layout.sections.length&&layout.sections.length){
      const oldIndex=sectionAt(previous.layout,node.scrollTop)
      if(oldIndex>=0){
        const date=previous.layout.sections[oldIndex]
        const replacement=layout.sections.find(section=>section.entries[0].id===date.entries[0].id)
        if(replacement){
          const fraction=Math.max(0,Math.min(1,(node.scrollTop-date.top)/date.height))
          node.scrollTop=replacement.top+fraction*replacement.height
          setScrollTop(node.scrollTop)
        }
      }
    }
    lastLayout.current={layout,width:viewport.width}
  },[layout,viewport.width])
  function seek(top:number){
    const node=scrollRef.current
    if(!node)return
    const position=Math.max(0,Math.min(top,Math.max(0,node.scrollHeight-node.clientHeight)))
    // Mount the destination rows before exposing that part of the scroll surface.
    flushSync(()=>setScrollTop(position))
    node.scrollTop=position
  }
  function onScroll(){
    if(renderFrame.current!=null)return
    renderFrame.current=requestAnimationFrame(()=>{
      renderFrame.current=null
      const node=scrollRef.current
      setScrollTop(node?.scrollTop??0)
    })
  }
  return <div className="flex min-h-0 min-w-0 flex-1">
    <div ref={scrollRef} onScroll={onScroll} tabIndex={0}
      className={'min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden '+contentClassName}
      aria-label={t('galleryTimelineContent')}>
      <div ref={contentRef} className="flow-root">
        <VirtualPhotoTimeline layout={layout} scrollTop={scrollTop} viewportHeight={viewport.height} context={context}
          onPhotoClick={onPhotoClick} onPhotoDoubleClick={onPhotoDoubleClick} onPhotoLocate={onPhotoLocate} locatableIds={locatableIds} selectedId={selectedId}/>
        {children}
      </div>
    </div>
    <TimeScrubber layout={layout} viewportHeight={viewport.height} scrollHeight={scrollHeight} scrollTop={scrollTop} onSeek={seek}
      onScrollBy={delta=>scrollRef.current?.scrollBy(0,delta)}/>
  </div>
}
