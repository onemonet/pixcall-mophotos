import type {FaceRecord} from './schema.ts'

export type FaceGrouping={personId:string|null;faceIds:string[]}
export function parseEmbedding(base64:string):Float32Array|null{
  if(!base64)return null
  try{
    const binary=atob(base64)
    if(!binary.length||binary.length%4)return null
    const data=new Uint8Array(binary.length)
    for(let i=0;i<binary.length;i++)data[i]=binary.charCodeAt(i)
    const floats=new Float32Array(data.buffer)
    if(!floats.length||!floats.every(Number.isFinite))return null
    return floats
  }catch{return null}
}
export function cosineSimilarity(a:Float32Array,b:Float32Array):number{
  if(!a.length||a.length!==b.length)return -1
  let dot=0,an=0,bn=0
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];an+=a[i]*a[i];bn+=b[i]*b[i]}
  return an&&bn?dot/Math.sqrt(an*bn):-1
}

type Feature={faceId:string;entryId:string;personId:string|null;vector:Float32Array}
type Edge={left:number;right:number;similarity:number}
type Cluster={indices:number[];entries:Set<string>}

function normalize(v:Float32Array):Float32Array|null{
  let norm=0
  for(const item of v)norm+=item*item
  if(!Number.isFinite(norm)||norm<1e-12)return null
  const out=new Float32Array(v.length),inv=1/Math.sqrt(norm)
  for(let k=0;k<v.length;k++)out[k]=v[k]*inv
  return out
}
function nearestEdges(nodes:Feature[],neighbors:number):Edge[]{
  // Build a fixed similarity graph independently from the UI threshold.
  // Reciprocal top-K prevents a single weak accidental match joining
  // otherwise unrelated groups. Sorting edges removes image-order dependence.
  const top:{index:number;score:number}[][]=nodes.map(()=>[])
  const best=(from:number,to:number,score:number)=>{
    const list=top[from]
    if(list.length===neighbors&&score<list[list.length-1].score)return
    list.push({index:to,score})
    list.sort((a,b)=>b.score-a.score||nodes[a.index].faceId.localeCompare(nodes[b.index].faceId))
    if(list.length>neighbors)list.pop()
  }
  for(let i=0;i<nodes.length;i++){
    for(let j=i+1;j<nodes.length;j++){
      if(nodes[i].entryId===nodes[j].entryId)continue
      if(nodes[i].vector.length!==nodes[j].vector.length)continue
      const similarity=cosineSimilarity(nodes[i].vector,nodes[j].vector)
      if(!Number.isFinite(similarity))continue
      best(i,j,similarity);best(j,i,similarity)
    }
  }
  const edges:Edge[]=[]
  for(let i=0;i<nodes.length;i++){
    for(const candidate of top[i]){
      if(i>=candidate.index)continue
      if(top[candidate.index].some(item=>item.index===i))
        edges.push({left:i,right:candidate.index,similarity:candidate.score})
    }
  }
  return edges.sort((a,b)=>b.similarity-a.similarity||
    nodes[a.left].faceId.localeCompare(nodes[b.left].faceId)||
    nodes[a.right].faceId.localeCompare(nodes[b.right].faceId))
}

/** Clustering based on cosine distance (1 - similarity).
 * Raising the maximum distance can merge clusters but cannot split them.
 * A group must never contain two faces detected in one photo. Existing named
 * persons remain untouched; minFaceCount only applies to creating new people.
 * Singletons are intentionally not named persons and remain unassigned.
 */
export function suggestFaceGroups(faces:FaceRecord[],maxDistance=0.5,minFaceCount=3):FaceGrouping[]{
  const nodes:Feature[]=faces.map(face=>{
    const parsed=parseEmbedding(face.embedding)
    return parsed?{faceId:face.face_id,entryId:face.entry_id,personId:face.person_id,
      vector:normalize(parsed)}:null
  }).filter((item):item is {faceId:string;entryId:string;personId:string|null;vector:Float32Array}=>!!item?.vector)
    .sort((a,b)=>a.faceId.localeCompare(b.faceId))
  const named=nodes.filter(n=>!!n.personId)
  const pending=nodes.filter(n=>!n.personId)
  if(!pending.length)return []
  const parent=pending.map((_,i)=>i)
  const clusters:Cluster[]=pending.map((node,i)=>({indices:[i],entries:new Set([node.entryId])}))
  const find=(n:number):number=>{
    while(parent[n]!==n){parent[n]=parent[parent[n]];n=parent[n]}
    return n
  }
  for(const edge of nearestEdges(pending,12)){
    if(1-edge.similarity>maxDistance)break
    const left=find(edge.left),right=find(edge.right)
    if(left===right)continue
    const a=clusters[left],b=clusters[right]
    if([...a.entries].some(id=>b.entries.has(id)))continue
    // Always merge in face-ID order so threshold/retrieval ordering is stable.
    const winner=Math.min(left,right),loser=Math.max(left,right)
    parent[loser]=winner
    clusters[winner].indices.push(...clusters[loser].indices)
    for(const id of clusters[loser].entries)clusters[winner].entries.add(id)
  }
  const roots=[...new Set(pending.map((_,i)=>find(i)))]
    .map(root=>clusters[root].indices.map(i=>pending[i]).sort((a,b)=>a.faceId.localeCompare(b.faceId)))
    .sort((a,b)=>a[0].faceId.localeCompare(b[0].faceId))
  const grouped=new Map<string,string[]>()
  const create:FaceGrouping[]=[]
  const anchors=new Map<string,Feature[]>()
  for(const node of named){
    const list=anchors.get(node.personId!)??[]
    list.push(node);anchors.set(node.personId!,list)
  }
  for(const cluster of roots){
    // Named people are only linked by confident, unambiguous matches to
    // established anchors. Never merge two existing named identities.
    let bestId:string|null=null,best=-1,runner=-1
    const entries=new Set(cluster.map(node=>node.entryId))
    for(const [personId,references] of anchors){
      // One photograph cannot contain two instances of the same person.
      if(references.some(anchor=>entries.has(anchor.entryId)))continue
      const candidates=references
      let total=0
      for(const node of cluster){
        let top=-1
        for(const anchor of candidates)
          if(node.vector.length===anchor.vector.length)
            top=Math.max(top,cosineSimilarity(node.vector,anchor.vector))
        total+=top
      }
      const score=total/cluster.length
      if(score>best){runner=best;best=score;bestId=personId}
      else if(score>runner)runner=score
    }
    if(bestId&&best>=1-maxDistance&&best-runner>=0.055){
      grouped.set(bestId,[...(grouped.get(bestId)??[]),...cluster.map(node=>node.faceId)])
    }else if(cluster.length>=minFaceCount){
      create.push({personId:null,faceIds:cluster.map(node=>node.faceId)})
    }
  }
  return [
    ...[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b))
      .map(([personId,faceIds])=>({personId,faceIds})),
    ...create
  ]
}

/** Includes anonymous faces that do not meet the minimum group size. */
export function totalAnonymousClusters(faces:FaceRecord[],maxDistance=0.5,minFaceCount=3):number{
  const assigned=faces.filter(face=>!face.person_id&&parseEmbedding(face.embedding))
  const groups=suggestFaceGroups(faces,maxDistance,minFaceCount)
  const groupedFaces=groups.reduce((n,group)=>n+group.faceIds.length,0)
  return groups.filter(group=>!group.personId).length+assigned.length-groupedFaces
}
