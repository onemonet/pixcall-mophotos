import L from 'leaflet'
import {wgs84ToGcj02} from './coords'
import {clusterMapPoints} from './mapClusters'

export type CanvasPoint={id:string;name:string;lat:number;lng:number;thumb:string;date:string}
export type PinGroup={point:L.Point;items:CanvasPoint[]}
const TAIL=12
const GROUP_SIZE=68
const SINGLE_SIZE=48
const BUFFER_FACTOR=0.5
const MAX_BUFFER_X=600
const MAX_BUFFER_Y=440
const MAX_CANVAS_PIXELS=14_000_000
const MAX_IMAGE_CACHE=400

const pinSize=(count:number)=>count>1?GROUP_SIZE:SINGLE_SIZE

/** Canvas and raster tiles are siblings in Leaflet's tile pane. The map moves
 * the pane as a single composited surface, without individual CSS-transform
 * layers, thumbnail DOM updates, or move-frame React work. */
export function createCanvasPins(
  map:L.Map,
  onSelect:(id:string)=>void,
  onGroup:(items:CanvasPoint[])=>void,
  convertToGcj02=true
){
  const pane=map.getPane('tilePane')
  if(!pane)throw new Error('Leaflet tile pane is not available')
  const canvas=document.createElement('canvas')
  canvas.className='mophotos-pins-canvas'
  canvas.style.position='absolute'
  canvas.style.pointerEvents='none'
  canvas.style.zIndex='200'
  canvas.style.display='block'
  pane.appendChild(canvas)
  const ctx=canvas.getContext('2d')
  const images=new Map<string,{image:HTMLImageElement;loaded:boolean;failed:boolean}>()
  let disposed=false
  let points:CanvasPoint[]=[]
  let selected=''
  let groups:PinGroup[]=[]
  let geoGroups:Array<{lat:number;lng:number;items:CanvasPoint[]}>=[]
  let dataRevision=0
  let clusteredRevision=-1
  let clusteredZoom=NaN
  let frame=0
  let origin=L.point(0,0)

  const imageFor=(url:string)=>{
    if(!url)return null
    let record=images.get(url)
    if(!record){
      if(images.size>=MAX_IMAGE_CACHE){
        // Eviction only releases the cache's reference, never mutates sources.
        const oldest=images.keys().next().value
        if(oldest)images.delete(oldest)
      }
      const image=new Image()
      record={image,loaded:false,failed:false}
      images.set(url,record)
      const target=record
      image.onload=()=>{target.loaded=true;if(!disposed)scheduleDraw()}
      image.onerror=()=>{target.failed=true;if(!disposed)scheduleDraw()}
      image.decoding='async'
      image.src=url
    }
    return record.loaded&&!record.failed?record.image:null
  }

  function roundedPath(x:number,y:number,w:number,h:number,r:number){
    if(!ctx)return
    ctx.beginPath()
    ctx.moveTo(x+r,y)
    ctx.lineTo(x+w-r,y)
    ctx.quadraticCurveTo(x+w,y,x+w,y+r)
    ctx.lineTo(x+w,y+h-r)
    ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h)
    ctx.lineTo(x+r,y+h)
    ctx.quadraticCurveTo(x,y+h,x,y+h-r)
    ctx.lineTo(x,y+r)
    ctx.quadraticCurveTo(x,y,x+r,y)
    ctx.closePath()
  }

  function drawPin(group:PinGroup){
    if(!ctx)return
    const count=group.items.length
    const size=pinSize(count)
    const x=group.point.x-origin.x-size/2
    const y=group.point.y-origin.y-size-TAIL
    // Skip offscreen photos without changing their geographic positions.
    if(x+size+30<0||y+size+40<0||x-30>canvas.clientWidth||y-30>canvas.clientHeight)return
    const dark=document.documentElement.classList.contains('dark')
    const active=group.items.some(item=>item.id===selected)
    ctx.save()
    ctx.shadowColor='rgba(25,28,32,.25)'
    ctx.shadowBlur=12
    ctx.shadowOffsetY=5
    roundedPath(x,y,size,size,10)
    ctx.fillStyle=dark?'#3f3f46':'#d8dfdf'
    ctx.fill()
    ctx.shadowColor='transparent'
    ctx.shadowBlur=0
    ctx.shadowOffsetY=0
    ctx.save()
    roundedPath(x+2,y+2,size-4,size-4,8)
    ctx.clip()
    const image=imageFor(group.items[0].thumb)
    if(image&&image.naturalWidth&&image.naturalHeight){
      const ratio=Math.max((size-4)/image.naturalWidth,(size-4)/image.naturalHeight)
      const w=image.naturalWidth*ratio,h=image.naturalHeight*ratio
      ctx.drawImage(image,x+2+((size-4)-w)/2,y+2+((size-4)-h)/2,w,h)
    }else{
      ctx.fillStyle=dark?'#555966':'#becbd4'
      ctx.fillRect(x+2,y+2,size-4,size-4)
    }
    ctx.restore()
    roundedPath(x+1.5,y+1.5,size-3,size-3,9)
    ctx.strokeStyle=active?'#5b5df7':'#fff'
    ctx.lineWidth=active?4:3
    ctx.stroke()
    // One white downward pointer with geographic position at its tip.
    ctx.beginPath()
    ctx.moveTo(x+size/2-11,y+size-1)
    ctx.lineTo(x+size/2+11,y+size-1)
    ctx.lineTo(x+size/2,y+size+TAIL)
    ctx.closePath()
    ctx.fillStyle=active?'#5b5df7':'#fff'
    ctx.fill()
    if(count>1){
      const label=count>999?'999+':String(count)
      ctx.font='800 13px "Segoe UI",system-ui,sans-serif'
      const width=Math.max(27,Math.ceil(ctx.measureText(label).width)+14)
      const bx=x+size-width/2+8,by=y-10
      ctx.shadowColor='rgba(25,28,32,.2)'
      ctx.shadowBlur=8
      ctx.shadowOffsetY=3
      ctx.beginPath()
      ctx.ellipse(bx,by+13,width/2,13,0,0,Math.PI*2)
      ctx.fillStyle='#ffd524'
      ctx.fill()
      ctx.shadowColor='transparent'
      ctx.shadowBlur=0
      ctx.shadowOffsetY=0
      ctx.fillStyle='#18170e'
      ctx.textBaseline='middle'
      ctx.textAlign='center'
      ctx.fillText(label,bx,by+13)
    }
    ctx.restore()
  }

  function scheduleDraw(){
    if(disposed||frame)return
    frame=requestAnimationFrame(()=>{
      frame=0
      if(disposed||!ctx)return
      const cw=canvas.clientWidth,ch=canvas.clientHeight
      // Avoid huge GPU textures on 4K / HiDPI displays.
      const ratio=Math.max(1,Math.min(2,window.devicePixelRatio||1,
        Math.sqrt(MAX_CANVAS_PIXELS/Math.max(1,cw*ch))))
      const width=Math.max(1,Math.round(cw*ratio)),height=Math.max(1,Math.round(ch*ratio))
      if(canvas.width!==width||canvas.height!==height){
        canvas.width=width
        canvas.height=height
      }
      ctx.setTransform(ratio,0,0,ratio,0,0)
      ctx.clearRect(0,0,cw,ch)
      for(const group of groups)drawPin(group)
    })
  }

  function render(){
    if(disposed)return
    const size=map.getSize()
    const bufferX=Math.min(MAX_BUFFER_X,Math.round(size.x*BUFFER_FACTOR))
    const bufferY=Math.min(MAX_BUFFER_Y,Math.round(size.y*BUFFER_FACTOR))
    origin=map.containerPointToLayerPoint([-bufferX,-bufferY])
    canvas.style.left=origin.x+'px'
    canvas.style.top=origin.y+'px'
    canvas.style.width=(size.x+2*bufferX)+'px'
    canvas.style.height=(size.y+2*bufferY)+'px'
    // Pan only reprojects cluster centres; conversion and clustering are cached
    // across drag-end events. Large libraries no longer cause an O(n^2) lookup.
    const zoom=map.getZoom()
    if(clusteredRevision!==dataRevision||clusteredZoom!==zoom){
      const originals=new Map(points.map(point=>[point.id,point]))
      geoGroups=clusterMapPoints(points.map(point=>{
        if(!convertToGcj02)return point
        const [lat,lng]=wgs84ToGcj02(point.lat,point.lng)
        return {...point,lat,lng}
      }),zoom).map(group=>({
        lat:group.lat,
        lng:group.lng,
        items:group.items.map(item=>originals.get(item.id)).filter((item):item is CanvasPoint=>!!item)
      }))
      clusteredRevision=dataRevision
      clusteredZoom=zoom
    }
    groups=geoGroups.map(group=>({
      point:map.latLngToLayerPoint([group.lat,group.lng]),items:group.items
    })).sort((a,b)=>{
      const activeA=a.items.some(item=>item.id===selected)
      const activeB=b.items.some(item=>item.id===selected)
      if(activeA!==activeB)return activeA?1:-1
      return a.point.y-b.point.y
    })
    scheduleDraw()
  }

  function onMoveEnd(){
    // Reuse the prepainted canvas while the viewport stays inside its buffer.
    // Rapid back-and-forth short pans now avoid canvas repaint altogether.
    const view=map.getContainer().getBoundingClientRect()
    const painted=canvas.getBoundingClientRect()
    const safeX=Math.min(120,view.width*.15)
    const safeY=Math.min(90,view.height*.15)
    if(painted.left>view.left-safeX||painted.top>view.top-safeY
      ||painted.right<view.right+safeX||painted.bottom<view.bottom+safeY){
      render()
    }
  }

  function onClick(event:L.LeafletMouseEvent){
    // Markers are drawn into one texture, so clicks use the same geographic
    // layer-space coordinate system, without an overlay capturing drag input.
    const p=event.layerPoint
    for(let i=groups.length-1;i>=0;i--){
      const group=groups[i]
      const size=pinSize(group.items.length)
      const x=group.point.x-size/2
      const y=group.point.y-size-TAIL
      if(p.x>=x-4&&p.x<=x+size+4&&p.y>=y-12&&p.y<=group.point.y+4){
        if(group.items.length===1)onSelect(group.items[0].id)
        onGroup(group.items)
        return
      }
    }
  }
  map.on('click',onClick)
  map.on('zoomend',render)
  map.on('moveend',onMoveEnd)
  map.on('resize',render)
  return {
    update(next:CanvasPoint[],nextSelected:string){
      if(points!==next)dataRevision++
      points=next
      selected=nextSelected
      render()
    },
    destroy(){
      disposed=true
      if(frame)cancelAnimationFrame(frame)
      map.off('click',onClick)
      map.off('zoomend',render)
      map.off('moveend',onMoveEnd)
      map.off('resize',render)
      canvas.remove()
      images.clear()
      groups=[]
    },
    getCanvas:()=>canvas
  }
}
