import type {ReactNode} from 'react'
import type {Entry,PluginContext} from 'pixcall'
import {Button} from '@heroui/react'
import {ArrowLeft,UsersRound} from 'lucide-react'
import {t} from '../../i18n'
import {urls} from '../../mediaUrls'
import FaceAvatar from '../faces/FaceAvatar'
import type {FaceCover} from '../faces/covers'
import type {Person} from '../faces/schema'
import {PhotoThumbnail} from './photoVisuals'

type AvatarProps={context:PluginContext;cover?:FaceCover}
export function PersonAvatar({context,cover}:AvatarProps){
  if(!cover)return <span className="grid size-full place-items-center text-default-400"><UsersRound size={26}/></span>
  const {thumb,original}=urls(context,cover.entry)
  return <FaceAvatar cover={cover} thumbnail={thumb} original={original} library={context.library.path}/>
}

export function PersonCard({context,cover,person,compact,onOpen}:AvatarProps&{
  person:Person;compact:boolean;onOpen:()=>void
}){
  const title=person.name||t('faceUnnamed')
  return <button type="button" onClick={onOpen} title={title}
    className={'group flex flex-col items-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-primary '+
      (compact?'w-[104px] shrink-0':'min-w-0 rounded-xl p-2 hover:bg-default-100')}>
    <div className={'overflow-hidden rounded-full bg-default-100 shadow-sm ring-1 ring-default-200 group-hover:ring-primary/70 '+
      (compact?'size-[90px]':'aspect-square w-full max-w-[132px]')}>
      <PersonAvatar context={context} cover={cover}/>
    </div>
    <span className={'w-full truncate text-center '+(compact?'text-xs':'text-sm')}>{title}</span>
    <span className={compact?'text-[11px] text-default-400':'text-xs text-default-400'}>{person.face_count} {t('faceCount')}</span>
  </button>
}

const albumShape={grid:'aspect-square w-full',strip:'size-[160px] max-w-full shrink-0',memory:'aspect-[4/3]'}
export function AlbumCard({context,items,title,description,shape,onOpen}:{
  context:PluginContext;items:Entry[];title:string;description?:string;shape:keyof typeof albumShape;onOpen:()=>void
}){
  const cover=items[0]
  if(!cover)return null
  return <button type="button" onClick={onOpen}
    className={'photo-hover-overlay relative overflow-hidden bg-default-100 text-left shadow-sm ring-1 ring-default-200 '+albumShape[shape]}>
    <PhotoThumbnail src={urls(context,cover).thumb}/>
    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 pb-2 pt-8 text-white">
      <strong className="block truncate text-sm font-semibold">{title}</strong>
      <span className="text-xs text-white/80">{description&&description+' · '}{items.length} {t('photos')}</span>
    </span>
  </button>
}

type HeaderProps={title:string;subtitle:string;action?:ReactNode;onBack:()=>void;children:ReactNode}
/** List and detail pages share navigation, typography and a single scroll container. */
export function ExplorePanel({title,subtitle,action,onBack,children,backLabel,avatar}:HeaderProps&{
  backLabel?:string;avatar?:ReactNode
}){
  return <div className="flex h-full min-h-0 flex-col bg-background">
    <header className="shrink-0 border-b border-divider px-6 py-4">
      {backLabel&&<Button size="sm" variant="light" startContent={<ArrowLeft size={16}/>} onPress={onBack}>{backLabel}</Button>}
      <div className={'flex items-center gap-3 '+(backLabel?'mt-3':'')}>
        {!backLabel&&<Button size="sm" variant="light" isIconOnly aria-label={t('nav_explore')} onPress={onBack}><ArrowLeft size={17}/></Button>}
        {avatar&&<div className="size-[76px] shrink-0 overflow-hidden rounded-full bg-default-100">{avatar}</div>}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold">{title}</h1>
          <p className="truncate text-sm text-default-500">{subtitle}</p>
        </div>
        {action}
      </div>
    </header>
    <div className={'min-h-0 flex-1 overflow-auto overscroll-contain '+(backLabel?'p-5':'p-6')}>{children}</div>
  </div>
}
