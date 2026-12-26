import {useEffect,useRef,useState} from 'react'
import {UsersRound} from 'lucide-react'
import type {FaceCover} from './covers.ts'
import {avatarCrop} from './covers.ts'
import {avatarCacheGeneration,cachedAvatarKey,loadCachedAvatar,saveCachedAvatar} from './avatarCache.ts'

const SIZE=112
// Three decoded thumbnails at once, not 100 large photo fetches.
let active=0
const tasks:(()=>void)[]=[]
function schedule<T>(work:()=>Promise<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const next=()=>{
      active++
      void work().then(resolve,reject).finally(()=>{
        active--
        tasks.shift()?.()
      })
    }
    if(active<3)next()
    else tasks.push(next)
  })
}
async function cropPreview(cover:FaceCover,thumbnail:string,original:string):Promise<string>{
  const {face,entry}=cover
  const crop=avatarCrop(face,entry.imageWidth,entry.imageHeight)
  if(!crop)throw new Error('Invalid photo or face dimensions')
  let bitmap:ImageBitmap|null=null
  try{
    for(const source of [thumbnail,original]){
      if(!source)continue
      try{
        const response=await fetch(source,{cache:'force-cache'})
        if(!response.ok)continue
        const blob=await response.blob()
        if(blob.size>64*1024*1024)continue
        bitmap=await createImageBitmap(blob)
        // A thumbnail already cropped by Pixcall cannot be mapped to original face coordinates.
        const ratio=bitmap.width/bitmap.height
        const expected=entry.imageWidth/entry.imageHeight
        if(Math.abs(ratio-expected)/expected>.07){bitmap.close();bitmap=null;continue}
        break
      }catch{bitmap=null}
    }
    if(!bitmap)throw new Error('Photo preview is unavailable')
    const canvas=document.createElement('canvas')
    canvas.width=SIZE;canvas.height=SIZE
    const ctx=canvas.getContext('2d')
    if(!ctx)throw new Error('Canvas unavailable')
    const fx=bitmap.width/entry.imageWidth,fy=bitmap.height/entry.imageHeight
    ctx.drawImage(bitmap,crop.x*fx,crop.y*fy,crop.size*fx,crop.size*fy,0,0,SIZE,SIZE)
    return canvas.toDataURL('image/webp',.84)
  }finally{bitmap?.close()}
}

export default function FaceAvatar({cover,thumbnail,original,library}:{
  cover?:FaceCover;thumbnail:string;original:string;library:string
}){
  const [preview,setPreview]=useState<string>('')
  const [visible,setVisible]=useState(false)
  const element=useRef<HTMLDivElement>(null)
  const key=cover?cachedAvatarKey(library,cover.entry.id,cover.entry.contentHash??'',
    cover.face.face_id,cover.face.model_key,
    [cover.face.x,cover.face.y,cover.face.width,cover.face.height].map(Math.round).join(':')):''
  useEffect(()=>{
    const node=element.current
    if(!node||!cover)return
    if(typeof IntersectionObserver==='undefined'){setVisible(true);return}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))setVisible(true)
    },{rootMargin:'140px'})
    observer.observe(node)
    return()=>observer.disconnect()
  },[key,!!cover])
  useEffect(()=>{
    let disposed=false
    setPreview('')
    if(!key||!visible||!cover)return
    const generation=avatarCacheGeneration(key)
    void loadCachedAvatar(key,generation).then(cached=>{
      if(disposed||generation!==avatarCacheGeneration(key))return
      if(cached){setPreview(cached);return}
      void schedule(()=>cropPreview(cover,thumbnail,original)).then(image=>{
        if(disposed||generation!==avatarCacheGeneration(key))return
        setPreview(image)
        void saveCachedAvatar(key,image,generation)
      }).catch(()=>{})
    })
    return()=>{disposed=true}
  },[key,visible,thumbnail,original])
  return <div ref={element} className="grid size-full place-items-center overflow-hidden rounded-lg bg-default-100">
    {preview?<img src={preview} alt="" className="size-full object-cover"/>:
      <UsersRound size={22} className="text-default-400"/>}
  </div>
}
