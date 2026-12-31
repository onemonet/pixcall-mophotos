import {useEffect,useRef,useState} from 'react'
import L from 'leaflet'
import {t} from './i18n'
import {wgs84ToGcj02} from './coords'
import {createCanvasPins} from './CanvasPins'
import {createAmapNativePins} from './AmapNativePins'
import {mapMode} from './mapMode'

export type Point={id:string;name:string;lat:number;lng:number;thumb:string;date:string}
export type MapCredential={key:string;security:string}
export type MapFocusRequest={id:string;nonce:number}
export type MapPlaceFocus={lat:number;lng:number;nonce:number}

type MapViewProps={
  points:Point[];selected:string;focusRequest:MapFocusRequest;placeFocus:MapPlaceFocus
  onSelect:(id:string)=>void;onCluster:(items:Point[])=>void
}
export type MapSource='amap'|'osm'
type MapProps=MapViewProps&{credential:MapCredential;source:MapSource}
const PHOTO_FOCUS_ZOOM=15
const PLACE_FOCUS_ZOOM=14
const AMAP_SRC='https://webapi.amap.com/maps'
// Leaflet wants [lat,lng], AMap wants [lng,lat]: keep them separate to avoid the swap.
const INITIAL_LAT=35.8
const INITIAL_LNG=104.2
const INITIAL_ZOOM=4
const AMAP_READY_TIMEOUT=9000

// One shared loader per credential: AMap refuses to initialise twice per page.
let amapLoader:{signature:string;promise:Promise<unknown>}|null=null
export function loadAmap({key,security}:MapCredential):Promise<unknown>{
  const scope=window as unknown as Record<string,unknown>
  if(scope.AMap)return Promise.resolve(scope.AMap)
  const signature=`${key}|${security}`
  if(amapLoader&&amapLoader.signature===signature)return amapLoader.promise
  const promise=new Promise((resolve,reject)=>{
    // JS API 2.0 validates the security code at request time; it must be set first.
    scope._AMapSecurityConfig=security?{securityJsCode:security}:undefined
    const callbackName=`__mophotosAmap${Date.now()}`
    const timer=setTimeout(()=>{cleanup();reject(new Error(t('mapFailed')))},12000)
    function cleanup(){clearTimeout(timer);delete scope[callbackName]}
    scope[callbackName]=()=>{cleanup();resolve(scope.AMap)}
    const script=document.createElement('script')
    script.async=true
    script.src=`${AMAP_SRC}?v=2.0&key=${encodeURIComponent(key)}&callback=${callbackName}`
    script.onerror=()=>{cleanup();reject(new Error(t('mapFailed')))}
    document.head.appendChild(script)
  })
  amapLoader={signature,promise}
  promise.catch(()=>{if(amapLoader?.signature===signature)amapLoader=null})
  return promise
}

// leaflet.css ships `.leaflet-container{position:relative}` unlayered, which beats
// Tailwind's `absolute` utility and collapses the container to zero height.
// Positioning therefore goes through inline style, and creation waits for layout.
function whenSized(element:HTMLElement,run:()=>void){
  if(element.clientWidth>0&&element.clientHeight>0){run();return()=>{}}
  const observer=new ResizeObserver(()=>{
    if(element.clientWidth>0&&element.clientHeight>0){observer.disconnect();run()}
  })
  observer.observe(element)
  return()=>observer.disconnect()
}

/** High-performance native AMap labels are painted in the map WebGL scene.
 * Unlike AMap.Marker(content: HTMLElement), they cannot rubber-band behind
 * the vector basemap during rapid mouse movements.
 */
function AmapView({points,selected,focusRequest,placeFocus,onSelect,onCluster,credential,onFail}:Omit<MapProps,'source'>&{
  onFail:(reason:string)=>void
}){
  const element=useRef<HTMLDivElement>(null)
  const map=useRef<any>(null)
  const nativePins=useRef<ReturnType<typeof createAmapNativePins>|null>(null)
  const select=useRef(onSelect);select.current=onSelect
  const openGroup=useRef(onCluster);openGroup.current=onCluster
  const pointsRef=useRef(points);pointsRef.current=points
  const [ready,setReady]=useState(false)
  useEffect(()=>{
    let disposed=false
    let resize:ResizeObserver|null=null
    let watchdog:ReturnType<typeof setTimeout>|undefined
    let completed=false
    setReady(false)
    void(async()=>{
      try{
        const AMap=await loadAmap(credential) as any
        if(disposed||!element.current)return
        const host=element.current
        await new Promise<void>(resolve=>{whenSized(host,resolve)})
        if(disposed||!host.isConnected)return
        if(typeof AMap.LabelMarker!=='function'||typeof AMap.LabelsLayer!=='function'){
          throw new Error(t('vectorLabelsUnsupported'))
        }
        const instance=new AMap.Map(host,{
          zoom:INITIAL_ZOOM,
          center:[INITIAL_LNG,INITIAL_LAT],
          viewMode:'2D',
          resizeEnable:true,
          zooms:[3,18]
        })
        map.current=instance
        nativePins.current=createAmapNativePins(
          AMap,instance,id=>select.current(id),items=>openGroup.current(items)
        )
        const settle=()=>{
          if(completed||disposed)return
          completed=true
          clearTimeout(watchdog)
          setReady(true)
        }
        instance.on?.('complete',settle)
        // AMap can load its JS successfully but still fail during map initialization.
        instance.on?.('error',(error:unknown)=>{
          if(disposed)return
          completed=true
          clearTimeout(watchdog)
          // The map can report a fatal renderer error AFTER its initial
          // 'complete' event. In that case, switch to raster automatically.
          onFail(error instanceof Error?error.message:t('mapFailed'))
        })
        watchdog=setTimeout(()=>{
          if(completed||disposed)return
          completed=true
          onFail(t('mapBlank'))
        },AMAP_READY_TIMEOUT)
        resize=new ResizeObserver(()=>instance.resize())
        resize.observe(host)
      }catch(error){
        if(!disposed)onFail(error instanceof Error?error.message:t('mapFailed'))
      }
    })()
    return()=>{
      disposed=true
      clearTimeout(watchdog)
      resize?.disconnect()
      nativePins.current?.destroy()
      nativePins.current=null
      map.current?.destroy?.()
      map.current=null
    }
  },[credential.key,credential.security])
  useEffect(()=>{
    if(ready)nativePins.current?.update(points,selected)
  },[points,selected,ready])
  useEffect(()=>{
    const instance=map.current
    if(!ready||!instance||!focusRequest.id)return
    const target=pointsRef.current.find(point=>point.id===focusRequest.id)
    if(!target)return
    const [lat,lng]=wgs84ToGcj02(target.lat,target.lng)
    instance.setZoomAndCenter(Math.max(PHOTO_FOCUS_ZOOM,instance.getZoom()),[lng,lat])
  },[focusRequest.nonce,ready])
  useEffect(()=>{
    const instance=map.current
    if(!ready||!instance||!placeFocus.nonce)return
    instance.setZoomAndCenter(PLACE_FOCUS_ZOOM,[placeFocus.lng,placeFocus.lat])
  },[placeFocus.nonce,ready])
  return <div ref={element} className="map-surface" style={{position:'absolute',inset:0}} role="region" aria-label={t('title')}/>
}

/** Leaflet uses a single buffered Canvas texture inside the raster tile pane.
 * It is never repainted while dragging: Leaflet moves it with the tile layer. */
function TileView({points,selected,focusRequest,placeFocus,onSelect,onCluster,onStatus,source}:MapViewProps&{
  onStatus:(note:string)=>void;source:MapSource
}){
  const element=useRef<HTMLDivElement>(null)
  const map=useRef<L.Map|null>(null)
  const overlay=useRef<ReturnType<typeof createCanvasPins>|null>(null)
  const [ready,setReady]=useState(false)
  const pointsRef=useRef(points);pointsRef.current=points
  const select=useRef(onSelect);select.current=onSelect
  const cluster=useRef(onCluster);cluster.current=onCluster
  useEffect(()=>{
    const host=element.current!
    let instance:L.Map|null=null
    let resize:ResizeObserver|null=null
    const stopWaiting=whenSized(host,()=>{
      const created=L.map(host,{
        zoomControl:false,fadeAnimation:false,markerZoomAnimation:false,zoomAnimation:false
      }).setView([INITIAL_LAT,INITIAL_LNG],INITIAL_ZOOM)
      instance=created
      map.current=created
      L.control.zoom({position:'bottomleft'}).addTo(created)
      const tiles=source==='osm'
        ?L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
          maxZoom:19,attribution:'&copy; OpenStreetMap contributors',updateWhenIdle:true
        }).addTo(created)
        :L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}',{
          subdomains:['1','2','3','4'],maxZoom:18,attribution:'&copy; 高德地图',updateWhenIdle:true
        }).addTo(created)
      let loaded=0,failed=0
      tiles.on('tileload',()=>{loaded++;if(loaded===1)onStatus('')})
      tiles.on('tileerror',()=>{failed++;if(!loaded)onStatus(t('mapTilesEmpty')+' · '+failed)})
      overlay.current=createCanvasPins(created,id=>select.current(id),items=>cluster.current(items),source==='amap')
      setReady(true)
      created.invalidateSize({animate:false,pan:false})
      resize=new ResizeObserver(()=>created.invalidateSize({animate:false,pan:false}))
      resize.observe(host)
    })
    return()=>{
      stopWaiting()
      resize?.disconnect()
      overlay.current?.destroy()
      overlay.current=null
      instance?.remove()
      map.current=null
    }
  },[])

  useEffect(()=>{
    if(ready)overlay.current?.update(points,selected)
  },[points,selected,ready])


  useEffect(()=>{
    if(!ready||!focusRequest.id)return
    const instance=map.current
    const point=pointsRef.current.find(item=>item.id===focusRequest.id)
    if(!instance||!point)return
    const [lat,lng]=source==='amap'?wgs84ToGcj02(point.lat,point.lng):[point.lat,point.lng]
    instance.setView([lat,lng],Math.max(PHOTO_FOCUS_ZOOM,instance.getZoom()),{animate:false})
  },[focusRequest.nonce,ready])
  useEffect(()=>{
    const instance=map.current
    if(!ready||!instance||!placeFocus.nonce)return
    instance.setView([placeFocus.lat,placeFocus.lng],PLACE_FOCUS_ZOOM,{animate:false})
  },[placeFocus.nonce,ready])

  return <div ref={element} className="map-surface" style={{position:'absolute',inset:0}} role="region" aria-label={t('title')}/>
}

export default function PhotoMap({credential,source,...view}:MapProps) {
  const [amapFailed,setAmapFailed]=useState(false)
  const [failReason,setFailReason]=useState('')
  const [tileStatus,setTileStatus]=useState('')
  useEffect(()=>{setAmapFailed(false);setFailReason('');setTileStatus('')},[credential.key,credential.security,source])
  const warning=tileStatus||failReason
  const useAmap=source==='amap'&&mapMode(credential.key,amapFailed)==='vector'
  return <>
    {useAmap
      ?<AmapView {...view} credential={credential} onFail={reason=>{setFailReason(reason);setAmapFailed(true)}}/>
       :<TileView key={source} {...view} source={source} onStatus={setTileStatus}/>}
    {!!warning&&<p role="status" className="absolute bottom-2 left-2 z-[600] max-w-[70%] truncate rounded bg-warning-50 px-2 py-1 text-[11px] text-warning-700 shadow-sm pointer-events-none">{warning}</p>}
  </>
}
