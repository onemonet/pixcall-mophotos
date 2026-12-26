/** ArcFace 112x112 standard five-point similarity alignment. All coordinates are original-image pixels. */
export type FacePoint={x:number;y:number}
export const ARC_FACE_TEMPLATE:readonly FacePoint[]=[
  {x:38.2946,y:51.6963},
  {x:73.5318,y:51.5014},
  {x:56.0252,y:71.7366},
  {x:41.5493,y:92.3655},
  {x:70.7299,y:92.2041},
]
export type SimilarityTransform={a:number;b:number;c:number;d:number;e:number;f:number}
/**
 * Minimize sum((a*x - b*y + tx - dx)^2+(b*x + a*y + ty - dy)^2).
 * Used as CanvasRenderingContext2D.setTransform(a,b,c,d,e,f).
 */
export function arcFaceTransform(points:readonly FacePoint[]):SimilarityTransform{
  if(points.length!==5 || points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))
    throw new Error('Invalid five face landmarks')
  const n=points.length
  const srcX=points.reduce((s,p)=>s+p.x,0)/n
  const srcY=points.reduce((s,p)=>s+p.y,0)/n
  const dstX=ARC_FACE_TEMPLATE.reduce((s,p)=>s+p.x,0)/n
  const dstY=ARC_FACE_TEMPLATE.reduce((s,p)=>s+p.y,0)/n
  let numeratorA=0,numeratorB=0,denominator=0
  for(let i=0;i<n;i++){
    const sx=points[i].x-srcX,sy=points[i].y-srcY
    const dx=ARC_FACE_TEMPLATE[i].x-dstX,dy=ARC_FACE_TEMPLATE[i].y-dstY
    numeratorA+=sx*dx+sy*dy
    numeratorB+=sx*dy-sy*dx
    denominator+=sx*sx+sy*sy
  }
  if(denominator<1e-6)throw new Error('Degenerate face landmarks')
  const a=numeratorA/denominator,b=numeratorB/denominator
  const e=dstX-a*srcX+b*srcY,f=dstY-b*srcX-a*srcY
  if(![a,b,e,f].every(Number.isFinite))throw new Error('Invalid face alignment')
  return {a,b,c:-b,d:a,e,f}
}
