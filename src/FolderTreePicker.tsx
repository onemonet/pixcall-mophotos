import {useEffect,useMemo,useRef,useState,useLayoutEffect} from 'react'
import {createPortal} from 'react-dom'
import {Button} from '@heroui/react'
import {Check,ChevronDown,ChevronRight,Folder,FolderOpen,RefreshCw,X} from 'lucide-react'
import {folderLabels,folderTree,type FolderNode,type FolderTreeNode} from './core'
import {t} from './i18n'
import ActionTooltip from './ActionTooltip'

type Props={folders:FolderNode[];selectedId:string;onSelect:(id:string)=>void;onRefresh?:()=>void;isDisabled?:boolean}

export default function FolderTreePicker({folders,selectedId,onSelect,onRefresh,isDisabled=false}:Props){
  // A local anchored panel avoids transient portal positioning at (0,0) in the Pixcall iframe.
  const [open,setOpen]=useState(false)
  const triggerRef=useRef<HTMLButtonElement|null>(null),panelRef=useRef<HTMLDivElement|null>(null)
  const [rect,setRect]=useState({left:0,top:0,width:380,maxHeight:400})
  // The toolbar is horizontally scrollable at narrow widths. Portaling the
  // popup outside its overflow clip is essential for reliable item clicks.
  useLayoutEffect(()=>{
    if(!open)return
    const place=()=>{
      const trigger=triggerRef.current?.getBoundingClientRect()
      if(!trigger)return
      const width=Math.min(380,Math.max(260,window.innerWidth-24))
      const left=Math.max(12,Math.min(trigger.left,window.innerWidth-width-12))
      setRect({left,top:Math.min(trigger.bottom+6,window.innerHeight-200),width,maxHeight:Math.max(180,window.innerHeight-trigger.bottom-24)})
    }
    place()
    window.addEventListener('resize',place)
    window.addEventListener('scroll',place,true)
    return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true)}
  },[open])
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set())
  const tree=useMemo(()=>folderTree(folders),[folders])
  const byId=useMemo(()=>new Map(folders.map(folder=>[folder.id,folder])),[folders])
  const labels=useMemo(()=>new Map(folderLabels(folders).map(item=>[item.id,item.label])),[folders])
  useEffect(()=>{
    setExpanded(previous=>{
      const next=new Set(previous)
      if(!previous.size)for(const node of tree)next.add(node.id)
      let current=byId.get(selectedId)
      const seen=new Set<string>()
      while(current&&!seen.has(current.id)){
        seen.add(current.id)
        if(current.id!==selectedId)next.add(current.id)
        current=byId.get(current.parentId)
      }
      return next
    })
  },[tree,selectedId,byId])
  useEffect(()=>{
    if(!open)return
    function onPointerDown(event:PointerEvent){
      const target=event.target
      if(!(target instanceof Node))return
      if(!panelRef.current?.contains(target)&&!triggerRef.current?.contains(target))setOpen(false)
    }
    function onKeyDown(event:KeyboardEvent){
      if(event.key==='Escape'){setOpen(false);triggerRef.current?.focus()}
    }
    document.addEventListener('pointerdown',onPointerDown,true)
    document.addEventListener('keydown',onKeyDown)
    return ()=>{
      document.removeEventListener('pointerdown',onPointerDown,true)
      document.removeEventListener('keydown',onKeyDown)
    }
  },[open])
  const visible=useMemo(()=>{
    const result:{node:FolderTreeNode;depth:number}[]=[]
    function add(nodes:FolderTreeNode[],depth:number){
      for(const node of nodes){
        result.push({node,depth})
        if(expanded.has(node.id))add(node.children,depth+1)
      }
    }
    add(tree,0)
    return result
  },[tree,expanded])
  const selectedLabel=labels.get(selectedId)
  function toggle(id:string){setExpanded(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next})}
  return <div className="relative w-full min-w-0">
      <Button ref={triggerRef} data-testid="folder-tree-trigger" size="sm" variant="flat" isDisabled={isDisabled||!folders.length}
        aria-expanded={open} aria-controls={open?'mophotos-folder-tree':undefined} onPress={()=>setOpen(previous=>!previous)}
        className="h-8 w-full min-w-0 max-w-none justify-between gap-1 overflow-hidden px-2 font-normal" endContent={<ChevronDown size={14} className="shrink-0"/>}>
        <span className="inline-flex items-center gap-2 min-w-0 flex-1"><Folder size={15} className="shrink-0"/>
          <span className="truncate text-left" title={selectedLabel||t('chooseFolder')}>{selectedLabel|| (folders.length?t('chooseFolder'):t('noFolders'))}</span>
        </span>
      </Button>
    {open&&createPortal(<div id="mophotos-folder-tree" ref={panelRef} role="region" aria-label={t('folder')}
      style={{position:'fixed',left:rect.left,top:rect.top,width:rect.width,maxHeight:rect.maxHeight,zIndex:2000}}
      className="flex flex-col overflow-hidden rounded-lg border border-divider bg-content1 shadow-xl">
      <div className="w-full min-w-0" data-testid="folder-tree-popup">
        <div className="flex h-10 items-center justify-between border-b border-divider px-3">
          <span className="text-sm font-medium">{t('folder')}</span>
          <ActionTooltip label={t('close')}><Button size="sm" isIconOnly variant="light" aria-label={t('close')} onPress={()=>setOpen(false)}><X size={15}/></Button></ActionTooltip>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-1" role="group" aria-label={t('folder')}>
          {visible.map(({node,depth})=>{
            const children=node.children.length>0,isSelected=node.id===selectedId,isExpanded=expanded.has(node.id)
            return <div key={node.id} className={'flex items-center gap-0.5 min-w-0 h-8 pr-1 '+(isSelected?'bg-primary/10':'hover:bg-default-100/60')} style={{paddingLeft:8+depth*16}}
              data-testid="folder-tree-row" data-folder-id={node.id} data-depth={depth}>
              {children?<ActionTooltip label={(isExpanded?t('collapseFolder'):t('expandFolder'))+' '+node.name}><Button size="sm" isIconOnly variant="light" className="h-7 min-w-7 w-7 shrink-0" aria-label={`${isExpanded?t('collapseFolder'):t('expandFolder')} ${node.name}`}
                  aria-expanded={isExpanded} data-testid="folder-expand" onPress={()=>toggle(node.id)}>
                  {isExpanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</Button></ActionTooltip>:<span className="w-7 shrink-0"/>}
              <Button size="sm" variant="light" className="h-8 min-w-0 flex-1 justify-start gap-1.5 px-1 text-sm font-normal" aria-current={isSelected?'true':undefined}
                data-testid="folder-select" onPress={()=>{setOpen(false);onSelect(node.id)}}>
                {children&&isExpanded?<FolderOpen size={15} className="shrink-0"/>:<Folder size={15} className="shrink-0"/>}
                <span className="truncate flex-1 text-left" title={labels.get(node.id)||node.name}>{node.name}</span>
                {isSelected&&<Check size={14} className="text-primary shrink-0"/>}
              </Button>
            </div>
          })}
        </div>
        {!!onRefresh&&!!selectedId&&<div className="border-t border-divider p-1.5">
          <Button size="sm" variant="light" className="w-full justify-start gap-2" startContent={<RefreshCw size={14}/>}
            onPress={()=>{setOpen(false);onRefresh()}}>{t('reloadFolder')}</Button>
        </div>}
      </div>
    </div>,document.body)}
  </div>
}
