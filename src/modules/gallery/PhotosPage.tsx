import {useDeferredValue,useMemo,useState} from 'react'
import type {Entry,PluginContext} from 'pixcall'
import type {Geo} from '../../core.ts'
import {Button,Input,Progress} from '@heroui/react'
import {Images,RefreshCw,Search} from 'lucide-react'
import ActionTooltip from '../../ActionTooltip'
import {t} from '../../i18n'
import {isLibraryPhoto} from './catalog'
import PhotoTimelineView from './PhotoTimelineView'

export default function PhotosPage({context,entries,rows,scopeId,loading,onRefresh,scopeSelected}:{
  context:PluginContext|null
  entries:Entry[]
  rows:Record<string,Geo>
  scopeId:string
  loading:boolean
  scopeSelected:boolean
  onRefresh:()=>void
}){
  const [query,setQuery]=useState('')
  const deferredQuery=useDeferredValue(query)
  const photos=useMemo(()=>entries.filter(isLibraryPhoto),[entries])
  const searched=useMemo(()=>{
    const name=deferredQuery.trim().toLocaleLowerCase()
    return name?photos.filter(entry=>entry.name.toLocaleLowerCase().includes(name)):photos
  },[photos,deferredQuery])
  if(!context)return <div className="grid h-full place-items-center text-sm text-default-500">{t('hostRequired')}</div>
  return <div className="flex h-full flex-col overflow-hidden bg-background">
    <header className="flex min-h-[70px] flex-wrap items-center justify-between gap-3 border-b border-divider px-5 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <Images size={19} className="shrink-0 text-primary"/>
        <h1 className="text-lg font-semibold">{t('nav_photos')}</h1>
        <span className="text-xs tabular-nums text-default-400">{photos.length}</span>
        {loading&&<span role="status" className="hidden text-xs text-default-500 sm:block">{t('loadingFolder')}</span>}
        {!scopeSelected&&<span className="hidden text-xs text-warning-500 sm:block">{t('scopeNotSelected')}</span>}
      </div>
      <div className="flex items-center gap-2">
        <Input size="sm" value={query} onValueChange={setQuery} className="w-[min(260px,42vw)]"
          startContent={<Search size={16} className="text-default-400"/>}
          placeholder={t('gallerySearchLoaded')} aria-label={t('gallerySearchLoaded')}/>
        <ActionTooltip label={t('faceRefresh')}><Button size="sm" isIconOnly variant="light" aria-label={t('faceRefresh')}
          isDisabled={loading||!scopeSelected} onPress={onRefresh}>
          <RefreshCw size={17} className={loading?'animate-spin':''}/>
        </Button></ActionTooltip>
      </div>
    </header>
    {loading&&<Progress size="sm" aria-label={t('loadingFolder')} isIndeterminate color="primary" className="shrink-0"/>}
    <PhotoTimelineView entries={searched} rows={rows} context={context} resetKey={scopeId+'|'+deferredQuery} paddingX={40} adaptiveRows contentClassName="px-5 pb-5 pt-3">
      {!scopeSelected&&<p role="status" className="py-5 text-center text-sm text-default-500">{t('selectScopeInSettings')}</p>}
      {!loading&&scopeSelected&&photos.length>0&&<p className="py-5 text-center text-xs text-default-400">{t('galleryAllLoaded')}</p>}
    </PhotoTimelineView>
  </div>
}
