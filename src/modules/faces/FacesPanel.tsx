import {useEffect,useMemo,useState} from 'react'
import type {Entry} from 'pixcall'
import {Button,Input,Progress,Checkbox} from '@heroui/react'
import {ScanFace,UsersRound,RefreshCw,X,ScanLine,Image as ImageIcon} from 'lucide-react'
import type {FaceScan,FaceRecord,Person} from './schema.ts'
import {t} from '../../i18n'
import {fingerprint} from '../../core'
import {faceIsFresh} from './schema.ts'
import FaceAvatar from './FaceAvatar'
import ActionTooltip from '../../ActionTooltip'
import type {FaceCover} from './covers.ts'

type Props={
  entries:Entry[]
  scans:Record<string,FaceScan>
  modelKey:string
  faceRecognitionEnabled:boolean
  people:Person[]
  faces:FaceRecord[]
  busy:boolean
  scanning:boolean
  completed:number
  status:string
  filterId:string|null
  connected:boolean
  thumb:(entry:Entry)=>string
  covers:Record<string,FaceCover>
  sourceUrl:(entry:Entry)=>{thumb:string;original:string}
  library:string
  onClose:()=>void
  onScan:()=>void
  onCancel:()=>void
  onCluster:()=>void
  onReload:()=>void
  onFilter:(personId:string|null)=>void
  onRename:(personId:string,name:string)=>void
  onMerge:(destination:string,sources:string[])=>Promise<boolean>
  onPreview:(entryId:string)=>void
}
function PersonItem({person,active,cover,urls,library,onSelect,onRename,disabled,mergeMode,mergeSelected}:{
  person:Person;active:boolean;cover?:FaceCover;urls:{thumb:string;original:string};library:string;onSelect:()=>void;
  onRename:(value:string)=>void;disabled:boolean;mergeMode:boolean;mergeSelected:boolean
}){
  const [editing,setEditing]=useState(false)
  const [draft,setDraft]=useState(person.name)
  useEffect(()=>{setDraft(person.name)},[person.name])
  const save=()=>{setEditing(false);if(draft.trim()!==person.name)onRename(draft.trim())}
  return <div className={'flex items-center gap-2 rounded-xl p-2 '+(active||mergeSelected?'bg-primary/10 ring-1 ring-primary/30':'bg-default-100/50')}>
    {mergeMode&&<Checkbox size="sm" aria-label={person.name||person.person_id} isSelected={mergeSelected}
      onValueChange={onSelect} isDisabled={disabled}/>}
    <button type="button" className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-default-100"
      onClick={onSelect} title={person.name||t('faceUnnamed')} aria-pressed={active}>
      <FaceAvatar cover={cover} thumbnail={urls.thumb} original={urls.original} library={library}/>
    </button>
    <div className="min-w-0 flex-1">
      {editing?<Input size="sm" autoFocus value={draft} onValueChange={setDraft}
        onKeyDown={event=>{if(event.key==='Enter')save();if(event.key==='Escape')setEditing(false)}}
        onBlur={save} aria-label={t('faceRename')} isDisabled={disabled}/>
      :<button type="button" className="block w-full truncate text-left text-sm font-medium hover:text-primary"
        onClick={onSelect} onDoubleClick={()=>{if(!mergeMode){setEditing(true);setDraft(person.name)}}}
        title={t('faceDoubleClickRename')}>{person.name||t('faceUnnamed')}</button>}
      <p className="text-xs text-default-500">{person.face_count} {t('faceCount')}</p>
    </div>
    {!editing&&!mergeMode&&<Button size="sm" variant="light" className="min-w-0 px-2 text-xs"
      onPress={()=>setEditing(true)} isDisabled={disabled}>{t('faceRename')}</Button>}
  </div>
}
export default function FacesPanel(props:Props){
  const {entries,scans,modelKey,faceRecognitionEnabled,people,faces,busy,scanning,completed,status,filterId,connected,
    thumb,covers,sourceUrl,library,onClose,onScan,onCancel,onCluster,onReload,onFilter,onRename,onMerge,onPreview}=props
  const byId=useMemo(()=>new Map(entries.map(entry=>[entry.id,entry])),[entries])
  const [mergeMode,setMergeMode]=useState(false)
  const [mergeSelection,setMergeSelection]=useState<string[]>([])
  const pending=entries.filter(entry=>!faceIsFresh(scans[entry.id],fingerprint(entry),modelKey)).length
  const rescanRequired=entries.filter(entry=>{
    const scan=scans[entry.id]
    if(!scan)return true
    const stamp=fingerprint(entry)
    return scan.fingerprint!==stamp||scan.model_key!==modelKey
  }).length
  const selectedIds=useMemo(()=>new Set(faces.filter(face=>face.person_id===filterId).map(face=>face.entry_id)),[faces,filterId])
  const selectedPhotos=entries.filter(entry=>selectedIds.has(entry.id))
  const photoFaceCount=faces.filter(face=>byId.has(face.entry_id)).length
  const unassigned=faces.filter(face=>!face.person_id).length
  const assigned=faces.length-unassigned
  const scanned=entries.length-pending
  return <aside role="dialog" aria-modal="true" aria-label={t('faceTitle')}
    className="relative z-10 flex h-[min(85vh,800px)] w-[min(780px,96vw)] max-w-full flex-col overflow-hidden rounded-2xl border border-divider bg-content1 shadow-2xl">
    <div className="flex h-11 shrink-0 items-center justify-between border-b border-divider px-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><ScanFace size={17}/>{t('faceTitle')}</h2>
      <ActionTooltip label={t('close')}><Button size="sm" isIconOnly variant="light" aria-label={t('close')} onPress={onClose}><X size={17}/></Button></ActionTooltip>
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-divider p-3">
      {scanning?<Button size="sm" color="warning" variant="flat" onPress={onCancel}>{t('cancel')}</Button>
      :<Button size="sm" color="primary" variant="flat" startContent={<ScanLine size={15}/>}
        isDisabled={!faceRecognitionEnabled||!connected||busy||!entries.length} onPress={onScan}>{t('faceScan')}</Button>}
      <Button size="sm" variant="flat" startContent={<UsersRound size={15}/>}
        isDisabled={!faceRecognitionEnabled||!connected||busy||!faces.length} onPress={onCluster}>{people.length?t('faceRegroup'):t('faceCluster')}</Button>
      <ActionTooltip label={t('faceRefresh')}><Button size="sm" variant="light" isIconOnly aria-label={t('faceRefresh')} onPress={onReload}
        isDisabled={!connected||busy}><RefreshCw size={15}/></Button></ActionTooltip>
    </div>
    {scanning&&<div className="shrink-0 px-3 pt-2"><Progress size="sm" aria-label={t('faceScanning')}
      value={entries.length?completed/entries.length*100:0}/><p className="mt-1 text-xs text-default-500">{completed}/{entries.length}</p></div>}
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
      <p className="text-xs text-default-500">{t('faceFolderStatistics')}: {t('facePhotoCount')} {entries.length} · {t('faceScanned')} {scanned} · {t('faceCount')} {photoFaceCount}</p>
      <p className="text-xs text-default-500">{t('faceScopeStatistics')}: {t('faceGroupedCount')} {assigned} · {t('faceUnassigned')} {unassigned}</p>
      {status&&<p role="status" className="break-words text-xs leading-5 text-default-600">{status}</p>}
      {rescanRequired>0&&connected&&!scanning&&<p className="rounded-lg bg-warning-50 px-2.5 py-2 text-xs leading-5 text-warning-700 dark:bg-warning-50/10 dark:text-warning-500">{t('faceRescanHint')}</p>}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-default-500">{t('facePersons')} · {people.length}</h3>
          <div className="flex items-center gap-1">
            {people.length>=2&&<Button size="sm" variant="light" className="min-w-0 px-2 text-xs"
              onPress={()=>{setMergeMode(value=>!value);setMergeSelection([])}} isDisabled={busy}>
              {mergeMode?t('cancel'):t('faceMerge')}
            </Button>}
            {filterId&&<Button size="sm" variant="light" onPress={()=>onFilter(null)}>{t('faceShowAll')}</Button>}
          </div>
        </div>
        {mergeMode&&<div className="space-y-2 rounded-lg border border-divider bg-default-50 p-2">
          <p className="text-xs leading-5 text-default-600">{t('faceMergeHint')}</p>
          <Button size="sm" color="primary" variant="flat" className="w-full"
            isDisabled={busy||mergeSelection.length<2} onPress={()=>{
              const [destination,...sources]=mergeSelection
              void onMerge(destination,sources).then(done=>{if(done){setMergeMode(false);setMergeSelection([])}})
            }}>{t('faceMergeSelected')} ({mergeSelection.length})</Button>
        </div>}
        {people.map(person=>{
          const cover=covers[person.person_id]
          return <PersonItem key={person.person_id} person={person} active={filterId===person.person_id}
            cover={cover} urls={cover?sourceUrl(cover.entry):{thumb:'',original:''}} library={library} disabled={busy}
            mergeMode={mergeMode} mergeSelected={mergeSelection.includes(person.person_id)}
            onSelect={()=>mergeMode
              ?setMergeSelection(value=>value.includes(person.person_id)?value.filter(id=>id!==person.person_id):[...value,person.person_id])
              :onFilter(filterId===person.person_id?null:person.person_id)}
            onRename={value=>onRename(person.person_id,value)}/>
        })}
        {!people.length&&<p className="rounded-lg bg-default-100 p-3 text-xs leading-5 text-default-500">{t('faceNoPersons')}</p>}
      </section>
      {filterId&&<section className="space-y-2">
        <h3 className="text-xs font-semibold text-default-500">{t('facePhotos')} · {selectedPhotos.length}</h3>
        <div className="grid grid-cols-4 gap-2">
          {selectedPhotos.map(entry=><button type="button" key={entry.id} onClick={()=>onPreview(entry.id)}
            title={entry.name} className="photo-hover-overlay relative aspect-square overflow-hidden rounded-none border border-divider bg-default-100 focus-visible:ring-2 focus-visible:ring-primary">
            {thumb(entry)?<img src={thumb(entry)} alt={entry.name} loading="lazy" className="size-full object-cover"/>
              :<ImageIcon size={18} className="mx-auto text-default-400"/>}
          </button>)}
        </div>
      </section>}
      <p className="text-[11px] leading-5 text-default-400">{t('faceLocalHint')}</p>
    </div>
  </aside>
}
