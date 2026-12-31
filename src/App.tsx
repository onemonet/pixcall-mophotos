import {useEffect,useMemo,useRef,useState} from 'react'
import pixcall,{type Entry,type Folder,type PluginContext} from 'pixcall'
import {authorize,bootstrap,DatabaseError,isAuthorized} from './sqliteClient'

import {Button,Input,Progress,Select,SelectItem,Switch} from '@heroui/react'
import {MapPin,FolderOpen,ScanLine,X,Eye,EyeOff,Image as ImageIcon,Database,RefreshCw} from 'lucide-react'
import PhotoMap,{type Point} from './Map'
import ActionTooltip from './ActionTooltip'
import {closeImagePreview} from './imagePreview'
import {openPhotoPreview} from './modules/gallery/openPhotoPreview'
import MapFilterToolbar from './MapFilterToolbar'
import TimeTimeline from './TimeTimeline'
import {filterByTime,type TimeRange} from './timeFilter'
import {EMPTY_FILTERS,buildFacets,filterEntries,hasActiveFilters,toggleFilter,type MapFilters,type FilterDimension} from './mapFilters'
import FolderTreePicker from './FolderTreePicker'
import {connect,databaseFilePath,lastFolderStorageKey,loadRows,saveScan,scan,listFolders,folderImages,type Database as Db} from './data'
import {urls} from './mediaUrls'
import {sameLibrary} from './libraryRoot'
import {coordinates,fingerprint,fresh,type Geo} from './core'
import {reverseAddress,reversePlace} from './reverseGeocode'
import {searchPlaces,type PlaceSearchResult} from './placeSearch'
import {findPermanentlyMissingIds} from './scanCleanup'
import {t,setLocale} from './i18n'
import Sidebar,{type AlbumView} from './modules/shell/Sidebar'
import SettingsSection from './modules/shell/SettingsSection'
import PhotosPage from './modules/gallery/PhotosPage'
import ExplorePage from './modules/gallery/ExplorePage'
import PhotoTimelineView from './modules/gallery/PhotoTimelineView'
import FacesPanel from './modules/faces/FacesPanel'
import {loadFaceModels,processFaceImage,faceModelKey,releaseFaceModels} from './modules/faces/inference'
import {DEFAULT_FACE_MODEL,DEFAULT_FACE_MODEL_DOWNLOAD_SOURCE,FACE_MODEL_DOWNLOAD_SOURCE_IDS,FACE_MODEL_IDS,downloadFaceModel,listDownloadedFaceModels,type FaceModelDownloadProgress,type FaceModelId} from './modules/faces/modelAssets'
import {faceIsFresh,type FaceRecord,type FaceScan,type Person} from './modules/faces/schema'
import {clearCachedAvatars} from './modules/faces/avatarCache'
import {FACE_SETTINGS_STORAGE,FACE_SETTING_LIMITS,DEFAULT_FACE_SETTINGS,normalizeFaceNumber,parseFaceSettings,faceModelSizeLabel,type FaceSettings} from './modules/faces/settings'
import {scopedFaceCatalog} from './modules/gallery/scope'
import {personEntryIds as getPersonEntryIds} from './modules/gallery/catalog'
import {placeCellKey,type PlaceRecord} from './modules/places/store'
import {lookupMissingPlaces,reverseGeocodingOptedIn} from './modules/places/lookup'

const AMAP_KEY_STORAGE='amap.key.v1'
const AMAP_SECURITY_STORAGE='amap.security.v1'
const AMAP_WEB_SERVICE_KEY_STORAGE='amap.webServiceKey.v1'
const REVERSE_GEOCODE_STORAGE='amap.reverseGeocode.enabled.v1'
const MAP_SOURCE_STORAGE='map.source.v1'
const AUTO_SCAN_STORAGE='scan.auto.v1'
const AMAP_CONSOLE='https://console.amap.com/dev/key/app'
type FaceModelDownloadState={model:FaceModelId;status:'downloading'|'ready'|'error';progress?:FaceModelDownloadProgress;error?:string}

export default function App(){
  const [context,setContext]=useState<PluginContext|null>(null),[entries,setEntries]=useState<Entry[]>([]),[rows,setRows]=useState<Record<string,Geo>>({})
  const [folders,setFolders]=useState<Folder[]>([]),[folderId,setFolderId]=useState(''),[savedFolder,setSavedFolder]=useState('')
  const [busy,setBusy]=useState(true),[folderBusy,setFolderBusy]=useState(false),[connected,setConnected]=useState(false),[dbError,setDbError]=useState('')
  const [dbChecking,setDbChecking]=useState(false),[authorizing,setAuthorizing]=useState(false),[scanning,setScanning]=useState(false),[message,setMessage]=useState(''),[progress,setProgress]=useState(0)
  const [selected,setSelected]=useState('')
  const [mapFocus,setMapFocus]=useState({id:'',nonce:0})
  const [placeFocus,setPlaceFocus]=useState({lat:0,lng:0,nonce:0})
  const [placeResults,setPlaceResults]=useState<PlaceSearchResult[]>([]),[placeSearching,setPlaceSearching]=useState(false)
  const [filters,setFilters]=useState<MapFilters>(EMPTY_FILTERS)
  const [timelineEnabled,setTimelineEnabled]=useState(true)
  const [timeRange,setTimeRange]=useState<TimeRange|null>(null)
  const [,renderLocale]=useState(0),db=useRef<Db|null>(null),abort=useRef<AbortController|null>(null),connectionEpoch=useRef(0),restoredFolder=useRef(false),closing=useRef(false),dbQueue=useRef<Promise<void>>(Promise.resolve())
  const [isClosing,setIsClosing]=useState(false),[needBootstrap,setNeedBootstrap]=useState(false)
  
  // The AMap Web-JS key is the user's own credential and lives only in plugin storage.
  const [amapKey,setAmapKey]=useState(''),[keyDraft,setKeyDraft]=useState('')
  const [amapSecurity,setAmapSecurity]=useState(''),[secretDraft,setSecretDraft]=useState('')
  const [amapWebServiceKey,setAmapWebServiceKey]=useState('')
  const [reverseGeocodingEnabled,setReverseGeocodingEnabled]=useState(true)
  const [mapSource,setMapSource]=useState<'amap'|'osm'>('amap')
  const [autoScan,setAutoScan]=useState(true),[rowsReady,setRowsReady]=useState(false)
  const autoGeoKey=useRef(''),autoFaceKey=useRef('')
  const [showAmapKey,setShowAmapKey]=useState(false),[showAmapSecurity,setShowAmapSecurity]=useState(false)
  const placeKey=amapWebServiceKey.trim()||amapKey
  // Panel visibility: the map is the canvas, everything else is an overlay.
  const [settingsOpen,setSettingsOpen]=useState(false),[listOpen,setListOpen]=useState(false)
  const [cluster,setCluster]=useState<Point[]|null>(null)
  const [panelAddress,setPanelAddress]=useState(''),[panelAddressLoading,setPanelAddressLoading]=useState(false)
  const [placeRecords,setPlaceRecords]=useState<Record<string,PlaceRecord>>({}),[placesLoading,setPlacesLoading]=useState(false)
  const [activeView,setActiveView]=useState<AlbumView>('map')
  const [facesOpen,setFacesOpen]=useState(false)
  const [faceRunning,setFaceRunning]=useState(false)
  const [faceCompleted,setFaceCompleted]=useState(0)
  const [faceStatus,setFaceStatus]=useState('')
  const [faceSettings,setFaceSettings]=useState(DEFAULT_FACE_SETTINGS)
  const faceSettingsRef=useRef<FaceSettings>(DEFAULT_FACE_SETTINGS);faceSettingsRef.current=faceSettings
  const [faceSettingsReady,setFaceSettingsReady]=useState(false)
  const [faceThresholdDrafts,setFaceThresholdDrafts]=useState({
    detection:String(DEFAULT_FACE_SETTINGS.minDetectionThreshold),
    recognition:String(DEFAULT_FACE_SETTINGS.maxRecognitionThreshold),
    count:String(DEFAULT_FACE_SETTINGS.minRecognitionCount)
  })
  const [faceModelDownload,setFaceModelDownload]=useState<FaceModelDownloadState|null>(null)
  const [faceModelRetry,setFaceModelRetry]=useState(0)
  const [downloadedFaceModels,setDownloadedFaceModels]=useState<FaceModelId[]>([])
  const [faceScans,setFaceScans]=useState<Record<string,FaceScan>>({})
  const [faceRecords,setFaceRecords]=useState<FaceRecord[]>([])
  const [facePeople,setFacePeople]=useState<Person[]>([])
  const [personFilter,setPersonFilter]=useState<string|null>(null)
  const entriesRef=useRef(entries);entriesRef.current=entries
  const {faces:scopedFaces,people:scopedPeople,covers:scopedCovers}=useMemo(
    ()=>scopedFaceCatalog(entries,faceRecords,facePeople),[entries,faceRecords,facePeople]
  )

  const errorText=(e:unknown)=>e instanceof Error?e.message:String(e)
  const dbErrorText=(e:unknown)=>errorText(e)
  useEffect(()=>{
    let alive=true
    void pixcall.storage.get(FACE_SETTINGS_STORAGE).then(raw=>{
      if(!alive)return
      const settings=parseFaceSettings(raw)
      faceSettingsRef.current=settings;setFaceSettings(settings)
      setFaceThresholdDrafts({detection:String(settings.minDetectionThreshold),recognition:String(settings.maxRecognitionThreshold),count:String(settings.minRecognitionCount)})
    }).catch(()=>{}).finally(()=>{if(alive)setFaceSettingsReady(true)})
    return()=>{alive=false}
  },[])
  useEffect(()=>{
    if(!faceSettingsReady)return
    const model=faceSettings.model,source=faceSettings.downloadSource
    if(!faceSettings.enabled){setFaceModelDownload(null);return}
    let alive=true
    const controller=new AbortController()
    setFaceModelDownload({model,status:'downloading'})
    void downloadFaceModel(model,source,progress=>{
      if(alive)setFaceModelDownload({model,status:'downloading',progress})
    },controller.signal).then(()=>{
      if(alive)setFaceModelDownload({model,status:'ready'})
    }).catch(error=>{
      if(alive&&!controller.signal.aborted)setFaceModelDownload({model,status:'error',error:errorText(error)})
    })
    return()=>{alive=false;controller.abort()}
  },[faceSettingsReady,faceSettings.enabled,faceSettings.model,faceSettings.downloadSource,faceModelRetry])
  useEffect(()=>{
    if(!settingsOpen)return
    let alive=true
    void listDownloadedFaceModels().then(models=>{if(alive)setDownloadedFaceModels(models)}).catch(()=>{})
    return()=>{alive=false}
  },[settingsOpen,faceModelDownload?.status,faceModelDownload?.model])
  function updateFaceSettings(patch:Partial<FaceSettings>){
    const next={...faceSettingsRef.current,...patch}
    faceSettingsRef.current=next;setFaceSettings(next)
    void pixcall.storage.set(FACE_SETTINGS_STORAGE,JSON.stringify(next)).catch(error=>setMessage(errorText(error)))
  }
  function changeFaceRecognitionEnabled(enabled:boolean){
    updateFaceSettings({enabled})
    if(!enabled){
      if(faceRunning)abort.current?.abort()
      else void releaseFaceModels()
    }
  }
  function changeFaceModel(model:FaceModelId){
    if(model===faceSettingsRef.current.model)return
    updateFaceSettings({model})
    void releaseFaceModels()
  }
  function commitFaceThreshold(key:'minDetectionThreshold'|'maxRecognitionThreshold',raw:string){
    const value=normalizeFaceNumber(key,raw,faceSettingsRef.current[key])
    setFaceThresholdDrafts(previous=>({...previous,[key==='minDetectionThreshold'?'detection':'recognition']:String(value)}))
    updateFaceSettings(key==='minDetectionThreshold'?{minDetectionThreshold:value}:{maxRecognitionThreshold:value})
  }
  function commitFaceCount(raw:string){
    const value=normalizeFaceNumber('minRecognitionCount',raw,faceSettingsRef.current.minRecognitionCount)
    setFaceThresholdDrafts(previous=>({...previous,count:String(value)}))
    updateFaceSettings({minRecognitionCount:value})
  }
  function resetFaceThresholds(){
    const defaults={
      minDetectionThreshold:DEFAULT_FACE_SETTINGS.minDetectionThreshold,
      maxRecognitionThreshold:DEFAULT_FACE_SETTINGS.maxRecognitionThreshold,
      minRecognitionCount:DEFAULT_FACE_SETTINGS.minRecognitionCount
    }
    setFaceThresholdDrafts({detection:String(defaults.minDetectionThreshold),recognition:String(defaults.maxRecognitionThreshold),count:String(defaults.minRecognitionCount)})
    updateFaceSettings(defaults)
  }
  // Capture the connection before closing: unmount cleanup must never close it twice.
  async function releaseConnection(){
    const session=db.current
    db.current=null
    if(session)await session.close()
  }
  async function closePlugin(){
    if(closing.current)return
    closing.current=true
    setIsClosing(true)
    abort.current?.abort()
    try{
      // Wait for outstanding SQL work before closing the host bridge.
      await dbQueue.current
      await releaseConnection()
      await (context?.invocation?pixcall.window.close():pixcall.plugin.unload())
    }catch(e){
      closing.current=false
      setIsClosing(false)
      setMessage(t('closeFailed')+' '+errorText(e))
    }
  }
  const timeFiltered=useMemo(()=>filterByTime(entries,rows,timeRange),[entries,rows,timeRange])
  const personEntryIds=useMemo(()=>new Set(personFilter?getPersonEntryIds(scopedFaces,personFilter):[]),[scopedFaces,personFilter])
  const visible=useMemo(()=>{
    const filtered=filterEntries(timeFiltered,rows,filters)
    return personFilter?filtered.filter(e=>personEntryIds.has(e.id)):filtered
  },[timeFiltered,rows,filters,personFilter,personEntryIds])
  const facets=useMemo(()=>buildFacets(timeFiltered,rows,filters),[timeFiltered,rows,filters])
  const timelineEntries=useMemo(()=>{
    const filtered=filterEntries(entries,rows,filters)
    return personFilter?filtered.filter(e=>personEntryIds.has(e.id)):filtered
  },[entries,rows,filters,personFilter,personEntryIds])
  const activeFilters=hasActiveFilters(filters)||!!timeRange||!!personFilter
  const metadataPending=useMemo(()=>entries.filter(e=>/\.jpe?g$/i.test(e.name)||e.contentType==='image/jpeg').filter(e=>Number(rows[e.id]?.metadata_scanned)!==1).length,[entries,rows])
  const toggleFacet=(dimension:FilterDimension,value:string,checked:boolean)=>{
    if(dimension==='years')setTimeRange(null)
    setFilters(previous=>toggleFilter(previous,dimension,value,checked))
  }
  const clearFilters=()=>{setFilters(EMPTY_FILTERS);setTimeRange(null);setPersonFilter(null)}
  const toggleTimeline=(enabled:boolean)=>{setTimelineEnabled(enabled);if(!enabled)setTimeRange(null)}
  const points=useMemo(()=>context?visible.flatMap(e=>{const pos=coordinates(rows[e.id]);return pos?[{id:e.id,name:e.name,lat:pos[0],lng:pos[1],thumb:urls(context,e).thumb,date:rows[e.id]?.taken_at||e.creation||e.modification||e.createdAt}]:[]}):[],[context,visible,rows])
  const locatableIds=useMemo(()=>new Set(points.map(point=>point.id)),[points])
  useEffect(()=>{
    const allowed=new Map(points.map(point=>[point.id,point]))
    setCluster(previous=>{
      if(!previous)return previous
      const next=previous.map(item=>allowed.get(item.id)).filter((item):item is Point=>!!item)
      if(!next.length)return null
      if(next.length===previous.length&&next.every((item,index)=>item===previous[index]))return previous
      return next
    })
    if(selected&&!visible.some(entry=>entry.id===selected))setSelected('')
  },[points,visible,selected])
  async function ensureLibrary(){if(!context||!sameLibrary(context,await pixcall.getContext()))throw new Error(t('libraryChanged'))}
  async function readCache(connection:Db,list:Entry[]){
    const cache=await loadRows(connection,list)
    for(const e of list){const r=cache[e.id];if(r&&r.fingerprint!==fingerprint(e)){r.lat=null;r.lng=null;r.status='pending';r.camera_make='';r.camera_model='';r.lens_model='';r.taken_at='';r.metadata_scanned=0}}
    return cache
  }
  // Missing database or missing authorization both need an explicit user action.
  function markNeed(error:unknown){
    if(error instanceof DatabaseError){
      if(error.code==='needBootstrap')setNeedBootstrap(true)
      if(error.code==='needAuth')setConnected(false)
    }
    return error
  }
  async function openSession(ctx:PluginContext){
    try{return await connect(ctx)}catch(e){throw markNeed(e)}
  }
  // The host allows at most 5 SQLite connections and handles die with the window:
  // serialize operations and close immediately after each read/write group.
  async function withDatabase<T>(work:(connection:Db)=>Promise<T>):Promise<T>{
    const previous=dbQueue.current
    let unlock!:()=>void
    dbQueue.current=new Promise<void>(resolve=>{unlock=resolve})
    await previous
    try{
      if(closing.current||!context)throw new Error(t('hostRequired'))
      await ensureLibrary()
      const session=await openSession(context)
      db.current=session.connection
      if(closing.current){await releaseConnection();throw new Error(t('cancelled'))}
      try{return await work(session.connection)}
      finally{await releaseConnection()}
    }finally{unlock()}
  }
  useEffect(()=>{
    let disposed=false,foldersReady=false
    const media=matchMedia('(prefers-color-scheme: dark)');let mode='system'
    function theme(){document.documentElement.classList.toggle('dark',mode==='dark'||(mode==='system'&&media.matches))}
    media.addEventListener('change',theme)
    // Native window close and refresh do not guarantee React unmount has a live bridge.
    // Close as early as possible on pagehide; the explicit in-app X awaits it.
    const releaseOnPageHide=()=>{closing.current=true;abort.current?.abort();void releaseConnection().catch(()=>{})}
    window.addEventListener('pagehide',releaseOnPageHide)
    const unsubscribe=pixcall.preferences.onDidChange(event=>{if(event.key==='colorMode'){mode=event.value;theme()}if(event.key==='locale'){setLocale(event.value);renderLocale(n=>n+1)}})
    void(async()=>{
      let timeout:ReturnType<typeof setTimeout>|undefined
      try{
        const ctx=await Promise.race([pixcall.getContext(),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error(t('hostRequired'))),8000)})]);clearTimeout(timeout)
        if(!ctx)throw new Error(t('hostRequired'));if(disposed)return
        setLocale(ctx.preferences.locale);mode=ctx.preferences.colorMode;theme();setContext(ctx)
        const available=await listFolders()
        if(disposed)return
        // Store only the folder ID; it is scoped to the current library.
        const lastId=await pixcall.storage.get(lastFolderStorageKey(ctx)).catch(()=>null)
        if(disposed)return
        setFolders(available)
        if(lastId&&available.some(folder=>folder.id===lastId))setSavedFolder(lastId)
        // Folder metadata and the coordinate database are independent.
        setBusy(false);foldersReady=true
        const token=++connectionEpoch.current
        setDbChecking(true)
        // A directory handle never survives the window, so only probe again when
        // this session already authorized the active library.
        if(isAuthorized(ctx)){
          try{
            const session=await connect(ctx)
            await session.connection.close()
            if(!disposed&&!closing.current&&token===connectionEpoch.current){setConnected(true);setDbError('');setNeedBootstrap(false)}
          }catch(e){
            if(!disposed&&token===connectionEpoch.current){markNeed(e);setDbError(dbErrorText(e))}
          }
        }else if(!disposed&&token===connectionEpoch.current){
          setDbError(t('authorizationNeeded'))
        }
        if(!disposed&&token===connectionEpoch.current)setDbChecking(false)
      }catch(e){if(!disposed)setMessage(errorText(e))}finally{clearTimeout(timeout);if(!disposed&&!foldersReady)setBusy(false)}
    })()
    return()=>{disposed=true;closeImagePreview();connectionEpoch.current++;abort.current?.abort();unsubscribe();media.removeEventListener('change',theme);window.removeEventListener('pagehide',releaseOnPageHide);void releaseConnection().catch(()=>{})}
  },[])
  async function authorizeLibrary(){
    if(!context||closing.current||authorizing||connected||dbChecking)return
    connectionEpoch.current++
    setAuthorizing(true);setDbError('');setMessage('')
    let incoming:Db|null=null
    try{
      await ensureLibrary()
      await authorize(context)
      await ensureLibrary()
      const session=await connect(context)
      incoming=session.connection
      if(closing.current)return
      const cache=await readCache(incoming,entriesRef.current)
      await ensureLibrary()
      await incoming.close()
      incoming=null
      if(closing.current)return
      setRows(previous=>({...previous,...cache}))
      setConnected(true);setDbError('');setNeedBootstrap(false)
    }catch(e){
      markNeed(e)
      // Cancelling the native dialog is not an error worth shouting about.
      if(!(e instanceof DatabaseError&&e.code==='cancelled'))setDbError(dbErrorText(e))
      else setMessage(dbErrorText(e))
    }
    finally{await incoming?.close().catch(()=>{});setAuthorizing(false)}
  }
  // Only needed once per library: the host cannot create the file by itself.
  async function createDatabase(){
    if(!context||closing.current||authorizing)return
    setAuthorizing(true);setDbError('');setMessage('')
    try{
      await ensureLibrary()
      await bootstrap(context)
      await ensureLibrary()
      setNeedBootstrap(false)
      const session=await connect(context)
      const cache=await readCache(session.connection,entriesRef.current).finally(()=>session.connection.close())
      if(closing.current)return
      setRows(previous=>({...previous,...cache}))
      setConnected(true);setDbError('');setMessage(t('bootstrapDone'))
    }catch(e){
      if(!(e instanceof DatabaseError&&e.code==='cancelled'))setDbError(dbErrorText(e))
      else setMessage(dbErrorText(e))
    }
    finally{setAuthorizing(false)}
  }
  // Saved folder selection is restored once, without triggering an EXIF scan.
  useEffect(()=>{
    if(!context||!savedFolder||!folders.length||restoredFolder.current)return
    restoredFolder.current=true
    void loadFolder(savedFolder)
  },[context,savedFolder,folders])
  // Handle the race between opening SQLite and finishing the folder metadata read.
  // If either operation completes second, the saved coordinates still become visible.
  useEffect(()=>{
    if(!connected||!entries.length||scanning)return
    let cancelled=false
    void withDatabase(connection=>readCache(connection,entries)).then(cache=>{
      if(!cancelled){setRows(previous=>({...previous,...cache}));setRowsReady(true)}
    }).catch(e=>{if(!cancelled)setMessage(errorText(e))})
    return()=>{cancelled=true}
  },[connected,entries,folderId,scanning])
  useEffect(()=>{
    if(activeView!=='explore'||!connected||!entries.length){setPlacesLoading(false);return}
    const controller=new AbortController(),signal=controller.signal
    const cells=new Map<string,{lat:number;lng:number}>()
    for(const entry of entries){
      const point=coordinates(rows[entry.id])
      if(point)cells.set(placeCellKey(point[0],point[1]),{lat:point[0],lng:point[1]})
    }
    if(!cells.size){setPlaceRecords({});setPlacesLoading(false);return}
    setPlacesLoading(true)
    void (async()=>{
      const cached=await withDatabase(connection=>connection.places.list([...cells.keys()]))
      if(signal.aborted)return
      setPlaceRecords(cached)
      const generated=await lookupMissingPlaces(cells,cached,{
        enabled:mapSource==='amap'&&reverseGeocodingEnabled&&!!placeKey.trim(),
        lookup:(lat,lng)=>reversePlace(lat,lng,placeKey),
        signal,
        onError:error=>console.warn('[MoPhotos] place reverse geocode failed',error)
      })
      if(signal.aborted||!generated.length)return
      await withDatabase(async connection=>{
        for(const item of generated){
          if(signal.aborted)return
          await connection.places.save(item)
        }
      })
      if(!signal.aborted)setPlaceRecords(previous=>({...previous,...Object.fromEntries(generated.map(item=>[item.cell_key,item]))}))
    })().catch(error=>{if(!signal.aborted)console.warn('[MoPhotos] place cache failed',error)}).finally(()=>{if(!signal.aborted)setPlacesLoading(false)})
    return()=>controller.abort()
  },[activeView,connected,entries,rows,reverseGeocodingEnabled,placeKey,mapSource])

  // Incremental auto-scan: after a folder's cached data is loaded, scan
  // only new/changed photos. Coordinates first, then faces (only when
  // face recognition is enabled) with automatic regrouping afterwards.
  useEffect(()=>{
    if(!autoScan||!connected||!rowsReady||!entries.length||scanning||busy||faceRunning||folderBusy)return
    const timer=setTimeout(()=>{
      const pendingGeo=entries.filter(entry=>!fresh(entry,rows[entry.id])||((entry.contentType==='image/jpeg'||/\.jpe?g$/i.test(entry.name))&&Number(rows[entry.id]?.metadata_scanned)!==1))
      if(pendingGeo.length){
        const key=folderId+':'+pendingGeo.map(entry=>entry.id).join(',')
        if(autoGeoKey.current!==key){autoGeoKey.current=key;void scanSelection()}
        return
      }
      if(faceSettingsReady&&faceSettings.enabled){
        const modelKey=faceModelKey(faceSettings.model,faceSettings.minDetectionThreshold)
        const pendingFace=entries.filter(entry=>!faceIsFresh(faceScans[entry.id],fingerprint(entry),modelKey))
        if(pendingFace.length){
          const key=folderId+':'+modelKey+':'+pendingFace.map(entry=>entry.id).join(',')
          if(autoFaceKey.current!==key){autoFaceKey.current=key;void scanFaces(true)}
        }
      }
    },800)
    return()=>clearTimeout(timer)
  },[autoScan,connected,rowsReady,entries,rows,faceScans,scanning,busy,faceRunning,folderBusy,faceSettings.enabled,faceSettingsReady,faceSettings.model,faceSettings.minDetectionThreshold,folderId])
  function changeAutoScan(enabled:boolean){
    setAutoScan(enabled)
    autoGeoKey.current='';autoFaceKey.current=''
    void pixcall.storage.set(AUTO_SCAN_STORAGE,String(enabled)).catch(error=>setMessage(errorText(error)))
  }
  async function loadFolder(id:string){
    if(closing.current||!context||scanning||faceRunning||(busy&&!!db.current))return
    abort.current?.abort()
    const controller=new AbortController()
    abort.current=controller
    setFolderId(id);setEntries([]);setRows({});setRowsReady(false);autoGeoKey.current='';autoFaceKey.current='';setPlaceRecords({});setFaceScans({});setSelected('');setPersonFilter(null);setCluster(null);setListOpen(false);setPlaceResults([]);setFilters(EMPTY_FILTERS);setTimeRange(null);setMessage('');setProgress(0)
    if(!id){abort.current=null;setFolderBusy(false);return}
    setFolderBusy(true)
    try{
      await ensureLibrary()
      const list=await folderImages(context,folders,id,controller.signal)
      // The visible list is independent of SQLite; the connected effect reads cached GPS.
      controller.signal.throwIfAborted();await ensureLibrary();controller.signal.throwIfAborted()
      setEntries(list);setRows({});setSelected('')
      // Do not change the last saved folder if the request was cancelled or stale.
      await pixcall.storage.set(lastFolderStorageKey(context),id).catch(()=>{})
    }catch(e){
      if(abort.current===controller)setMessage(controller.signal.aborted?t('cancelled'):errorText(e))
    }finally{
      if(abort.current===controller){abort.current=null;setFolderBusy(false)}
    }
  }
  async function scanSelection(force=false){
    if(!context||!connected||scanning||faceRunning)return
    setBusy(true);setScanning(true);setMessage('');setProgress(0);const controller=new AbortController();abort.current=controller
    try{
      await ensureLibrary()
      await withDatabase(async connection=>{
      // Fetching originals and parsing EXIF is the slow part, so run a
      // small pool of workers; database writes stay serialized through
      // a promise queue to avoid concurrent writes on one connection.
      let next=0,completed=0
      let saveQueue:Promise<unknown>=Promise.resolve()
      const worker=async()=>{
        while(next<entries.length){
          controller.signal.throwIfAborted();await ensureLibrary()
          const entry=entries[next++]
          if(force||!fresh(entry,rows[entry.id])||((entry.contentType==='image/jpeg'||/\.jpe?g$/i.test(entry.name))&&Number(rows[entry.id]?.metadata_scanned)!==1)){
            const row=await scan(context,entry,controller.signal)
            controller.signal.throwIfAborted();await ensureLibrary()
            const saving=saveQueue.then(async()=>{
              const saved=await saveScan(connection,row)
              setRows(previous=>({...previous,[entry.id]:{manual_lat:previous[entry.id]?.manual_lat??null,manual_lng:previous[entry.id]?.manual_lng??null,...saved}}))
            })
            saveQueue=saving.catch(()=>{})
            await saving
          }
          completed++
          setProgress(Math.round(completed/entries.length*100))
        }
      }
      await Promise.all(Array.from({length:Math.min(6,entries.length)},worker))
      })
      // Run garbage collection ONLY after a successful complete EXIF scan.
      // A selected folder is NOT a deletion authority: enumerate all library
      // resources, check missing IDs against getByIds (including trash), then
      // delete only confirmed permanently absent records.
      let cleaned=0,cleanupWarning=''
      try{
        const tracked=await withDatabase(connection=>connection.listTrackedIds())
        if(tracked.length){
          const decision=await findPermanentlyMissingIds(
            tracked,
            {list:options=>pixcall.entries.list(options),getByIds:ids=>pixcall.entries.getByIds(ids)},
            ()=>ensureLibrary(),
            controller.signal
          )
          controller.signal.throwIfAborted()
          if(decision.deletable.length){
            await ensureLibrary()
            cleaned=await withDatabase(connection=>connection.deletePermanentlyMissing(decision.deletable))
            try{await clearCachedAvatars(context.library.path,new Set(decision.deletable))}
            catch(error){cleanupWarning=' · '+t('facePreviewClearFailed')+' '+errorText(error)}
          }
        }
      }catch(error){
        if(controller.signal.aborted)throw error
        cleanupWarning=' · '+t('cleanupSkipped')+': '+errorText(error)
      }
      setMessage(t('scanDone')+(cleaned?' · '+t('cleanupRemoved').replace('{count}',String(cleaned)):'')+cleanupWarning)
    }catch(e){setMessage(controller.signal.aborted?t('cancelled'):errorText(e))}finally{abort.current=null;setScanning(false);setBusy(false)}
  }
  async function refreshFaceData(){
    if(!connected||!context||closing.current)return
    await ensureLibrary()
    const result=await withDatabase(async connection=>{
      const faces=await connection.faces.listFaces()
      const people=await connection.faces.listPeople()
      const scans=await connection.faces.readScans(entriesRef.current.map(entry=>entry.id))
      return {faces,people,scans}
    })
    if(closing.current)return
    setFaceRecords(result.faces);setFacePeople(result.people);setFaceScans(result.scans)
  }
  useEffect(()=>{
    if(!faceSettingsReady||(!facesOpen&&!faceSettings.enabled)||!connected||faceRunning)return
    void refreshFaceData().catch(error=>setFaceStatus(errorText(error)))
  },[facesOpen,connected,folderId,entries,activeView,faceSettings.enabled,faceSettingsReady])
  async function scanFaces(autoGroupAfter=false){
    if(!faceSettingsReady||!faceSettings.enabled||!context||!connected||busy||faceRunning||!entries.length)return
    const settings=faceSettingsRef.current,modelKey=faceModelKey(settings.model,settings.minDetectionThreshold)
    const list=[...entries],controller=new AbortController()
    abort.current=controller
    setBusy(true);setFaceRunning(true);setFaceStatus(t('faceLoadingModels'));setFaceCompleted(0)
    let analyzed=0,detected=0,failed=0
    try{
      await ensureLibrary()
      if(faceModelDownload?.model!==settings.model||faceModelDownload.status!=='ready'){
        await downloadFaceModel(settings.model,settings.downloadSource,progress=>setFaceModelDownload({model:settings.model,status:'downloading',progress}),controller.signal)
        setFaceModelDownload({model:settings.model,status:'ready'})
      }
      // No photo or database records are touched unless model loading succeeds.
      const {backend}=await loadFaceModels(settings.model)
      setFaceStatus(backend)
      await withDatabase(async conn=>{
      const cache=await conn.faces.readScans(list.map(entry=>entry.id))
      // Pipeline: a few workers fetch/decode/infer concurrently so the
      // backend is not idle between photos; DB writes stay serialized.
      let next=0,completed=0
      let saveQueue:Promise<unknown>=Promise.resolve()
      const save=(entryId:string,stamp:string,result:Parameters<typeof conn.faces.saveScan>[3],error?:string)=>{
        const saving=saveQueue.then(()=>conn.faces.saveScan(entryId,stamp,modelKey,result,error))
        saveQueue=saving.catch(()=>{})
        return saving
      }
      const worker=async()=>{
        while(next<list.length){
          controller.signal.throwIfAborted()
          await ensureLibrary()
          const entry=list[next++],stamp=fingerprint(entry)
          if(!faceIsFresh(cache[entry.id],stamp,modelKey)){
            const source=urls(context,entry).original
            try{
              if(!source)throw new Error(t('noOriginal'))
              if(entry.size>64*1024*1024)throw new Error(t('tooLarge'))
              const response=await fetch(source,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])})
              if(!response.ok)throw new Error(t('readFailed')+' HTTP '+response.status)
              const blob=await response.blob()
              controller.signal.throwIfAborted()
              if(blob.size>64*1024*1024)throw new Error(t('tooLarge'))
              const result=await processFaceImage(blob,controller.signal,settings.model,settings.minDetectionThreshold)
              controller.signal.throwIfAborted()
              await save(entry.id,stamp,result)
              analyzed++;detected+=result.length
            }catch(error){
              if(controller.signal.aborted)throw error
              failed++
              await save(entry.id,stamp,[],errorText(error))
            }
          }
          completed++
          setFaceCompleted(completed)
        }
      }
      await Promise.all(Array.from({length:Math.min(3,list.length)},worker))
      })
      if(autoGroupAfter&&analyzed>0){
        await withDatabase(conn=>conn.faces.regroup(settings.maxRecognitionThreshold,settings.minRecognitionCount))
      }
      await refreshFaceData()
      setFaceStatus(backend+' · '+t('faceScanResult').replace('{photos}',String(analyzed))
        .replace('{faces}',String(detected)).replace('{failed}',String(failed)))
    }catch(error){
      setFaceStatus(controller.signal.aborted?t('cancelled'):errorText(error))
    }finally{
      if(abort.current===controller)abort.current=null
      setFaceRunning(false);setBusy(false)
      if(!faceSettingsRef.current.enabled)void releaseFaceModels()
    }
  }
  async function autoGroupFaces(){
    if(!faceSettingsReady||!faceSettingsRef.current.enabled||!connected||busy||faceRunning)return
    setBusy(true);setFaceStatus('')
    try{
      await ensureLibrary()
      const settings=faceSettingsRef.current
      const count=await withDatabase(conn=>conn.faces.regroup(settings.maxRecognitionThreshold,settings.minRecognitionCount))
      await refreshFaceData()
      setFaceStatus(t('faceGrouped').replace('{count}',String(count)))
    }catch(error){setFaceStatus(errorText(error))}
    finally{setBusy(false)}
  }
  async function mergeFacePeople(destination:string,sources:string[]):Promise<boolean>{
    if(!connected||busy||!sources.length)return false
    const target=facePeople.find(person=>person.person_id===destination)
    const message=t('faceMergeConfirm').replace('{count}',String(sources.length))
      .replace('{name}',target?.name||t('faceUnnamed'))
    try{
      const answer=await pixcall.window.showMessageBox({
        title:t('faceMerge'),message,type:'warning',
        buttons:[t('cancel'),t('faceMergeSelected')],defaultId:0,cancelId:0
      })
      if(answer.response!==1)return false
      await ensureLibrary()
      setBusy(true)
      await withDatabase(conn=>conn.faces.mergePeopleMany(destination,sources))
      setPersonFilter(previous=>sources.includes(previous??'')?destination:previous)
      await refreshFaceData()
      setFaceStatus(t('faceMergeDone'))
      return true
    }catch(error){setFaceStatus(errorText(error));return false}
    finally{setBusy(false)}
  }
  async function clearFaceData(){
    if(!context||!connected||busy||closing.current)return
    setBusy(true)
    try{
      const answer=await pixcall.window.showMessageBox({
        title:t('faceClearAll'),message:t('faceClearConfirm'),type:'warning',
        buttons:[t('cancel'),t('faceClearAll')],defaultId:0,cancelId:0
      })
      if(answer.response!==1)return
      await withDatabase(connection=>connection.faces.clearAll())
      setFaceRecords([]);setFacePeople([]);setFaceScans({});setPersonFilter(null)
      try{
        await clearCachedAvatars(context.library.path)
        setFaceStatus(t('faceClearDone'));setMessage(t('faceClearDone'))
      }catch(error){
        const message=t('facePreviewClearFailed')+' '+errorText(error)
        setFaceStatus(message);setMessage(message)
      }
    }catch(error){
      const message=errorText(error)
      setFaceStatus(message);setMessage(message)
    }finally{setBusy(false)}
  }
  async function renameFacePerson(personId:string,name:string){
    if(!connected||busy)return
    try{
      await withDatabase(conn=>conn.faces.renamePerson(personId,name))
      await refreshFaceData()
    }catch(error){setFaceStatus(errorText(error))}
  }
  useEffect(()=>{
    void Promise.all([
      pixcall.storage.get(AMAP_KEY_STORAGE).catch(()=>null),
      pixcall.storage.get(AMAP_SECURITY_STORAGE).catch(()=>null),
      pixcall.storage.get(AMAP_WEB_SERVICE_KEY_STORAGE).catch(()=>null),
      pixcall.storage.get(REVERSE_GEOCODE_STORAGE).catch(()=>null),
      pixcall.storage.get(MAP_SOURCE_STORAGE).catch(()=>null),
      pixcall.storage.get(AUTO_SCAN_STORAGE).catch(()=>null)
    ]).then(([key,security,webServiceKey,reverseEnabled,source,auto])=>{
      if(auto==='false')setAutoScan(false)
      if(source==='osm'||source==='amap')setMapSource(source)
      if(key){setAmapKey(key);setKeyDraft(key)}
      if(security){setAmapSecurity(security);setSecretDraft(security)}
      if(webServiceKey)setAmapWebServiceKey(webServiceKey)
      setReverseGeocodingEnabled(reverseGeocodingOptedIn(reverseEnabled))
    })
  },[])
  // Transient feedback should not pile up in the corner like a log panel.
  useEffect(()=>{
    if(!message||scanning)return
    const timer=setTimeout(()=>setMessage(''),4500)
    return()=>clearTimeout(timer)
  },[message,scanning])
  function changeReverseGeocoding(enabled:boolean){
    setReverseGeocodingEnabled(enabled)
    if(!enabled){setPanelAddress('');setPanelAddressLoading(false)}
    void pixcall.storage.set(REVERSE_GEOCODE_STORAGE,String(enabled)).catch(error=>setMessage(errorText(error)))
  }
  function changeMapSource(source:'amap'|'osm'){
    setMapSource(source)
    void pixcall.storage.set(MAP_SOURCE_STORAGE,source).catch(error=>setMessage(errorText(error)))
  }
  function commitAmapDrafts(){
    if(keyDraft.trim()&&(keyDraft.trim()!==amapKey||secretDraft.trim()!==amapSecurity))void saveAmapKey(true)
  }
  async function saveAmapKey(silent=false){
    const value=keyDraft.trim()
    if(!value){setMessage(t('amapKeyRequired'));return}
    try{
      await pixcall.storage.set(AMAP_KEY_STORAGE,value)
      // JS API 2.0 refuses to render without the matching security code.
      if(secretDraft.trim())await pixcall.storage.set(AMAP_SECURITY_STORAGE,secretDraft.trim())
      else await pixcall.storage.delete(AMAP_SECURITY_STORAGE).catch(()=>{})
      setAmapKey(value);setAmapSecurity(secretDraft.trim())
      if(!silent)setMessage(t('amapKeySaved'))
    }catch(e){setMessage(errorText(e))}
  }
  const entryById=useMemo(()=>new Map(entries.map(entry=>[entry.id,entry])),[entries])
  const clusterEntries=useMemo(()=>cluster?.map(item=>entryById.get(item.id)).filter((item):item is Entry=>!!item)??[],[cluster,entryById])
  const clusterTitle=t(clusterEntries.length===1?'mapItem':'mapItems').replace('{count}',String(clusterEntries.length))
  const clusterEntriesKey=useMemo(()=>clusterEntries.map(entry=>entry.id).join('|'),[clusterEntries])
  const addressTarget=useMemo(()=>{
    if(selected&&(!cluster||cluster.some(item=>item.id===selected))){
      const point=points.find(item=>item.id===selected)
      if(point)return {lat:point.lat,lng:point.lng,key:'photo:'+point.id}
    }
    if(cluster?.length){
      const lat=cluster.reduce((sum,item)=>sum+item.lat,0)/cluster.length
      const lng=cluster.reduce((sum,item)=>sum+item.lng,0)/cluster.length
      return {lat,lng,key:'cluster:'+cluster.map(item=>item.id).join('|')}
    }
    return null
  },[selected,cluster,points])
  useEffect(()=>{
    let cancelled=false
    if(!listOpen||!addressTarget||mapSource!=='amap'||!reverseGeocodingEnabled){setPanelAddress('');setPanelAddressLoading(false);return}
    if(!placeKey.trim()){setPanelAddress(t('addressNeedWebKey'));setPanelAddressLoading(false);return}
    setPanelAddress('')
    setPanelAddressLoading(true)
    void reverseAddress(addressTarget.lat,addressTarget.lng,placeKey)
      .then(value=>{if(!cancelled)setPanelAddress(value||t('addressUnavailable'))})
      .catch(error=>{
        console.warn('[MoPhotos] reverse geocode failed',error)
        if(!cancelled)setPanelAddress(t('addressUnavailable'))
      })
      .finally(()=>{if(!cancelled)setPanelAddressLoading(false)})
    return()=>{cancelled=true}
  },[listOpen,addressTarget,placeKey,reverseGeocodingEnabled,mapSource])
  const panelAddressLabel=panelAddressLoading?t('addressLoading'):panelAddress
  function focusPhoto(id:string){
    setSelected(id)
    setMapFocus(current=>({id,nonce:current.nonce+1}))
  }
  async function searchMapPlaces(keyword:string){
    const text=keyword.trim()
    if(text.length<2||!placeKey.trim()){setPlaceResults([]);return}
    setPlaceSearching(true)
    try{setPlaceResults(await searchPlaces(text,placeKey))}
    catch(error){console.warn('[MoPhotos] place search failed',error);setPlaceResults([])}
    finally{setPlaceSearching(false)}
  }
  function gotoMapPlace(place:PlaceSearchResult){
    setSelected('');setCluster(null);setListOpen(false);setPlaceResults([])
    setPlaceFocus(current=>({lat:place.lat,lng:place.lng,nonce:current.nonce+1}))
  }
  function previewPhotos(ids:string[],selectedId:string){
    if(!context)return
    const photos=ids.map(id=>entryById.get(id)).filter((item):item is Entry=>!!item)
    if(!openPhotoPreview(context,photos,selectedId))setMessage(t('previewUnavailable'))
  }
  const dbLabel=connected?t('dbChipConnected'):dbChecking?t('dbRestoring'):authorizing?t('dbAuthorizing'):needBootstrap?t('dbChipMissing'):t('dbChipNeeded')
  const needsAuthorizationPrompt=!!context&&!connected&&!dbChecking&&!needBootstrap
  const showAuthorizationPrompt=needsAuthorizationPrompt&&!settingsOpen&&!facesOpen
  const toast=message||(!connected&&!needsAuthorizationPrompt?dbError:'')
  const scanned=Math.round(progress/100*(entries.length||0))
  const openSettings=()=>{setSettingsOpen(true);setFacesOpen(false);setListOpen(false)}
  const openPeople=()=>{setFacesOpen(true);setSettingsOpen(false);setListOpen(false)}
  useEffect(()=>{
    if(!settingsOpen&&!facesOpen)return
    function onEscape(event:KeyboardEvent){
      if(event.key!=='Escape'||document.querySelector('#mophotos-folder-tree'))return
      if(settingsOpen)setSettingsOpen(false)
      else if(facesOpen)setFacesOpen(false)
    }
    document.addEventListener('keydown',onEscape)
    return()=>document.removeEventListener('keydown',onEscape)
  },[settingsOpen,facesOpen])

  return <main className="h-dvh w-full flex flex-col overflow-hidden bg-background text-foreground">
    <header className="app-drag flex h-11 shrink-0 items-center gap-2 border-b border-divider px-3">
      <img src="./icons/icon.png" alt="" className="size-6 shrink-0 rounded-md object-contain"/><span className="flex-1 truncate text-xs font-medium text-default-600">{t('title')}</span>
      <ActionTooltip label={t('close')}><Button size="sm" isIconOnly variant="light" className="app-no-drag" aria-label={t('close')} isLoading={isClosing} isDisabled={dbChecking||authorizing||isClosing} onPress={()=>void closePlugin()}><X size={16}/></Button></ActionTooltip>
    </header>
    <div className="relative flex min-h-0 flex-1">
      <Sidebar view={activeView} connected={connected}
        onOpenSettings={openSettings} onNavigate={page=>{
        setActiveView(page)
        setFacesOpen(false)
        setListOpen(false)
        setSettingsOpen(false)
      }}/>
      <section className="relative min-h-0 min-w-0 flex-1">
        {showAuthorizationPrompt&&<div className="absolute inset-0 z-[1500] flex items-center justify-center bg-background/45 p-6 backdrop-blur-[1px]">
          <div className="w-[min(360px,calc(100%-32px))] rounded-2xl border border-divider bg-content1 p-5 text-center shadow-2xl">
            <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-primary/10 text-primary"><FolderOpen size={21}/></div>
            <h2 className="text-base font-semibold text-default-800">{t('authPromptTitle')}</h2>
            <p className="mt-1.5 text-xs leading-5 text-default-500">{t('authPromptHint')}</p>
            {!!dbError&&dbError!==t('authorizationNeeded')&&<p role="alert" className="mt-2 text-xs leading-5 text-danger">{dbError}</p>}
            <Button color="primary" className="mt-4" startContent={!authorizing?<FolderOpen size={15}/>:undefined}
              isLoading={authorizing} isDisabled={!context||authorizing||dbChecking||isClosing} onPress={()=>void authorizeLibrary()}>
              {t('authorizeAction')}
            </Button>
          </div>
        </div>}
        {activeView==='photos'&&<PhotosPage context={context} entries={entries} rows={rows} scopeId={folderId}
          loading={folderBusy} scopeSelected={!!folderId}
          onRefresh={()=>{if(folderId)void loadFolder(folderId)}}/>}
        {activeView==='explore'&&<ExplorePage context={context} entries={entries} rows={rows} places={placeRecords} placesLoading={placesLoading} people={scopedPeople} faceRecognitionEnabled={faceSettingsReady&&faceSettings.enabled}
          faces={scopedFaces} covers={scopedCovers} connected={connected}
          onOpenMap={personId=>{setPersonFilter(personId??null);setActiveView('map');setFacesOpen(false)}}
          onManageFaces={openPeople}/>}
        <div className={activeView==='map'?'absolute inset-0':'hidden'}>
      <PhotoMap points={points} selected={selected} focusRequest={mapFocus} placeFocus={placeFocus} onSelect={id=>focusPhoto(id)} onCluster={items=>{if(items.length>1)setSelected('');setCluster(items);setListOpen(true)}} credential={{key:amapKey,security:amapSecurity}} source={mapSource}/>

      {/* Place search + photo filters. Coordinate scanning lives in Settings. */}
      <div className="absolute left-3 top-3 z-[1050]">
        <MapFilterToolbar facets={facets} filters={filters} disabled={!entries.length}
          placeSearchEnabled={mapSource==='amap'&&!!placeKey.trim()} placeSearching={placeSearching} placeResults={placeResults}
          onPlaceSearch={searchMapPlaces} onPlaceSelect={gotoMapPlace}
          timelineEnabled={timelineEnabled} timelineActive={!!timeRange} onTimelineEnabledChange={toggleTimeline}
          metadataPending={metadataPending} onToggle={toggleFacet} onClear={clearFilters}/>
      </div>

      <TimeTimeline enabled={timelineEnabled} entries={timelineEntries} rows={rows}
        range={timeRange} visibleCount={visible.length} onChange={setTimeRange}/>

      {/* 底部居中：扫描进度，形如 Eagle 版的「正在扫描 144 / 254」 */}
      {(scanning||folderBusy)&&<div role="status" className="absolute bottom-4 left-1/2 z-[1250] flex -translate-x-1/2 items-center gap-2 rounded-full bg-content1/95 px-4 py-2 text-xs shadow-lg ring-1 ring-black/5">
        <RefreshCw size={14} className="animate-spin text-default-400"/>
        <span>{scanning?`${t('scanning')} ${scanned} / ${entries.length}`:t('loadingFolder')}</span>
      </div>}

      {!!toast&&!scanning&&!folderBusy&&<div role="status" className="absolute bottom-4 left-1/2 z-[1250] flex max-w-[min(560px,calc(100%-32px))] -translate-x-1/2 items-center gap-2 rounded-full bg-content1/95 px-4 py-2 text-xs shadow-lg ring-1 ring-black/5">
        <span className="break-words">{toast}</span>
        <ActionTooltip label={t('close')}><Button size="sm" isIconOnly variant="light" className="size-6 min-w-6 rounded-full" aria-label={t('close')} onPress={()=>{setMessage('');setDbError('')}}><X size={12}/></Button></ActionTooltip>
      </div>}

      {!points.length&&<div className="pointer-events-none absolute inset-0 z-[1040] flex items-center justify-center p-6">
        <div className="max-w-[250px] rounded-xl bg-content1/95 px-4 py-3.5 text-center shadow-lg ring-1 ring-black/5">
          <MapPin className="mx-auto mb-1.5 text-primary" size={20}/>
          <p className="mb-1.5 text-sm font-medium">{t('emptyTitle')}</p>
          <p className="text-xs leading-5 text-default-500">{entries.length?(activeFilters?(visible.length?t('filterNoMapped'):t('filterNoMatch')):t('emptyHint')):t('selectionHint')}</p>
        </div>
      </div>}

      {listOpen&&cluster&&<aside aria-label={clusterTitle}
        className="absolute inset-y-0 right-0 z-[1100] flex w-[min(400px,calc(100%-32px))] min-h-0 flex-col overflow-hidden border-l border-divider bg-content1/95 shadow-2xl backdrop-blur-md">
        <div className="flex min-h-11 shrink-0 items-start justify-between gap-2 border-b border-divider px-3 py-2">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><ImageIcon size={17} className="shrink-0"/><span>{clusterTitle}</span></h2>
            {panelAddressLabel&&<p className="mt-0.5 truncate pl-[25px] text-xs font-normal text-default-400" title={panelAddressLabel}>{panelAddressLabel}</p>}
          </div>
          <ActionTooltip label={t('close')}><Button size="sm" isIconOnly variant="light" className="size-7 min-w-7 rounded-full" aria-label={t('close')} onPress={()=>{setCluster(null);setListOpen(false)}}><X size={16}/></Button></ActionTooltip>
        </div>
        {context&&<PhotoTimelineView mapRows entries={clusterEntries} rows={rows} context={context} resetKey={clusterEntriesKey} paddingX={10} contentClassName="pb-4 pl-2.5 pt-2"
          selectedId={selected} locatableIds={locatableIds}
          onPhotoClick={entry=>previewPhotos(clusterEntries.map(item=>item.id),entry.id)} onPhotoLocate={entry=>focusPhoto(entry.id)}/>} 
      </aside>}
    </div>

      {facesOpen&&<div className="fixed inset-0 z-[1550] flex items-center justify-center p-4">
        <button type="button" className="absolute inset-0 bg-black/40" aria-label={t('close')} onClick={()=>setFacesOpen(false)}/>
        <FacesPanel entries={entries} scans={faceScans} modelKey={faceModelKey(faceSettings.model,faceSettings.minDetectionThreshold)}
        faceRecognitionEnabled={faceSettingsReady&&faceSettings.enabled} people={scopedPeople} faces={scopedFaces}
        covers={scopedCovers} library={context?.library.path??''}
        sourceUrl={entry=>context?urls(context,entry):{thumb:'',original:''}}
        busy={busy||faceModelDownload?.status==='downloading'} scanning={faceRunning} completed={faceCompleted} status={faceStatus}
        filterId={personFilter} connected={connected} thumb={entry=>context?urls(context,entry).thumb:''}
        onClose={()=>setFacesOpen(false)} onScan={()=>void scanFaces()}
        onCancel={()=>abort.current?.abort()} onCluster={()=>void autoGroupFaces()}
        onReload={()=>void refreshFaceData().catch(error=>setFaceStatus(errorText(error)))}
        onFilter={id=>{setPersonFilter(id);if(id)setActiveView('map')}} onRename={(id,name)=>void renameFacePerson(id,name)}
        onMerge={mergeFacePeople}
        onPreview={entryId=>previewPhotos(entries.map(entry=>entry.id),entryId)}/>
      </div>}

      {settingsOpen&&<div className="fixed inset-0 z-[1550] flex items-center justify-center p-4">
        <button type="button" aria-label={t('close')} className="absolute inset-0 bg-black/40" onClick={()=>setSettingsOpen(false)}/>
        <div role="dialog" aria-modal="true" aria-label={t('settings')} className="relative z-10 flex h-[min(82vh,740px)] w-[min(720px,96vw)] flex-col overflow-hidden rounded-2xl border border-divider bg-content1 shadow-2xl">
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-divider px-5"><span className="text-sm font-medium">{t('settings')}</span><ActionTooltip label={t('close')}><Button size="sm" isIconOnly variant="light" aria-label={t('close')} onPress={()=>setSettingsOpen(false)}><X size={15}/></Button></ActionTooltip></div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
            <SettingsSection title={t('scopeFolderTitle')} first>
              <p className="text-xs leading-5 text-default-500">{t('scopeFolderHint')}</p>
              <FolderTreePicker folders={folders} selectedId={folderId}
                isDisabled={scanning||faceRunning||folderBusy}
                onSelect={id=>void loadFolder(id)}
                onRefresh={folderId?()=>void loadFolder(folderId):undefined}/>
              {folderBusy&&<Progress size="sm" isIndeterminate aria-label={t('loadingFolder')}/>}
              {!folderId&&<p className="text-xs text-warning-500">{t('selectScopeInSettings')}</p>}
              {!!folderId&&<p className="text-xs text-default-400">{t('scopeLoadedCount').replace('{count}',String(entries.length))}</p>}
              <div className="space-y-2 pt-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <h3 className="text-sm font-medium text-default-700">{t('autoScanTitle')}</h3>
                    <p className="text-xs leading-5 text-default-500">{t('autoScanHint')}</p>
                  </div>
                  <Switch size="sm" isSelected={autoScan} aria-label={t('autoScanTitle')} onValueChange={changeAutoScan}/>
                </div>
                <p className="text-xs leading-5 text-default-500">{t('scanSettingsHint')}</p>
                <div className="flex flex-wrap gap-2">
                  {abort.current
                    ?<Button size="sm" color="warning" variant="flat" onPress={()=>abort.current?.abort()}>{t('cancel')}</Button>
                    :<Button size="sm" variant="flat" startContent={!scanning?<ScanLine size={14}/>:undefined} isLoading={scanning} isDisabled={!connected||busy||folderBusy||!entries.length} onPress={()=>void scanSelection()}>{t('scan')}</Button>}
                  <Button size="sm" variant="flat" startContent={<RefreshCw size={14}/>} isDisabled={!connected||busy||folderBusy||!entries.length||scanning} onPress={()=>void scanSelection(true)}>{t('rescan')}</Button>
                </div>
                {scanning&&<div className="space-y-1">
                  <Progress size="sm" value={progress} aria-label={t('scanning')}/>
                  <p className="text-xs tabular-nums text-default-400">{scanned} / {entries.length}</p>
                </div>}
              </div>
            </SettingsSection>
            <SettingsSection title={t('sectionDatabase')}>
              <p className="flex items-center gap-1.5 text-xs text-default-600" title={context?databaseFilePath(context):''}><Database size={13}/><span className="truncate">{dbLabel}</span></p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="flat" startContent={!authorizing?<FolderOpen size={14}/>:undefined} isLoading={authorizing} isDisabled={!context||authorizing||dbChecking||scanning} onPress={()=>void authorizeLibrary()}>{t('authorizeAction')}</Button>
                {needBootstrap&&<Button size="sm" variant="flat" startContent={!authorizing?<Database size={14}/>:undefined} isLoading={authorizing} isDisabled={!context||authorizing||scanning} onPress={()=>void createDatabase()}>{t('bootstrapAction')}</Button>}
              </div>
            </SettingsSection>
            <SettingsSection title={t('sectionMap')}>
              <div className="w-full space-y-3">
                <div className="w-full space-y-1">
                  <p className="text-sm font-medium text-default-700">{t('mapSourceLabel')}</p>
                  <Select size="sm" aria-label={t('mapSourceLabel')} selectedKeys={[mapSource]}
                    onSelectionChange={keys=>{
                      const source=keys==='all'?'amap':String([...keys][0])
                      if(source==='amap'||source==='osm')changeMapSource(source)
                    }}>
                    <SelectItem key="amap">{t('mapSourceAmap')}</SelectItem>
                    <SelectItem key="osm">OpenStreetMap</SelectItem>
                  </Select>
                </div>
                {mapSource==='amap'&&<>
                <div className="w-full space-y-1">
                  <div className="flex w-full items-center justify-between">
                    <label htmlFor="amap-js-key" className="text-sm font-medium text-default-700">{t('amapKeyPlaceholder')}</label>
                    <Button type="button" size="sm" variant="light" className="h-6 min-w-0 px-1 text-xs text-primary" onPress={()=>void pixcall.shell.openExternal(AMAP_CONSOLE)}>{t('amapKeyGet')}</Button>
                  </div>
                  <Input id="amap-js-key" className="w-full" size="sm" type={showAmapKey?'text':'password'} aria-label={t('amapKeyPlaceholder')} value={keyDraft} onValueChange={setKeyDraft} onBlur={commitAmapDrafts} autoComplete="new-password"
                  endContent={<Button type="button" isIconOnly size="sm" variant="light" aria-label={t(showAmapKey?'hideSecret':'showSecret')} onPress={()=>setShowAmapKey(value=>!value)}>{showAmapKey?<EyeOff size={15}/>:<Eye size={15}/>}</Button>}/>
                </div>
                <div className="w-full space-y-1">
                  <label htmlFor="amap-security-key" className="text-sm font-medium text-default-700">{t('amapSecurityLabel')}</label>
                  <Input id="amap-security-key" className="w-full" size="sm" type={showAmapSecurity?'text':'password'} aria-label={t('amapSecurityLabel')} value={secretDraft} onValueChange={setSecretDraft} onBlur={commitAmapDrafts} autoComplete="new-password"
                    endContent={<Button type="button" isIconOnly size="sm" variant="light" aria-label={t(showAmapSecurity?'hideSecret':'showSecret')} onPress={()=>setShowAmapSecurity(value=>!value)}>{showAmapSecurity?<EyeOff size={15}/>:<Eye size={15}/>}</Button>}/>
                </div>
                <div className="w-full space-y-2 border-t border-divider pt-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="text-sm font-medium text-default-700">{t('reverseGeocodeTitle')}</h3>
                      <p className="text-xs leading-5 text-default-500">{t('reverseGeocodeHint')}</p>
                    </div>
                    <Switch size="sm" isSelected={reverseGeocodingEnabled} aria-label={t('reverseGeocodeTitle')} onValueChange={changeReverseGeocoding}/>
                  </div>
                </div>
                </>}
              </div>
            </SettingsSection>
            <SettingsSection title={t('faceSettingsTitle')} spacious>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-medium text-default-700">{t('faceEnableTitle')}</h3>
                  <p className="text-xs leading-5 text-default-500">{t('faceEnableHint')}</p>
                </div>
                <Switch size="sm" isSelected={faceSettings.enabled} isDisabled={!faceSettingsReady} aria-label={t('faceEnableTitle')}
                  onValueChange={changeFaceRecognitionEnabled}/>
              </div>
              <div className="space-y-1">
                <p id="face-model-label" className="text-sm font-medium text-default-700">{t('faceModelLabel')}</p>
                <p className="text-xs leading-5 text-default-500">{t('faceModelHint')}</p>
                <div className="grid w-full grid-cols-[minmax(0,1fr)_150px] gap-2">
                  <Select className="min-w-0" size="sm" aria-labelledby="face-model-label" selectedKeys={[faceSettings.model]}
                    isDisabled={!faceSettingsReady||faceRunning} onSelectionChange={keys=>{
                      const id=keys==='all'?DEFAULT_FACE_MODEL:FACE_MODEL_IDS.find(model=>model===String([...keys][0]))
                      if(id)changeFaceModel(id)
                    }}>
                    {FACE_MODEL_IDS.map(model=><SelectItem key={model} textValue={`${model} ${faceModelSizeLabel(model)}${downloadedFaceModels.includes(model)?` ${t("faceModelDownloaded")}`:""}`}>{model} · {faceModelSizeLabel(model)}{downloadedFaceModels.includes(model)?` · ${t("faceModelDownloaded")}`:""}</SelectItem>)}
                  </Select>
                  <Select size="sm" aria-label={t('faceModelDownloadSource')} selectedKeys={[faceSettings.downloadSource]}
                    isDisabled={!faceSettingsReady||faceRunning} onSelectionChange={keys=>{
                      const source=keys==='all'?DEFAULT_FACE_MODEL_DOWNLOAD_SOURCE:FACE_MODEL_DOWNLOAD_SOURCE_IDS.find(item=>item===String([...keys][0]))
                      if(source)updateFaceSettings({downloadSource:source})
                    }}>
                    <SelectItem key="huggingface">Hugging Face</SelectItem>
                    <SelectItem key="hfMirror">HF-Mirror</SelectItem>
                  </Select>
                </div>
                {faceModelDownload?.model===faceSettings.model&&faceModelDownload.status==='downloading'&&<div className="space-y-1" role="status">
                  <p className="text-xs text-default-500">{t('faceModelDownloading')
                    .replace('{model}',faceSettings.model)
                    .replace('{file}',String(faceModelDownload.progress?.file??1))
                    .replace('{files}',String(faceModelDownload.progress?.files??2))
                    .replace('{percent}',String(Math.min(100,Math.round((faceModelDownload.progress?.loaded??0)/Math.max(1,faceModelDownload.progress?.total??1)*100))))}</p>
                  <Progress size="sm" value={Math.min(100,Math.round((faceModelDownload.progress?.loaded??0)/Math.max(1,faceModelDownload.progress?.total??1)*100))} aria-label={t('faceModelDownloading')}/>
                </div>}
                {faceModelDownload?.model===faceSettings.model&&faceModelDownload.status==='error'&&<div className="flex items-center gap-2">
                  <p role="alert" className="min-w-0 flex-1 text-xs text-danger">{t('faceModelDownloadError').replace('{error}',faceModelDownload.error??'')}</p>
                  <Button type="button" size="sm" variant="light" onPress={()=>setFaceModelRetry(value=>value+1)}>{t('faceModelRetry')}</Button>
                </div>}

              </div>
              <div className="flex items-center justify-between gap-3 border-t border-divider pt-3">
                <div>
                  <p className="text-sm font-medium text-default-700">{t('faceThresholdSettings')}</p>
                  <p className="text-xs text-default-500">{t('faceThresholdDefaults')}</p>
                </div>
                <Button type="button" size="sm" variant="light" className="shrink-0 text-primary"
                  isDisabled={!faceSettingsReady||faceRunning||(
                    faceSettings.minDetectionThreshold===DEFAULT_FACE_SETTINGS.minDetectionThreshold&&
                    faceSettings.maxRecognitionThreshold===DEFAULT_FACE_SETTINGS.maxRecognitionThreshold&&
                    faceSettings.minRecognitionCount===DEFAULT_FACE_SETTINGS.minRecognitionCount
                  )} onPress={resetFaceThresholds}>{t('restoreDefaults')}</Button>
              </div>
              <div className="w-full space-y-1">
                <label htmlFor="face-min-detection" className="text-sm font-medium text-default-700">{t('faceDetectionThreshold')}</label>
                <p className="text-xs leading-5 text-default-500">{t('faceDetectionThresholdHint')}</p>
                <Input id="face-min-detection" className="w-full" size="sm" type="number" min={FACE_SETTING_LIMITS.minDetectionThreshold.min} max={FACE_SETTING_LIMITS.minDetectionThreshold.max} step={FACE_SETTING_LIMITS.minDetectionThreshold.step}
                  value={faceThresholdDrafts.detection} isDisabled={!faceSettingsReady||faceRunning}
                  onValueChange={value=>setFaceThresholdDrafts(previous=>({...previous,detection:value}))}
                  onBlur={event=>commitFaceThreshold('minDetectionThreshold',event.currentTarget.value)}/>
              </div>
              <div className="w-full space-y-1">
                <label htmlFor="face-max-recognition" className="text-sm font-medium text-default-700">{t('faceRecognitionThreshold')}</label>
                <p className="text-xs leading-5 text-default-500">{t('faceRecognitionThresholdHint')}</p>
                <Input id="face-max-recognition" className="w-full" size="sm" type="number" min={FACE_SETTING_LIMITS.maxRecognitionThreshold.min} max={FACE_SETTING_LIMITS.maxRecognitionThreshold.max} step={FACE_SETTING_LIMITS.maxRecognitionThreshold.step}
                  value={faceThresholdDrafts.recognition} isDisabled={!faceSettingsReady||faceRunning}
                  onValueChange={value=>setFaceThresholdDrafts(previous=>({...previous,recognition:value}))}
                  onBlur={event=>commitFaceThreshold('maxRecognitionThreshold',event.currentTarget.value)}/>
              </div>
              <div className="w-full space-y-1">
                <label htmlFor="face-min-count" className="text-sm font-medium text-default-700">{t('faceMinRecognitionCount')}</label>
                <p className="text-xs leading-5 text-default-500">{t('faceMinRecognitionCountHint')}</p>
                <Input id="face-min-count" className="w-full" size="sm" type="number" min={FACE_SETTING_LIMITS.minRecognitionCount.min} max={FACE_SETTING_LIMITS.minRecognitionCount.max} step={FACE_SETTING_LIMITS.minRecognitionCount.step}
                  value={faceThresholdDrafts.count} isDisabled={!faceSettingsReady||faceRunning}
                  onValueChange={value=>setFaceThresholdDrafts(previous=>({...previous,count:value}))}
                  onBlur={event=>commitFaceCount(event.currentTarget.value)}/>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-divider pt-3">
                <p className="text-xs leading-5 text-default-500">{t('faceClearHint')}</p>
                <Button size="sm" color="danger" variant="flat" className="shrink-0"
                  isDisabled={!connected||busy||authorizing||faceRunning} onPress={()=>void clearFaceData()}>{t('faceClearAll')}</Button>
              </div>
            </SettingsSection>
          </div>
          <div className="flex justify-end border-t border-divider p-3"><Button size="sm" color="primary" variant="solid" className="text-white" onPress={()=>setSettingsOpen(false)}>{t('done')}</Button></div>
        </div>
      </div>}
    </section>
    </div>
  </main>
}
