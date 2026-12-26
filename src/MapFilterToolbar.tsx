import {useEffect,useMemo,useRef,useState} from 'react'
import {Button,Checkbox,Input,Popover,PopoverContent,PopoverTrigger,Spinner} from '@heroui/react'
import {Aperture,CalendarDays,Camera,Clock3,MapPin,Search,SlidersHorizontal,X,type LucideIcon} from 'lucide-react'
import {t} from './i18n'
import type {PlaceSearchResult} from './placeSearch'
import {type FacetOption,type FilterDimension,type FilterFacets,type MapFilters} from './mapFilters'

type Props={
  facets:FilterFacets
  filters:MapFilters
  disabled:boolean
  metadataPending:number
  timelineEnabled:boolean
  timelineActive:boolean
  placeSearchEnabled:boolean
  placeSearching:boolean
  placeResults:PlaceSearchResult[]
  onPlaceSearch:(value:string)=>Promise<void>|void
  onPlaceSelect:(place:PlaceSearchResult)=>void
  onTimelineEnabledChange:(value:boolean)=>void
  onToggle:(dimension:FilterDimension,value:string,checked:boolean)=>void
  onClear:()=>void
}
const dimensions:Array<{id:FilterDimension;key:string;icon:LucideIcon;searchable:boolean}>=[
  {id:'years',key:'filterYears',icon:CalendarDays,searchable:false},
  {id:'gpsModes',key:'filterGps',icon:MapPin,searchable:false},
  {id:'cameras',key:'filterCameras',icon:Camera,searchable:true},
  {id:'lenses',key:'filterLenses',icon:Aperture,searchable:true}
]
function display(option:FacetOption,dimension:FilterDimension){
  if(dimension==='gpsModes')return option.value==='mapped'?t('filterMapped'):t('filterMissing')
  return option.label
}
function Facet({dimension,options,selected,disabled,onToggle,metadataPending}:{
  dimension:(typeof dimensions)[number]
  options:FacetOption[]
  selected:string[]
  disabled:boolean
  metadataPending:number
  onToggle:Props['onToggle']
}){
  const [search,setSearch]=useState('')
  const shown=useMemo(()=>{
    const term=search.trim().toLocaleLowerCase()
    return term?options.filter(option=>display(option,dimension.id).toLocaleLowerCase().includes(term)):options
  },[options,search,dimension.id])
  const selectedOption=selected.length===1?options.find(option=>option.value===selected[0]):undefined
  const label=selectedOption?display(selectedOption,dimension.id)
    :selected.length>1?t(dimension.key)+' '+selected.length:t(dimension.key)
  const Icon=dimension.icon
  return <Popover placement="bottom-start" onOpenChange={isOpen=>{if(!isOpen)setSearch('')}} offset={6}>
    <PopoverTrigger>
      <Button size="sm" variant="bordered" isDisabled={disabled}
        className={'h-9 min-w-0 max-w-[190px] rounded-full border-divider px-3 text-xs font-medium '+(selected.length?'border-primary bg-primary/10 text-primary':'bg-content1 text-foreground')}
        aria-label={t(dimension.key)} aria-pressed={selected.length>0}
        startContent={<Icon size={15} className="shrink-0 opacity-75"/>}>
        <span className="truncate">{label}</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent data-map-filter-floating className="w-[290px] max-w-[calc(100vw-24px)] p-2">
      <div className="flex w-full flex-col gap-2">
        {dimension.searchable&&<Input size="sm" value={search} onValueChange={setSearch}
          placeholder={t('filterSearch')} aria-label={t('filterSearch')}
          startContent={<Search size={14} className="text-default-400"/>}
          isClearable onClear={()=>setSearch('')}/>}
        <div className="max-h-[300px] w-full overflow-y-auto overscroll-contain">
          {shown.length?shown.map(option=><label key={option.value}
            className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-default-100">
            <Checkbox size="sm" isSelected={selected.includes(option.value)}
              onValueChange={checked=>onToggle(dimension.id,option.value,checked)}
              aria-label={display(option,dimension.id)}/>
            <span className="min-w-0 flex-1 truncate" title={display(option,dimension.id)}>{display(option,dimension.id)}</span>
            <span className="shrink-0 text-xs tabular-nums text-default-500">{option.count}</span>
          </label>):<p className="px-2 py-4 text-center text-xs text-default-500">{t('filterNoOptions')}</p>}
        </div>
        {metadataPending>0&&(dimension.id==='cameras'||dimension.id==='lenses')&&
          <p className="border-t border-divider px-2 pt-2 text-[11px] leading-4 text-default-500">{t('filterExifHint')}</p>}
      </div>
    </PopoverContent>
  </Popover>
}

export default function MapFilterToolbar({facets,filters,disabled,metadataPending,onToggle,onClear,timelineEnabled,timelineActive,onTimelineEnabledChange,placeSearchEnabled,placeSearching,placeResults,onPlaceSearch,onPlaceSelect}:Props){
  const [filtersOpen,setFiltersOpen]=useState(false)
  const [searchValue,setSearchValue]=useState('')
  const root=useRef<HTMLDivElement|null>(null)
  const timer=useRef<number|undefined>(undefined)
  const activeFacetCount=Object.values(filters).reduce((sum,values)=>sum+values.length,0)
  const any=timelineActive||activeFacetCount>0
  useEffect(()=>()=>{if(timer.current)window.clearTimeout(timer.current)},[])
  useEffect(()=>{
    const onPointerDown=(event:PointerEvent)=>{
      const target=event.target as HTMLElement|null
      if(!target||root.current?.contains(target)||target.closest('[data-map-filter-floating]'))return
      setFiltersOpen(false)
    }
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')setFiltersOpen(false)}
    document.addEventListener('pointerdown',onPointerDown,true)
    document.addEventListener('keydown',onKey)
    return()=>{document.removeEventListener('pointerdown',onPointerDown,true);document.removeEventListener('keydown',onKey)}
  },[])
  const updateSearch=(value:string)=>{
    setSearchValue(value)
    if(timer.current)window.clearTimeout(timer.current)
    if(!placeSearchEnabled||value.trim().length<2){void onPlaceSearch('');return}
    timer.current=window.setTimeout(()=>void onPlaceSearch(value),280)
  }
  const selectPlace=(place:PlaceSearchResult)=>{
    setSearchValue('')
    void onPlaceSearch('')
    onPlaceSelect(place)
  }
  const showResults=placeSearchEnabled&&searchValue.trim().length>=2&&(placeSearching||placeResults.length>0)
  return <div ref={root} className="relative">
    <div className={'flex h-10 w-[300px] max-w-[calc(100vw-120px)] items-center gap-2 rounded-xl bg-content1/95 px-3 shadow-lg ring-1 backdrop-blur-md '+(filtersOpen?'ring-primary/40':'ring-black/5')}>
      {placeSearching?<Spinner size="sm" className="shrink-0"/>:<Search size={16} className="shrink-0 text-default-400"/>}
      <input value={searchValue} onChange={event=>updateSearch(event.target.value)} disabled={!placeSearchEnabled}
        placeholder={placeSearchEnabled?t('mapSearchPlaceholder'):t('mapSearchUnavailable')} aria-label={t('mapSearchPlaceholder')}
        className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-default-400 disabled:cursor-not-allowed"/>
      {searchValue&&<button type="button" className="grid size-6 shrink-0 place-items-center rounded-md text-default-400 hover:bg-default-100 hover:text-foreground"
        aria-label={t('filterClear')} onClick={()=>updateSearch('')}><X size={14}/></button>}
      <button type="button" className={'relative grid size-7 shrink-0 place-items-center rounded-md '+(any?'bg-primary/10 text-primary':'text-default-500 hover:bg-default-100')}
        aria-label={t('filterToolbar')} aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(value=>!value)}>
        <SlidersHorizontal size={15}/>
        {activeFacetCount>0&&<span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-[9px] leading-4 text-white">{activeFacetCount}</span>}
      </button>
    </div>

    {showResults&&<div className="absolute left-0 right-0 top-12 z-[1210] overflow-hidden rounded-xl border border-divider bg-content1 p-1 shadow-2xl">
      {placeSearching&&!placeResults.length?<p className="px-3 py-3 text-xs text-default-500">{t('mapSearching')}</p>:
        placeResults.map(place=><button key={place.id} type="button" onClick={()=>selectPlace(place)}
          className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-default-100">
          <MapPin size={15} className="mt-0.5 shrink-0 text-primary"/>
          <span className="min-w-0">
            <strong className="block truncate font-medium">{place.name}</strong>
            <span className="block truncate text-xs text-default-500">{[place.district,place.address].filter(Boolean).join(' · ')}</span>
          </span>
        </button>)}
    </div>}

    {filtersOpen&&<div className="absolute left-0 top-12 z-[1200] w-[min(620px,calc(100vw-96px))] overflow-hidden rounded-2xl border border-divider bg-content1/98 shadow-2xl backdrop-blur-xl">
      <div className="space-y-3 p-4">
        <h3 className="text-sm font-semibold text-default-800">{t('filterConditions')}</h3>
        <div className="flex flex-wrap gap-2">
          {dimensions.map(d=><Facet key={d.id} dimension={d} options={facets[d.id]} selected={filters[d.id]}
            onToggle={onToggle} disabled={disabled} metadataPending={metadataPending}/>)}
          <Button size="sm" variant="bordered" isDisabled={disabled}
            className={'h-9 rounded-full border-divider px-3 text-xs font-medium '+(timelineEnabled?'border-primary bg-primary/10 text-primary':'bg-content1')}
            startContent={<Clock3 size={15}/>} aria-pressed={timelineEnabled} onPress={()=>onTimelineEnabledChange(!timelineEnabled)}>
            {t('filterTime')}
          </Button>
        </div>
      </div>
      <div className="flex justify-end border-t border-divider px-4 py-3">
        <Button size="sm" variant="bordered" className="rounded-full" isDisabled={!any} onPress={onClear}>{t('filterClear')}</Button>
      </div>
    </div>}
  </div>
}
