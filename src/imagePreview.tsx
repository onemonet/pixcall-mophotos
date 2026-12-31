import {useCallback,useEffect,useRef,useState} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {ChevronLeft,ChevronRight,RotateCcw,RotateCw,X} from 'lucide-react'
import {createZoomImageWheel,type ZoomImageWheelState} from '@zoom-image/core'
import {t} from './i18n'

export type PreviewImage={id:string;name:string;thumbnail:string;original:string}

type ActivePreview={root:Root;host:HTMLDivElement}
let active:ActivePreview|null=null

// Keep decoded image promises across navigation and preview sessions. A source
// that has already decoded can be swapped into the visible <img> without a
// blank paint in between frames.
const decodedSources=new Map<string,Promise<boolean>>()
function ensureDecoded(src:string):Promise<boolean>{
  if(!src)return Promise.resolve(false)
  const cached=decodedSources.get(src)
  if(cached)return cached
  const task=new Promise<boolean>(resolve=>{
    const image=new window.Image()
    let settled=false
    const finish=async(ok:boolean)=>{
      if(settled)return
      settled=true
      if(ok&&typeof image.decode==='function'){
        try{await image.decode()}catch{/* onload already proved the source is usable */}
      }
      resolve(ok)
    }
    image.onload=()=>void finish(true)
    image.onerror=()=>void finish(false)
    image.src=src
    if(image.complete)queueMicrotask(()=>void finish(image.naturalWidth>0))
  })
  decodedSources.set(src,task)
  void task.then(ok=>{if(!ok&&decodedSources.get(src)===task)decodedSources.delete(src)})
  return task
}

function PreviewOverlay({images,initialIndex,onClose}:{images:PreviewImage[];initialIndex:number;onClose:()=>void}){
  const [index,setIndex]=useState(initialIndex)
  const initial=images[initialIndex]
  const [displaySrc,setDisplaySrc]=useState(initial.original||initial.thumbnail)
  const containerRef=useRef<HTMLDivElement|null>(null)
  const imageRef=useRef<HTMLImageElement|null>(null)
  const failedOriginals=useRef(new Set<string>())
  const targetIndex=useRef(initialIndex)
  const navigationToken=useRef(0)
  const mounted=useRef(true)
  const zoomController=useRef<ReturnType<typeof createZoomImageWheel>|null>(null)
  const [zoomImageState,setZoomImageState]=useState<ZoomImageWheelState>({currentRotation:0,currentZoom:1,enable:false,currentPositionX:-1,currentPositionY:-1})
  const current=images[index]

  const prepare=useCallback(async(item:PreviewImage):Promise<string>=>{
    if(item.original&&!failedOriginals.current.has(item.id)){
      if(await ensureDecoded(item.original))return item.original
      failedOriginals.current.add(item.id)
    }
    if(item.thumbnail&&await ensureDecoded(item.thumbnail))return item.thumbnail
    return item.thumbnail||item.original
  },[])

  const navigate=useCallback(async(delta:number)=>{
    if(images.length<2)return
    const nextIndex=(targetIndex.current+delta+images.length)%images.length
    targetIndex.current=nextIndex
    const token=++navigationToken.current
    const source=await prepare(images[nextIndex])
    if(!mounted.current||token!==navigationToken.current||!source)return
    // Keep the old image painted until the destination is fully decoded, then
    // swap the source on the same DOM node. This avoids the black/blank frame
    // seen when a brand-new <img> replaces the current one before loading.
    if(imageRef.current)imageRef.current.style.transform=''
    if(containerRef.current)containerRef.current.style.rotate=''
    setDisplaySrc(source)
    setIndex(nextIndex)
  },[images,prepare])

  useEffect(()=>{
    mounted.current=true
    return()=>{mounted.current=false}
  },[])

  useEffect(()=>{
    const container=containerRef.current
    const image=imageRef.current
    if(!container||!image)return
    zoomController.current?.cleanup()
    const controller=createZoomImageWheel(container,{maxZoom:6,wheelZoomRatio:.12,pinchZoomRatio:.12,zoomTarget:image})
    zoomController.current=controller
    setZoomImageState(controller.getState())
    const unsubscribe=controller.subscribe(({state})=>setZoomImageState(state))
    return()=>{
      unsubscribe()
      controller.cleanup()
      if(zoomController.current===controller)zoomController.current=null
    }
  },[index,displaySrc])

  const rotate=useCallback((delta:number)=>{
    const controller=zoomController.current
    if(!controller)return
    const current=controller.getState().currentRotation
    const next=((current+delta)%360+360)%360
    controller.setState({currentRotation:next})
  },[])

  // Warm only the adjacent originals. This keeps first navigation smooth while
  // bounding memory/network work to two nearby assets instead of the gallery.
  useEffect(()=>{
    if(images.length<2)return
    const previous=(index-1+images.length)%images.length
    const next=(index+1)%images.length
    void prepare(images[previous])
    if(next!==previous)void prepare(images[next])
  },[images,index,prepare])

  useEffect(()=>{
    const previousOverflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();onClose();return}
      if(event.key==='ArrowLeft'){event.preventDefault();void navigate(-1);return}
      if(event.key==='ArrowRight'){event.preventDefault();void navigate(1);return}
      if(event.key.toLowerCase()==='r'){
        event.preventDefault();rotate(event.shiftKey?-90:90)
      }
    }
    document.addEventListener('keydown',onKey)
    return()=>{
      document.removeEventListener('keydown',onKey)
      document.body.style.overflow=previousOverflow
    }
  },[navigate,onClose,rotate])

  const fallback=()=>{
    if(!current.thumbnail||displaySrc===current.thumbnail)return
    failedOriginals.current.add(current.id)
    void ensureDecoded(current.thumbnail).then(ok=>{
      if(ok&&mounted.current)setDisplaySrc(current.thumbnail)
    })
  }

  return <div className="app-no-drag fixed inset-0 z-[2600] bg-black/95 text-white" role="dialog" aria-modal="true" aria-label={current.name}>
    <div className="app-no-drag pointer-events-auto absolute inset-x-0 top-0 z-[3000] flex h-14 items-center gap-3 bg-gradient-to-b from-black/65 to-transparent px-4">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{current.name}</p>
        {images.length>1&&<p className="text-xs text-white/65">{index+1} / {images.length}</p>}
      </div>
      <div className="relative z-[3010] flex items-center gap-1">
        <button type="button" onClick={()=>rotate(-90)} aria-label={t('previewRotateLeft')} title={t('previewRotateLeft')+' · Shift+R'}
          className="app-no-drag pointer-events-auto relative z-[3020] grid size-9 place-items-center rounded-full bg-black/35 text-white hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
          <RotateCcw size={18}/>
        </button>
        <button type="button" onClick={()=>rotate(90)} aria-label={t('previewRotateRight')} title={t('previewRotateRight')+' · R'}
          className="app-no-drag pointer-events-auto relative z-[3020] grid size-9 place-items-center rounded-full bg-black/35 text-white hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
          <RotateCw size={18}/>
        </button>
      </div>
      <span className="text-xs tabular-nums text-white/65">{Math.round(zoomImageState.currentZoom*100)}%</span>
      <button type="button" onClick={onClose} aria-label={t('close')}
        className="app-no-drag pointer-events-auto grid size-9 place-items-center rounded-full bg-black/35 text-white hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
        <X size={20}/>
      </button>
    </div>

    <div ref={containerRef} className="absolute inset-0 cursor-grab active:cursor-grabbing">
      <img ref={imageRef} src={displaySrc} alt={current.name} draggable={false} onLoad={()=>void ensureDecoded(displaySrc)} onError={fallback}
        className="h-full w-full select-none object-contain"/>
    </div>

    {images.length>1&&<>
      <button type="button" onClick={()=>void navigate(-1)} aria-label={t('previewPrevious')}
        className="app-no-drag absolute left-4 top-1/2 z-20 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-white hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
        <ChevronLeft size={24}/>
      </button>
      <button type="button" onClick={()=>void navigate(1)} aria-label={t('previewNext')}
        className="app-no-drag absolute right-4 top-1/2 z-20 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-white hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
        <ChevronRight size={24}/>
      </button>
    </>}
  </div>
}

function destroyActive(){
  if(!active)return
  const current=active
  active=null
  current.root.unmount()
  current.host.remove()
}

/** Full-screen preview powered by the same Zoom Image family Immich uses.
 * Originals are loaded only for the active image plus its two neighbours.
 */
export function openImagePreview(images:PreviewImage[],id:string):boolean{
  const valid=images.filter(item=>!!(item.original||item.thumbnail))
  const index=valid.findIndex(item=>item.id===id)
  if(index<0)return false
  destroyActive()
  const host=document.createElement('div')
  host.className='mophotos-image-preview'
  document.body.appendChild(host)
  const root=createRoot(host)
  active={root,host}
  const close=()=>{
    if(active?.host!==host)return
    destroyActive()
  }
  root.render(<PreviewOverlay images={valid} initialIndex={index} onClose={close}/>)
  return true
}

export function closeImagePreview(){destroyActive()}