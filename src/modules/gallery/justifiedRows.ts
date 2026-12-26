import type {Entry} from 'pixcall'

export const MIN_GALLERY_WIDTH=240
export const JUSTIFIED_GAP=4
const MAX_JUSTIFIED_TILES=8
export type JustifiedTile={entry:Entry;left:number;width:number}
export type JustifiedRow={height:number;tiles:JustifiedTile[];complete:boolean}

export function photoAspect(entry:Entry){
  const width=Number(entry.imageWidth),height=Number(entry.imageHeight)
  if(width>0&&height>0)return Math.max(0.4,Math.min(4,width/height))
  return 1
}
export function buildJustifiedRows(entries:Entry[],availableWidth:number,targetHeight=190,gap=JUSTIFIED_GAP):JustifiedRow[]{
  const width=Math.max(MIN_GALLERY_WIDTH,availableWidth)
  const rows:JustifiedRow[]=[]
  let batch:Entry[]=[],sum=0
  const targetRatio=width/targetHeight
  const finish=(complete:boolean)=>{
    if(!batch.length)return
    const fitted=(width-gap*(batch.length-1))/sum
    const height=complete?fitted:Math.min(targetHeight,fitted)
    let left=0
    const tiles=batch.map((entry,index)=>{
      let tileWidth=photoAspect(entry)*height
      if(complete&&index===batch.length-1)tileWidth=Math.max(1,width-left)
      const tile={entry,left,width:tileWidth}
      left+=tileWidth+gap
      return tile
    })
    rows.push({height,tiles,complete})
    batch=[];sum=0
  }
  for(const entry of entries){
    const ratio=photoAspect(entry)
    batch.push(entry);sum+=ratio
    if(sum>=targetRatio||batch.length>=MAX_JUSTIFIED_TILES)finish(true)
  }
  finish(false)
  return rows
}
