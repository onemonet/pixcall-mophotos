import type {SqliteConnection} from 'pixcall'
import {faceSchema,type FaceScan,type FaceResult,type FaceRecord,type Person} from './schema.ts'
import {suggestFaceGroups} from './grouping.ts'
import {idBatches,withWriteTransaction} from '../../sqliteTransaction.ts'

export const faceEntryTables=['dodophotos_face_detections','dodophotos_face_scans'] as const

export async function initFaceSchema(connection:SqliteConnection){
  for(const sql of faceSchema)await connection.run(sql)
}

/** Pixcall SQLite bridge may serialize SQLite REAL values as strings. */
export function normalizeFaceRecord(raw:FaceRecord):FaceRecord{
  const number=(value:unknown)=>typeof value==='number'?value:Number(value)
  return {
    ...raw,
    x:number(raw.x),y:number(raw.y),
    width:number(raw.width),height:number(raw.height),
    confidence:number(raw.confidence),
    face_index:number(raw.face_index)
  }
}
export class FaceStore {
  private readonly conn:SqliteConnection
  constructor(conn:SqliteConnection){this.conn=conn}
  async readScans(ids:string[]):Promise<Record<string,FaceScan>>{
    const scans:FaceScan[]=[]
    for(const batch of idBatches(ids)){
      scans.push(...await this.conn.query<FaceScan>(
        `SELECT * FROM dodophotos_face_scans WHERE entry_id IN (${batch.placeholders})`,batch.ids))
    }
    return Object.fromEntries(scans.map(scan=>[scan.entry_id,scan]))
  }
  async saveScan(entryId:string,fingerprint:string,modelKey:string,faces:FaceResult[],error=''){
    const now=new Date().toISOString()
    // Database connection is serialized by App.withDatabase. The transaction
    // prevents partially updated scans on a crash or I/O error.
    return withWriteTransaction(this.conn,async()=>{
      const old=(await this.conn.query<FaceRecord>('SELECT * FROM dodophotos_face_detections WHERE entry_id=?',[entryId])).map(normalizeFaceRecord)
      // A failed retry must never erase previously verified person assignments.
      // Keep the old index until a complete successful replacement is ready.
      if(!error){
        await this.conn.run('DELETE FROM dodophotos_face_detections WHERE entry_id=?',[entryId])
        // Retain manually corrected identity assignments for the same face area.
        const usedOld=new Set<string>()
        for(let i=0;i<faces.length;i++){
          const face=faces[i]
          const best=old.filter(prev=>!usedOld.has(prev.face_id))
            .map(prev=>({prev,overlap:boxIoU(prev,face)}))
            .sort((a,b)=>b.overlap-a.overlap)[0]
          let personId:string|null=null
          if(best&&best.overlap>=0.65){
            personId=best.prev.person_id
            usedOld.add(best.prev.face_id)
          }
          await this.conn.run(
            `INSERT INTO dodophotos_face_detections (face_id,entry_id,face_index,x,y,width,height,confidence,embedding,model_key,person_id)
             VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
            [entryId+':'+i,entryId,i,face.x,face.y,face.width,face.height,
              face.confidence,face.embedding,modelKey,personId]
          )
        }
      }
      await this.conn.run(
        `INSERT INTO dodophotos_face_scans (entry_id,fingerprint,model_key,status,face_count,error,scanned_at)
         VALUES (?,?,?,?,?,?,?) ON CONFLICT(entry_id) DO UPDATE SET
         fingerprint=excluded.fingerprint,model_key=excluded.model_key,status=excluded.status,
         face_count=excluded.face_count,error=excluded.error,scanned_at=excluded.scanned_at`,
        [entryId,fingerprint,modelKey,error?'error':'ok',error?old.length:faces.length,error,now]
      )
    })
  }
  async listFaces():Promise<FaceRecord[]>{
    return (await this.conn.query<FaceRecord>('SELECT * FROM dodophotos_face_detections ORDER BY entry_id,face_index')).map(normalizeFaceRecord)
  }
  async listFacesForPhoto(entryId:string):Promise<FaceRecord[]>{
    return (await this.conn.query<FaceRecord>('SELECT * FROM dodophotos_face_detections WHERE entry_id=? ORDER BY face_index',[entryId])).map(normalizeFaceRecord)
  }
  async listPeople():Promise<Person[]>{
    const rows=await this.conn.query<Person>(`SELECT p.person_id,p.name,p.created_at,COUNT(f.face_id) AS face_count,
      MIN(f.entry_id) AS cover_entry_id FROM dodophotos_face_persons p
      LEFT JOIN dodophotos_face_detections f ON f.person_id=p.person_id
      GROUP BY p.person_id,p.name,p.created_at HAVING COUNT(f.face_id)>0
      ORDER BY face_count DESC,p.name ASC`)
    return rows.map(person=>({...person,face_count:Number(person.face_count)}))
  }
  async addPerson(name=''):Promise<string>{
    const personId=crypto.randomUUID()
    await this.conn.run('INSERT INTO dodophotos_face_persons (person_id,name,created_at) VALUES (?,?,?)',
      [personId,name,new Date().toISOString()])
    return personId
  }
  async renamePerson(personId:string,name:string){
    await this.conn.run('UPDATE dodophotos_face_persons SET name=? WHERE person_id=?',[name.trim().slice(0,120),personId])
  }
  async assignFace(faceId:string,personId:string|null){
    await this.conn.run('UPDATE dodophotos_face_detections SET person_id=? WHERE face_id=?',[personId,faceId])
  }
  async resetUnnamedGroups(){
    // Manual names are preserved; only anonymous automatic groups are cleared.
    await this.conn.run(`UPDATE dodophotos_face_detections SET person_id=NULL
      WHERE person_id IN (SELECT person_id FROM dodophotos_face_persons WHERE TRIM(name)='')`)
    await this.conn.run(`DELETE FROM dodophotos_face_persons WHERE TRIM(name)=''`)
  }
  async regroup(maxDistance=0.5,minFaceCount=3):Promise<number>{
    // Keep previous groups if clustering or SQLite writes fail midway.
    return withWriteTransaction(this.conn,async()=>{
      await this.resetUnnamedGroups()
      const faces=await this.listFaces()
      const suggestions=suggestFaceGroups(faces,maxDistance,minFaceCount)
      let assigned=0
      for(const group of suggestions){
        const id=group.personId??await this.addPerson()
        for(const faceId of group.faceIds){
          await this.assignFace(faceId,id)
          assigned++
        }
      }
      return assigned
    })
  }
  async mergePeople(source:string,dest:string){
    await this.mergePeopleMany(dest,[source])
  }
  async mergePeopleMany(destination:string,sources:string[]):Promise<number>{
    const unique=[...new Set(sources)].filter(source=>source&&source!==destination)
    if(!destination||!unique.length)return 0
    return withWriteTransaction(this.conn,async()=>{
      const target=await this.conn.query<Person>('SELECT * FROM dodophotos_face_persons WHERE person_id=?',[destination])
      if(target.length!==1)throw new Error('Cannot merge: destination person no longer exists')
      for(const source of unique){
        const row=await this.conn.query<Person>('SELECT * FROM dodophotos_face_persons WHERE person_id=?',[source])
        if(row.length!==1)throw new Error('Cannot merge: source person no longer exists')
        await this.conn.run('UPDATE dodophotos_face_detections SET person_id=? WHERE person_id=?',[destination,source])
        await this.conn.run('DELETE FROM dodophotos_face_persons WHERE person_id=?',[source])
      }
      return unique.length
    })
  }
  /** The library cleanup transaction also covers these rows. Keep user-named people. */
  async removePermanentlyDeleted(ids:string[]){
    for(const batch of idBatches(ids)){
      for(const table of faceEntryTables){
        await this.conn.run(`DELETE FROM ${table} WHERE entry_id IN (${batch.placeholders})`,batch.ids)
      }
    }
  }
  /** Explicit, confirmed reset: only this library's local recognition index. */
  async clearAll():Promise<void>{
    await withWriteTransaction(this.conn,async()=>{
      for(const table of faceEntryTables)await this.conn.run(`DELETE FROM ${table}`)
      await this.conn.run('DELETE FROM dodophotos_face_persons')
    })
  }
}
export function boxIoU(a:Pick<FaceRecord,'x'|'y'|'width'|'height'>,b:Pick<FaceResult,'x'|'y'|'width'|'height'>):number{
  const x1=Math.max(a.x,b.x),y1=Math.max(a.y,b.y),
    x2=Math.min(a.x+a.width,b.x+b.width),y2=Math.min(a.y+a.height,b.y+b.height)
  const intersection=Math.max(0,x2-x1)*Math.max(0,y2-y1)
  const union=Math.max(0,a.width*a.height)+Math.max(0,b.width*b.height)-intersection
  return union?intersection/union:0
}
