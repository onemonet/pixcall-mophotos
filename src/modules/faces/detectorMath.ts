/** Pure SCRFD decoding and suppression. Shares no Pixcall or ONNX dependencies. */
import type {FacePoint} from './alignment.ts'
export type Box={x:number;y:number;width:number;height:number;confidence:number;landmarks?:FacePoint[]}
export function makeAnchors(size:number,stride:number){
  const anchors:{x:number;y:number}[]=[]
  const grid=Math.floor(size/stride)
  for(let y=0;y<grid;y++)for(let x=0;x<grid;x++)for(let k=0;k<2;k++)
    anchors.push({x:x*stride,y:y*stride})
  return anchors
}
export function iou(a:Pick<Box,'x'|'y'|'width'|'height'>,b:Pick<Box,'x'|'y'|'width'|'height'>){
  const x1=Math.max(a.x,b.x),y1=Math.max(a.y,b.y),
    x2=Math.min(a.x+a.width,b.x+b.width),y2=Math.min(a.y+a.height,b.y+b.height)
  const intersection=Math.max(0,x2-x1)*Math.max(0,y2-y1)
  const union=a.width*a.height+b.width*b.height-intersection
  return union>0?intersection/union:0
}
export function nonMaxSuppression(boxes:Box[],limit=80,threshold=0.4){
  const sorted=boxes.filter(b=>b.width>0&&b.height>0).sort((a,b)=>b.confidence-a.confidence)
  const kept:Box[]=[]
  for(const box of sorted){
    if(kept.every(prev=>iou(prev,box)<threshold))kept.push(box)
    if(kept.length>=limit)break
  }
  return kept
}
/**
 * SCRFD 500MF outputs 9 tensors: scores 8/16/32, boxes 8/16/32,
 * landmarks 8/16/32. Box distances are multiplied by feature stride.
 * Normalized coordinates are in the ORIGINAL image's pixel space.
 */
export function decodeScrfd(
  outputs:Float32Array[],
  inputSize:number,
  originalWidth:number,
  originalHeight:number,
  scale:number,
  confidenceThreshold=0.65
):Box[]{
  if(outputs.length<9||!Number.isFinite(scale)||scale<=0)throw new Error('Invalid SCRFD output')
  const candidates:Box[]=[]
  for(const [i,stride] of [8,16,32].entries()){
    const anchors=makeAnchors(inputSize,stride)
    const scores=outputs[i],distances=outputs[i+3],keypoints=outputs[i+6]
    if(scores.length<anchors.length||distances.length<anchors.length*4||keypoints.length<anchors.length*10)
      throw new Error('Unexpected SCRFD output shape for stride '+stride)
    for(let j=0;j<anchors.length;j++){
      const score=scores[j]
      if(score<confidenceThreshold)continue
      const anchor=anchors[j],offset=j*4
      const x1=(anchor.x-distances[offset]*stride)/scale
      const y1=(anchor.y-distances[offset+1]*stride)/scale
      const x2=(anchor.x+distances[offset+2]*stride)/scale
      const y2=(anchor.y+distances[offset+3]*stride)/scale
      const x=Math.min(Math.max(x1,0),originalWidth)
      const y=Math.min(Math.max(y1,0),originalHeight)
      const right=Math.min(Math.max(x2,0),originalWidth)
      const bottom=Math.min(Math.max(y2,0),originalHeight)
      if(right-x<20||bottom-y<20)continue
      const landmarks:FacePoint[]=[]
      for(let k=0;k<5;k++)landmarks.push({
        x:Math.min(Math.max((anchor.x+keypoints[j*10+k*2]*stride)/scale,0),originalWidth),
        y:Math.min(Math.max((anchor.y+keypoints[j*10+k*2+1]*stride)/scale,0),originalHeight)
      })
      candidates.push({x,y,width:right-x,height:bottom-y,confidence:score,landmarks})
    }
  }
  return nonMaxSuppression(candidates)
}
