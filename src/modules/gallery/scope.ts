import type {Entry} from 'pixcall'
import type {FaceRecord,Person} from '../faces/schema.ts'
import type {FaceCover} from '../faces/covers.ts'
import {personFaceCandidates} from '../faces/covers.ts'
import {isLibraryPhoto,personEntryIds} from './catalog.ts'

/** Intersect face detections with the current album. No second SDK lookup by ID. */
export function scopedPersonPhotos(entries:Entry[],faces:FaceRecord[],personId:string):Entry[]{
  const ids=new Set(personEntryIds(faces,personId))
  return entries.filter(entry=>isLibraryPhoto(entry)&&ids.delete(entry.id))
}

/** The same root + descendant resource list drives Photos, Explore, Map and People.
 * Person names remain in the shared DB; only in-scope faces are presented.
 */
export function scopedFaceCatalog(entries:Entry[],faces:FaceRecord[],people:Person[]):{
  faces:FaceRecord[]
  people:Person[]
  covers:Record<string,FaceCover>
}{
  const byId=new Map(entries.map(entry=>[entry.id,entry]))
  const matched=faces.filter(face=>byId.has(face.entry_id))
  const byPerson=new Map<string,FaceRecord[]>()
  for(const face of matched){
    if(!face.person_id)continue
    const bucket=byPerson.get(face.person_id)??[]
    bucket.push(face)
    byPerson.set(face.person_id,bucket)
  }
  const resultPeople:Person[]=[]
  const covers:Record<string,FaceCover>={}
  for(const person of people){
    const personFaces=byPerson.get(person.person_id)
    if(!personFaces)continue
    resultPeople.push({...person,face_count:personFaces.length})
    const face=personFaceCandidates(person.person_id,personFaces,1)[0]
    if(face)covers[person.person_id]={face,entry:byId.get(face.entry_id)!}
  }
  return {faces:matched,people:resultPeople,covers}
}
