export const DB_NAME = 'custom-dodophotos.sqlite'
export const LEGACY_DB_NAME = 'custom-dodomap.sqlite'
export const DB_DIRECTORY = '.pixcall/database'
export const DB_RELATIVE_PATH = `${DB_DIRECTORY}/${DB_NAME}`
export const LEGACY_DB_RELATIVE_PATH = `${DB_DIRECTORY}/${LEGACY_DB_NAME}`
export type FolderNode={id:string;parentId:string;name:string;inTrash:boolean}
export function folderScope(folders:FolderNode[],id:string){
  const live=folders.filter(folder=>!folder.inTrash),children=new Map<string,string[]>()
  if(!live.some(folder=>folder.id===id))return new Set<string>()
  for(const folder of live){const list=children.get(folder.parentId)??[];list.push(folder.id);children.set(folder.parentId,list)}
  const result=new Set<string>(),queue=[id]
  for(let i=0;i<queue.length;i++){const current=queue[i];if(result.has(current))continue;result.add(current);queue.push(...children.get(current)??[])}
  return result
}
export function folderLabels(folders:FolderNode[]){
  const byId=new Map(folders.map(folder=>[folder.id,folder]))
  return folders.filter(folder=>!folder.inTrash).map(folder=>{
    const parts=[folder.name],seen=new Set([folder.id]);let parent=byId.get(folder.parentId)
    while(parent&&!seen.has(parent.id)){seen.add(parent.id);parts.unshift(parent.name);parent=byId.get(parent.parentId)}
    return {id:folder.id,label:parts.join(' / ')}
  }).sort((a,b)=>a.label.localeCompare(b.label))
}
export type FolderTreeNode=FolderNode&{children:FolderTreeNode[]}
export function folderTree(folders:FolderNode[]):FolderTreeNode[]{
  const all=new Map(folders.map(folder=>[folder.id,folder]))
  const active=folders.filter(folder=>{
    const visited=new Set<string>();let at:FolderNode|undefined=folder
    while(at){if(at.inTrash)return false;if(visited.has(at.id))break;visited.add(at.id);at=all.get(at.parentId)}
    return true
  })
  const nodes=new Map<string,FolderTreeNode>(active.map(folder=>[folder.id,{...folder,children:[]}]))
  const roots:FolderTreeNode[]=[]
  for(const folder of active){
    const node=nodes.get(folder.id)!,parent=nodes.get(folder.parentId)
    let cycle=false,at=parent
    const visited=new Set<string>([folder.id])
    while(at){if(visited.has(at.id)){cycle=true;break}visited.add(at.id);at=nodes.get(at.parentId)}
    if(parent&&!cycle)parent.children.push(node);else roots.push(node)
  }
  const sort=(nodes:FolderTreeNode[])=>{
    nodes.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'))
    for(const node of nodes)sort(node.children)
  }
  sort(roots)
  return roots
}
export type Geo = {entry_id:string; fingerprint:string; lat:number|null; lng:number|null; manual_lat:number|null; manual_lng:number|null; status:string; error:string; scanned_at:string;
  camera_make?:string; camera_model?:string; lens_model?:string; taken_at?:string; metadata_scanned?:number}
// A scanner never owns the user's manual overrides.
export type GeoScan=Required<Omit<Geo,'manual_lat'|'manual_lng'>>
export function validCoordinates(lat:unknown,lng:unknown): lat is number {
  return typeof lat==='number' && typeof lng==='number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=90 && Math.abs(lng)<=180
}
// Pixcall's SQLite host bridge may serialize REAL columns as numeric strings.
// Parse only finite numbers or non-empty numeric strings, never null/empty as 0.
export function sqliteCoordinate(value:unknown):number|null {
  if(typeof value==='number')return Number.isFinite(value)?value:null
  if(typeof value==='string'&&value.trim()!==''){
    const parsed=Number(value.trim())
    return Number.isFinite(parsed)?parsed:null
  }
  return null
}
export function normalizeGeoRow(row:Geo):Geo {
  const lat=sqliteCoordinate(row.lat),lng=sqliteCoordinate(row.lng)
  const manualLat=sqliteCoordinate(row.manual_lat),manualLng=sqliteCoordinate(row.manual_lng)
  return {...row,
    lat:validCoordinates(lat,lng)?lat:null,
    lng:validCoordinates(lat,lng)?lng:null,
    manual_lat:validCoordinates(manualLat,manualLng)?manualLat:null,
    manual_lng:validCoordinates(manualLat,manualLng)?manualLng:null
  }
}
export function coordinates(row?:Geo): [number,number]|null {
  if (!row) return null
  if(validCoordinates(row.manual_lat,row.manual_lng)) return [row.manual_lat!,row.manual_lng!]
  return validCoordinates(row.lat,row.lng)?[row.lat!,row.lng!]:null
}
export function normalizePath(path:string,windows:boolean) {
  if(!windows)return path.replace(/\/+$/,'')||(path.startsWith('/')?'/':'')
  return path.replace(/\\/g,'/').replace(/^\/\/\?\/unc\//i,'//')
    .replace(/^\/\/\?\/(?=[a-z]:\/)/i,'').replace(/\/+$/,'').toLowerCase()
}
export function fingerprint(entry:{contentHash:string|null;modification:string|null;size:number;updatedAt:string}) {
  return entry.contentHash || `${entry.modification || entry.updatedAt}:${entry.size}`
}
export const schema = `CREATE TABLE IF NOT EXISTS dodophotos_geo (
  entry_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, lat REAL, lng REAL,
  manual_lat REAL, manual_lng REAL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', scanned_at TEXT NOT NULL,
  camera_make TEXT NOT NULL DEFAULT '', camera_model TEXT NOT NULL DEFAULT '',
  lens_model TEXT NOT NULL DEFAULT '', taken_at TEXT NOT NULL DEFAULT '',
  metadata_scanned INTEGER NOT NULL DEFAULT 0,
  CHECK ((lat IS NULL AND lng IS NULL) OR (lat IS NOT NULL AND lng IS NOT NULL AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)),
  CHECK ((manual_lat IS NULL AND manual_lng IS NULL) OR (manual_lat IS NOT NULL AND manual_lng IS NOT NULL AND manual_lat BETWEEN -90 AND 90 AND manual_lng BETWEEN -180 AND 180))
)`
export const metadataColumns = {
  camera_make:"TEXT NOT NULL DEFAULT ''",
  camera_model:"TEXT NOT NULL DEFAULT ''",
  lens_model:"TEXT NOT NULL DEFAULT ''",
  taken_at:"TEXT NOT NULL DEFAULT ''",
  metadata_scanned:"INTEGER NOT NULL DEFAULT 0"
} as const
// A transient failure updates retry status, not the last known photo facts.
// Different content may legitimately lack EXIF, so never carry data across a fingerprint change.
const scanMetadataUpdates=['lat','lng','camera_make','camera_model','lens_model','taken_at'].map(field=>
  `${field}=CASE WHEN excluded.status='error' AND dodophotos_geo.fingerprint=excluded.fingerprint
    THEN dodophotos_geo.${field} ELSE excluded.${field} END`
).join(',\n ')
export const upsert = `INSERT INTO dodophotos_geo
 (entry_id,fingerprint,lat,lng,status,error,scanned_at,camera_make,camera_model,lens_model,taken_at,metadata_scanned)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT(entry_id) DO UPDATE SET
 fingerprint=excluded.fingerprint,status=excluded.status,error=excluded.error,scanned_at=excluded.scanned_at,
 ${scanMetadataUpdates},
 metadata_scanned=excluded.metadata_scanned`
export function fresh(entry:Parameters<typeof fingerprint>[0],row?:Geo) {
  return !!row && row.fingerprint===fingerprint(entry) && ['ok','no_gps','unsupported'].includes(row.status)
}
