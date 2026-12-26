import type {SqliteConnection} from 'pixcall'
import {DB_NAME,LEGACY_DB_NAME} from './core.ts'
import {withWriteTransaction} from './sqliteTransaction.ts'

export class DatabaseConflict extends Error {}

/** Existing current DB wins, including when the old rollback copy is still present.
 * A zero-byte template is intentional only for a new library. Don't silently
 * initialize one over a legacy DB, or recreate a DB beside abandoned journals.
 */
type DatabaseFile={name:string;kind:'file'|'directory';size:number}
export function databaseState(entries:DatabaseFile[],windows:boolean){
  const files=new Map(entries.map(entry=>[windows?entry.name.toLowerCase():entry.name,entry]))
  const current=files.get(DB_NAME),legacy=files.get(LEGACY_DB_NAME)
  const hasJournal=(name:string)=>['-wal','-shm','-journal'].some(ext=>files.has(name+ext))
  if((current&&current.kind!=='file')||(legacy&&legacy.kind!=='file')
    ||(current&&legacy&&!current.size)||(!current&&hasJournal(DB_NAME))
    ||(!current&&!legacy&&hasJournal(LEGACY_DB_NAME))){
    throw new DatabaseConflict()
  }
  if(current)return legacy?'both':'current'
  return legacy?'legacy':'missing'
}

export const LEGACY_TABLE_MAPPINGS=[
  ['dodomap_geo','dodophotos_geo'],
  ['dodomap_places','dodophotos_places'],
  ['face_persons','dodophotos_face_persons'],
  ['face_scans','dodophotos_face_scans'],
  ['face_detections','dodophotos_face_detections']
] as const

/** Rename the pre-DodoPhotos SQLite schema atomically, preserving every row. */
export async function migrateLegacyTableNames(connection:Pick<SqliteConnection,'query'|'run'>,requireKnownTables=false):Promise<boolean>{
  const rows=await connection.query<{name:string}>("SELECT name FROM sqlite_master WHERE type='table'")
  const tables=new Set(rows.map(row=>row.name.toLowerCase()))
  if(requireKnownTables&&!LEGACY_TABLE_MAPPINGS.some(([old,next])=>tables.has(old)||tables.has(next))){
    throw new DatabaseConflict()
  }
  const pending=LEGACY_TABLE_MAPPINGS.filter(([legacy])=>tables.has(legacy))
  if(pending.some(([,current])=>tables.has(current)))throw new DatabaseConflict()
  if(!pending.length)return false
  return withWriteTransaction(connection,async()=>{
    for(const [legacy,current] of pending)await connection.run(`ALTER TABLE ${legacy} RENAME TO ${current}`)
    await connection.run('DROP INDEX IF EXISTS ix_face_detect_entry')
    await connection.run('DROP INDEX IF EXISTS ix_face_detect_person')
    return true
  })
}
