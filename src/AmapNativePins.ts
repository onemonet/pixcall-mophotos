import {clusterMapPoints} from './mapClusters.ts'
import {wgs84ToGcj02} from './coords.ts'

export type AmapPhotoPoint={id:string;name:string;lat:number;lng:number;thumb:string;date:string}
export type NativePinEntry={items:AmapPhotoPoint[];position:[number,number];thumbnail:unknown;frame:unknown}

export interface NativeAmap {
  LabelsLayer: new (options:Record<string,unknown>)=>{
    add(markers:unknown[]):void
    clear():void
    setMap?(map:unknown):void
  }
  LabelMarker: new (options:Record<string,unknown>)=>{
    on(event:string,handler:()=>void):void
    setIcon?(icon:Record<string,unknown>):void
  }
}

const SINGLE=48
const MULTI=68
const TAIL=12
const H_PADDING=14
const TOP_PADDING=16
const MAX_ICON_COUNT=999

export function nativeFrameSize(count:number){
  const square=count>1?MULTI:SINGLE
  return {square,width:square+2*H_PADDING,height:TOP_PADDING+square+TAIL}
}

function roundedRect(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
  const radius=Math.min(r,w/2,h/2)
  ctx.beginPath()
  ctx.moveTo(x+radius,y)
  ctx.lineTo(x+w-radius,y)
  ctx.quadraticCurveTo(x+w,y,x+w,y+radius)
  ctx.lineTo(x+w,y+h-radius)
  ctx.quadraticCurveTo(x+w,y+h,x+w-radius,y+h)
  ctx.lineTo(x+radius,y+h)
  ctx.quadraticCurveTo(x,y+h,x,y+h-radius)
  ctx.lineTo(x,y+radius)
  ctx.quadraticCurveTo(x,y,x+radius,y)
  ctx.closePath()
}

export function makeFrameImage(count:number,active:boolean){
  const {square,width,height}=nativeFrameSize(count)
  const canvas=document.createElement('canvas')
  // 2x image for HiDPI displays; LabelMarker handles the CSS pixel size.
  canvas.width=width*2
  canvas.height=height*2
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('2D canvas unavailable')
  ctx.scale(2,2)
  const x=H_PADDING,y=TOP_PADDING
  ctx.save()
  ctx.shadowColor='rgba(20,25,32,.27)'
  ctx.shadowBlur=12
  ctx.shadowOffsetY=4
  roundedRect(ctx,x,y,square,square,11)
  ctx.fillStyle='#fff'
  ctx.fill()
  ctx.restore()
  // Cut a rounded transparent window: the live native photo icon sits behind
  // this frame on the *same* GPU annotation layer.
  ctx.save()
  ctx.globalCompositeOperation='destination-out'
  roundedRect(ctx,x+3,y+3,square-6,square-6,8)
  ctx.fill()
  ctx.restore()
  ctx.beginPath()
  ctx.moveTo(x+square/2-11,y+square-1)
  ctx.lineTo(x+square/2+11,y+square-1)
  ctx.lineTo(x+square/2,height)
  ctx.closePath()
  ctx.fillStyle=active?'#5b5df7':'#fff'
  ctx.fill()
  if(active){
    roundedRect(ctx,x+1.5,y+1.5,square-3,square-3,9)
    ctx.strokeStyle='#5b5df7'
    ctx.lineWidth=4
    ctx.stroke()
  }
  if(count>1){
    const label=count>MAX_ICON_COUNT?MAX_ICON_COUNT+'+':String(count)
    ctx.font='800 13px system-ui, sans-serif'
    const badgeWidth=Math.max(27,ctx.measureText(label).width+15)
    const badgeHeight=27
    const bx=x+square-badgeWidth/2+9
    const by=y-10
    ctx.save()
    ctx.shadowColor='rgba(20,25,32,.23)'
    ctx.shadowBlur=8
    ctx.shadowOffsetY=3
    roundedRect(ctx,bx-badgeWidth/2,by,badgeWidth,badgeHeight,badgeHeight/2)
    ctx.fillStyle='#ffd524'
    ctx.fill()
    ctx.restore()
    ctx.fillStyle='#18170e'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillText(label,bx,by+badgeHeight/2+0.5)
  }
  return canvas.toDataURL('image/png')
}

function makePlaceholderImage(){
  const canvas=document.createElement('canvas')
  canvas.width=64
  canvas.height=64
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('2D canvas unavailable')
  ctx.fillStyle='#cbd5e1'
  ctx.fillRect(0,0,64,64)
  ctx.fillStyle='#8292a7'
  ctx.beginPath()
  ctx.arc(32,32,7,0,Math.PI*2)
  ctx.fill()
  return canvas.toDataURL('image/png')
}

/** Uses only AMap.LabelMarker + AMap.LabelsLayer.
 * No HTML Marker DOM and no map event that repaints on mouse movement.
 * Photos and picture-frame overlays both move in AMap's native scene.
 */
export function createAmapNativePins(
  AMap:NativeAmap,
  map:{add(layer:unknown):void;getZoom():number;on(event:string,callback:()=>void):void;off(event:string,callback:()=>void):void},
  onSelect:(id:string)=>void,
  onGroup:(items:AmapPhotoPoint[])=>void,
  frameFactory:((count:number,active:boolean)=>string)=makeFrameImage,
  placeholderFactory:(()=>string)=makePlaceholderImage
){
  if(typeof AMap.LabelMarker!=='function'||typeof AMap.LabelsLayer!=='function'){
    throw new Error('AMap.LabelMarker / LabelsLayer unavailable')
  }
  const layer=new AMap.LabelsLayer({zooms:[3,20],zIndex:1000,collision:false,allowCollision:false})
  map.add(layer)
  const frameCache=new Map<string,string>()
  let emptyImage:string|undefined
  let points:AmapPhotoPoint[]=[]
  let selected=''
  let entries:NativePinEntry[]=[]
  let removed=false
  const frameUrl=(count:number,active:boolean)=>{
    const key=(count>MAX_ICON_COUNT?MAX_ICON_COUNT+1:count)+':'+active
    let value=frameCache.get(key)
    if(!value){
      value=frameFactory(count,active)
      frameCache.set(key,value)
    }
    return value
  }

  function draw(){
    if(removed)return
    layer.clear()
    entries=[]
    if(!points.length)return
    const originals=new Map(points.map(point=>[point.id,point]))
    const coords=points.map(point=>{
      const [lat,lng]=wgs84ToGcj02(point.lat,point.lng)
      return {...point,lat,lng}
    })
    const batch:InstanceType<NativeAmap['LabelMarker']>[]=[]
    // Keep each photo + frame pair together in the native render stack. The
    // old fixed ranks put every frame above every photo, so an older frame
    // could incorrectly cut across a neighbouring photo. South/lower pins are
    // drawn above north/upper pins, and the selected group is always topmost.
    const grouped=[...clusterMapPoints(coords,map.getZoom())].sort((a,b)=>{
      const activeA=a.items.some(item=>item.id===selected)
      const activeB=b.items.some(item=>item.id===selected)
      if(activeA!==activeB)return activeA?1:-1
      return b.lat-a.lat
    })
    for(const [groupIndex,group] of grouped.entries()){
      const items=group.items.map(p=>originals.get(p.id)).filter((p):p is AmapPhotoPoint=>!!p)
      if(!items.length)continue
      const {square,width,height}=nativeFrameSize(items.length)
      const position:[number,number]=[group.lng,group.lat]
      const active=items.some(item=>item.id===selected)
      const stack=100+groupIndex*2
      const click=()=>{
        if(items.length===1)onSelect(items[0].id)
        onGroup(items)
      }
      if(!emptyImage)emptyImage=placeholderFactory()
      const photo=new AMap.LabelMarker({
        name:items[0].name,
        position,rank:stack,zIndex:stack,
        icon:{
          type:'image',image:items[0].thumb||emptyImage,
          size:[square-6,square-6],anchor:'bottom-center',
          offset:[0,-TAIL-3]
        }
      })
      const frame=new AMap.LabelMarker({
        name:items.length>1?String(items.length):items[0].name,
        position,rank:stack+1,zIndex:stack+1,
        icon:{
          type:'image',
          image:frameUrl(items.length,active),
          size:[width,height],
          anchor:'bottom-center'
        }
      })
      photo.on('click',click)
      frame.on('click',click)
      batch.push(photo,frame)
      entries.push({items,position,thumbnail:photo,frame})
    }
    if(batch.length)layer.add(batch)
  }
  const onZoom=()=>draw()
  map.on('zoomend',onZoom)
  return {
    update(next:AmapPhotoPoint[],selectedId:string){
      if(removed)return
      // Selection changes both frame colour and whole-pin stacking, so redraw
      // the native labels only on explicit selection changes (never on pan).
      const pointsChanged=points!==next
      const selectionChanged=selected!==selectedId
      points=next
      selected=selectedId
      if(pointsChanged||selectionChanged)draw()
    },
    getEntries:()=>entries,
    destroy(){
      if(removed)return
      removed=true
      map.off('zoomend',onZoom)
      layer.clear()
      layer.setMap?.(null)
      entries=[]
        frameCache.clear()
    }
  }
}
