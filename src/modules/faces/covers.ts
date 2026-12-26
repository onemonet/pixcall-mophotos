import type {Entry} from 'pixcall'
import type {FaceRecord,Person} from './schema.ts'

export type FaceCover={face:FaceRecord;entry:Entry}

/** Prefer sharp-ish, confident, larger detected faces rather than MIN(entry_id). */
export function faceCoverScore(face:Pick<FaceRecord,'confidence'|'width'|'height'>){
  const minSide=Math.max(0,Math.min(Number(face.width)||0,Number(face.height)||0))
  return face.confidence*2.5 + Math.log2(1+minSide)/6
}
export function personFaceCandidates(personId:string,faces:FaceRecord[],limit=4):FaceRecord[]{
  const sorted=faces.filter(f=>f.person_id===personId&&f.width>0&&f.height>0)
    .sort((a,b)=>faceCoverScore(b)-faceCoverScore(a))
  const seen=new Set<string>()
  return sorted.filter(f=>{
    if(seen.has(f.entry_id))return false
    seen.add(f.entry_id)
    return true
  }).slice(0,limit)
}
export async function resolvePersonCovers(
  people:Person[],
  faces:FaceRecord[],
  visibleEntries:Entry[],
  lookup:(ids:string[])=>Promise<Entry[]>
):Promise<Record<string,FaceCover>>{
  const candidates=new Map(people.map(p=>[p.person_id,personFaceCandidates(p.person_id,faces)]))
  const known=new Map(visibleEntries.map(entry=>[entry.id,entry]))
  const unseen=[...new Set([...candidates.values()].flatMap(list=>list.map(face=>face.entry_id)))]
    .filter(id=>!known.has(id))
  // Bounded metadata batches; never enumerate original file bytes or all Pixcall folders.
  for(let i=0;i<unseen.length;i+=80){
    try{
      const found=await lookup(unseen.slice(i,i+80))
      for(const entry of found||[]){
        if(entry?.id)known.set(entry.id,entry)
      }
    }catch{
      // Missing/private assets do not block other people's cover photos.
    }
  }
  const result:Record<string,FaceCover>={}
  for(const [personId,list] of candidates){
    const match=list.find(face=>{
      const e=known.get(face.entry_id)
      return !!e&&!e.isDeleted&&!e.isFolder&&e.imageWidth>0&&e.imageHeight>0
    })
    if(match)result[personId]={face:match,entry:known.get(match.entry_id)!}
  }
  return result
}

/** Bounded square face crop; coordinates are in the full original image. */
export function avatarCrop(face:Pick<FaceRecord,'x'|'y'|'width'|'height'>,width:number,height:number){
  if(![face.x,face.y,face.width,face.height,width,height].every(Number.isFinite)
    ||face.width<=0||face.height<=0||width<=0||height<=0)return null
  const size=Math.min(Math.min(width,height),Math.max(face.width,face.height)*1.55)
  const cx=face.x+face.width/2,cy=face.y+face.height/2
  return {
    x:Math.max(0,Math.min(width-size,cx-size/2)),
    y:Math.max(0,Math.min(height-size,cy-size/2)),
    size
  }
}
