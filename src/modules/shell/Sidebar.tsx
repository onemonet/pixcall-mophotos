import {Images,Search,Map as MapIcon,PanelLeftClose,PanelLeftOpen,Settings,UsersRound} from 'lucide-react'
import {Button} from '@heroui/react'
import ActionTooltip from '../../ActionTooltip'
import {useState} from 'react'
import {t} from '../../i18n'

export type AlbumView='photos'|'explore'|'map'

const pages=[
  {key:'photos' as const,Icon:Images},
  {key:'explore' as const,Icon:Search},
  {key:'map' as const,Icon:MapIcon}
]
export default function Sidebar({view,onNavigate,onOpenSettings,onOpenPeople,connected}:{
  view:AlbumView
  onNavigate:(page:AlbumView)=>void
  onOpenSettings:()=>void
  onOpenPeople:()=>void
  connected:boolean
}){
  const [collapsed,setCollapsed]=useState(true)
  const iconClass='h-10 w-10 min-w-10 shrink-0 justify-center gap-0 px-0'
  const expandedClass='h-10 w-full justify-start gap-3 px-3'
  return <nav aria-label={t('navPrimary')}
    className={'flex shrink-0 flex-col overflow-hidden border-r border-divider bg-content1 transition-[width] duration-150 '+(collapsed?'w-[60px]':'w-[184px]')}>
    <div className={'flex h-[54px] shrink-0 items-center gap-1 border-b border-divider px-2.5 '+(collapsed?'justify-center':'justify-between')}>
      {!collapsed&&<div className="flex min-w-0 items-center gap-2">
        <img src="./icons/icon.png" alt="" className="size-7 shrink-0 rounded-lg object-contain"/>
        <span className="truncate text-sm font-semibold">{t('title')}</span>
      </div>}
      <ActionTooltip placement="right" label={collapsed?t('navExpand'):t('navCollapse')}>
        <Button size="sm" isIconOnly variant="light"
          className="h-10 w-10 min-w-10 shrink-0 justify-center p-0"
          aria-label={collapsed?t('navExpand'):t('navCollapse')}
          onPress={()=>setCollapsed(v=>!v)}>{collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</Button>
      </ActionTooltip>
    </div>
    <div className="space-y-1 p-2">
      {pages.map(({key,Icon})=><div key={key} className={collapsed?'flex justify-center':'w-full'}>
        <ActionTooltip placement="right" label={t('nav_'+key)}>
          <Button variant="light" size="sm" isIconOnly={collapsed}
            aria-current={view===key?'page':undefined}
            aria-label={t('nav_'+key)} onPress={()=>onNavigate(key)}
            className={(collapsed?iconClass:expandedClass)+' rounded-lg '+(view===key?'bg-primary/10 font-semibold text-primary':'text-default-600 hover:bg-default-100')}>
            <Icon size={18} className="shrink-0"/>{!collapsed&&<span className="text-sm">{t('nav_'+key)}</span>}
          </Button>
        </ActionTooltip>
      </div>)}
    </div>
    <div className="mt-auto space-y-1 border-t border-divider p-2">
      <div className={collapsed?'flex justify-center':'w-full'}>
        <ActionTooltip placement="right" label={t('faceTitle')}>
          <Button size="sm" variant="light" isIconOnly={collapsed}
            aria-label={t('faceTitle')} onPress={onOpenPeople}
            className={(collapsed?iconClass:expandedClass)+' rounded-lg text-default-600 hover:bg-default-100'}>
            <UsersRound size={18} className="shrink-0"/>{!collapsed&&<span className="text-sm">{t('faceTitle')}</span>}
          </Button>
        </ActionTooltip>
      </div>
      <div className={collapsed?'flex justify-center':'w-full'}>
        <ActionTooltip placement="right" label={t('settings')}>
          <Button size="sm" variant="light" isIconOnly={collapsed}
            aria-label={t('settings')} onPress={onOpenSettings}
            className={(collapsed?iconClass:expandedClass)+' rounded-lg text-default-600 hover:bg-default-100'}>
            <span className="relative shrink-0"><Settings size={18}/>
              <span className={'absolute -bottom-0.5 -right-1 size-1.5 rounded-full '+(connected?'bg-success':'bg-default-300')}/>
            </span>
            {!collapsed&&<span className="text-sm">{t('settings')}</span>}
          </Button>
        </ActionTooltip>
      </div>
    </div>
  </nav>
}
