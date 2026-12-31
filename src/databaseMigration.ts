import {DB_NAME} from './core.ts'

export class DatabaseConflict extends Error {}

/** Never initialize a database over a directory or alongside abandoned journals.
 * Other plugins' databases and sidecars do not belong to this installation.
 */
type DatabaseFile={name:string;kind:'file'|'directory';size:number}
export function databaseState(entries:DatabaseFile[],windows:boolean){
  const files=new Map(entries.map(entry=>[windows?entry.name.toLowerCase():entry.name,entry]))
  const current=files.get(DB_NAME)
  if((current&&current.kind!=='file')||(!current&&['-wal','-shm','-journal'].some(ext=>files.has(DB_NAME+ext)))){
    throw new DatabaseConflict()
  }
  return current?'current':'missing'
}
