import {useEffect,useMemo,useState} from 'react'
import type {Entry,PluginContext} from 'pixcall'
import type {Geo} from '../../core.ts'
import {Button} from '@heroui/react'
import {MapPin,Search,UsersRound,Images,ChevronRight} from 'lucide-react'
import {AlbumCard,ExplorePanel,PersonAvatar,PersonCard} from './ExploreCards'
import type {FaceCover} from '../faces/covers'
import type {FaceRecord,Person} from '../faces/schema'
import {t} from '../../i18n'
import {dateGroupKey,onThisDayGroups,sortPhotos} from './catalog'
import {scopedPersonPhotos} from './scope'
import PhotoGrid from './PhotoGrid'
import {groupPhotosByPlace} from '../places/catalog'
import type {PlaceRecord} from '../places/store'

const RECENT_LIMIT=20
const MEMORY_LIMIT=6
const STRIP_LIMIT=12

type View=
  | {kind:'home'|'people'|'places'}
  | {kind:'person';id:string;from:'people'|'home'}
  | {kind:'place';key:string;from:'places'|'home'}
  | {kind:'memory';year:number}

type Props={
  context:PluginContext|null
  entries:Entry[]
  rows:Record<string,Geo>
  places:Record<string,PlaceRecord>
  placesLoading:boolean
  people:Person[]
  faceRecognitionEnabled:boolean
  faces:FaceRecord[]
  covers:Record<string,FaceCover>
  connected:boolean
  onOpenMap:(personId?:string)=>void
  onManageFaces:()=>void
}
export default function ExplorePage({context,entries,rows,places,placesLoading,people,faceRecognitionEnabled,faces,covers,connected,onOpenMap,onManageFaces}:Props){
  const [view,setView]=useState<View>({kind:'home'})
  const home=()=>setView({kind:'home'})
  const recent=useMemo(()=>sortPhotos(entries,rows).slice(0,RECENT_LIMIT),[entries,rows])
  const memories=useMemo(()=>onThisDayGroups(entries,rows),[entries,rows])
  const placesList=useMemo(()=>groupPhotosByPlace(entries,rows,places).filter(group=>group.items.length),[entries,rows,places])
  const person=faceRecognitionEnabled&&view.kind==='person'?people.find(item=>item.person_id===view.id):undefined
  const place=view.kind==='place'?placesList.find(item=>item.key===view.key):undefined
  const memory=view.kind==='memory'?memories.find(item=>item.year===view.year):undefined
  const personPhotos=useMemo(()=>person?scopedPersonPhotos(entries,faces,person.person_id):[],[entries,faces,person])
  useEffect(()=>{
    if((view.kind==='people'&&!faceRecognitionEnabled)||(view.kind==='person'&&!person)
      ||(view.kind==='place'&&!place)||(view.kind==='memory'&&!memory))setView({kind:'home'})
  },[view,faceRecognitionEnabled,person,place,memory])

  if(!context)return <div className="grid h-full place-items-center text-sm text-default-500">{t('hostRequired')}</div>
  const managePeople=<Button size="sm" variant="flat" startContent={<UsersRound size={15}/>} onPress={onManageFaces}
    isDisabled={!connected}>{t('galleryManagePeople')}</Button>
  const mapButton=(id?:string)=><Button size="sm" variant="flat" startContent={<MapPin size={15}/>}
    onPress={()=>onOpenMap(id)}>{t('galleryViewMap')}</Button>
  const personCards=(compact:boolean)=>(compact?people.slice(0,STRIP_LIMIT):people).map(item=>
    <PersonCard key={item.person_id} context={context} cover={covers[item.person_id]} person={item} compact={compact}
      onOpen={()=>setView({kind:'person',id:item.person_id,from:compact?'home':'people'})}/>)
  const placeCards=(compact:boolean)=>(compact?placesList.slice(0,STRIP_LIMIT):placesList).map(item=>
    <AlbumCard key={item.key} context={context} items={item.items} title={item.label} shape={compact?'strip':'grid'}
      onOpen={()=>setView({kind:'place',key:item.key,from:compact?'home':'places'})}/>)
  const yearsAgo=(n:number)=>t('galleryYearsAgo').replace('{years}',String(n))

  if(view.kind==='person'&&person)return <ExplorePanel title={person.name||t('faceUnnamed')}
    subtitle={personPhotos.length+' '+t('photos')} action={mapButton(view.id)}
    backLabel={view.from==='people'?t('facePersons'):t('nav_explore')} onBack={()=>setView({kind:view.from})}
    avatar={<PersonAvatar context={context} cover={covers[view.id]}/>}>
    <PhotoGrid entries={personPhotos} rows={rows} context={context}/>
    <p className="py-5 text-center text-xs text-default-400">{t('galleryNoGpsHint')}</p>
  </ExplorePanel>

  if(view.kind==='people'&&faceRecognitionEnabled)return <ExplorePanel title={t('facePersons')}
    subtitle={people.length+' '+t('galleryPersonCount')} action={managePeople} onBack={home}>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-x-6 gap-y-7">{personCards(false)}</div>
  </ExplorePanel>

  if(view.kind==='place'&&place){
    const subtitle=[place.province,place.country].filter(value=>value&&value!==place.label)
      .concat(place.items.length+' '+t('photos')).join(' · ')
    return <ExplorePanel title={place.label} subtitle={subtitle} action={mapButton()}
      backLabel={view.from==='places'?t('galleryPlaces'):t('nav_explore')} onBack={()=>setView({kind:view.from})}>
      <PhotoGrid entries={place.items} rows={rows} context={context}/>
    </ExplorePanel>
  }

  if(view.kind==='places')return <ExplorePanel title={t('galleryPlaces')}
    subtitle={placesList.length+' '+t('galleryPlaceCount')} action={mapButton()} onBack={home}>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-4">{placeCards(false)}</div>
  </ExplorePanel>

  if(memory)return <ExplorePanel title={t('galleryOnThisDay')} backLabel={t('nav_explore')} onBack={home}
    subtitle={[yearsAgo(memory.yearsAgo),dateGroupKey(memory.items[0],rows),memory.items.length+' '+t('photos')].join(' · ')}>
    <PhotoGrid entries={memory.items} rows={rows} context={context}/>
  </ExplorePanel>

  return <div className="flex h-full flex-col bg-background">
    <header className="flex min-h-[70px] shrink-0 items-center justify-between border-b border-divider px-6 py-3">
      <div className="flex items-center gap-2"><Search size={19} className="text-primary"/><h1 className="text-lg font-semibold">{t('nav_explore')}</h1></div>
      {managePeople}
    </header>
    <div className="min-h-0 flex-1 space-y-8 overflow-auto overscroll-contain p-6">
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t('facePersons')}{faceRecognitionEnabled?' · '+people.length:''}</h2>
          {faceRecognitionEnabled&&people.length>1&&<Button size="sm" variant="light" endContent={<ChevronRight size={14}/>}
            onPress={()=>setView({kind:'people'})}>{t('galleryViewAll')}</Button>}
        </div>
        {faceRecognitionEnabled&&people.length?<div className="no-scrollbar flex w-full flex-nowrap gap-5 overflow-x-auto">
          {personCards(true)}
        </div>:<p className="rounded-xl bg-default-100 px-4 py-6 text-sm text-default-500">{t(faceRecognitionEnabled?'galleryPeopleEmpty':'galleryPeopleDisabled')}</p>}
      </section>
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t('galleryPlaces')}</h2>
          {!!placesList.length&&<Button size="sm" variant="light" endContent={<ChevronRight size={14}/>} onPress={()=>setView({kind:'places'})}>{t('galleryViewAll')}</Button>}
        </div>
        {placesList.length?<div className="no-scrollbar flex w-full flex-nowrap gap-3 overflow-x-auto">
          {placeCards(true)}
        </div>:<button type="button" onClick={()=>onOpenMap()} className="flex w-full max-w-[300px] items-center gap-4 rounded-xl bg-default-100 px-5 py-5 text-left hover:bg-default-200/70">
          <MapPin size={24} className="text-primary"/>
          <div><p className="text-sm font-medium">{placesLoading?t('galleryPlacesLoading'):t('galleryLocationBrowse')}</p>
            <p className="mt-1 text-xs text-default-500">{placesLoading?t('galleryPlacesLoadingHint'):t('galleryLocationHint')}</p></div>
        </button>}
      </section>
      {memories.length>0&&<section>
        <div className="mb-4 flex items-center gap-2"><Images size={16} className="text-default-500"/><h2 className="text-sm font-semibold">{t('galleryOnThisDay')}</h2></div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {memories.slice(0,MEMORY_LIMIT).map(item=>
            <AlbumCard key={item.year} context={context} items={item.items} title={yearsAgo(item.yearsAgo)}
              description={String(item.year)} shape="memory" onOpen={()=>setView({kind:'memory',year:item.year})}/>)}
        </div>
      </section>}
      <section>
        <div className="mb-4 flex items-center gap-2"><Images size={16} className="text-default-500"/><h2 className="text-sm font-semibold">{t('galleryRecent')}</h2></div>
        <div className="max-w-full">
          <PhotoGrid entries={recent} rows={rows} context={context} grouped={false}/>
        </div>
      </section>
    </div>
  </div>
}
