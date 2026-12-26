import {useMemo,useState} from 'react'
import {Image as ImageIcon} from 'lucide-react'
import {t} from '../../i18n'

/** Shared by galleries, timeline tiles and Explore album covers. */
export function PhotoThumbnail({src,loading='lazy'}:{src:string;loading?:'eager'|'lazy'}){
  const [failedSrc,setFailedSrc]=useState('')
  if(!src||failedSrc===src)return <span className="grid size-full place-items-center text-default-400"><ImageIcon size={22}/></span>
  return <img src={src} alt="" loading={loading} decoding="async" onError={()=>setFailedSrc(src)} className="size-full object-cover"/>
}

export function useDayLabel(){
  const locale=document.documentElement.lang||'zh-CN'
  return useMemo(()=>{
    const formatter=new Intl.DateTimeFormat(locale,{year:'numeric',month:'long',day:'numeric',weekday:'short'})
    return (key:string)=>{
      const date=new Date(key+'T12:00:00')
      return Number.isNaN(date.getTime())?t('noDate'):formatter.format(date)
    }
  },[locale])
}
