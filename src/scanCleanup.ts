/** Delayed database garbage collection. Never use the selected folder or
 * filtered photo list to decide whether a DB row is stale: a photo can move
 * between folders without changing its Pixcall entry ID.
 */
export type ResourcePage={
  entries:{id:string;isDeleted?:boolean}[]
  hasMore?:boolean
  nextCursor:string|null
}
export type ResourceLookup={id:string;isDeleted?:boolean}
export type CleanupResources={
  list:(options:{limit:number;cursor?:string})=>Promise<ResourcePage>
  getByIds:(ids:string[])=>Promise<ResourceLookup[]>
}
export type CleanupDecision={deletable:string[];liveCount:number;checked:number}
const PAGE_SIZE=200
const LOOKUP_BATCH=100

/** Fail closed: incomplete/corrupted pagination or lookup failures throw before
 * any IDs are offered for deletion. getByIds must be allowed to return trash
 * entries; an isDeleted row is always retained for possible recovery.
 */
export async function findPermanentlyMissingIds(
  trackedIds:string[],
  source:CleanupResources,
  verify:()=>Promise<void>,
  signal?:AbortSignal
):Promise<CleanupDecision>{
  if(trackedIds.some(id=>typeof id!=='string'||!id))throw new Error('Invalid tracked Pixcall ID')
  const liveIds=new Set<string>()
  const cursors=new Set<string>()
  let cursor:string|undefined
  let pageCount=0
  do{
    signal?.throwIfAborted()
    await verify()
    const page=await source.list({limit:PAGE_SIZE,cursor})
    if(!page||!Array.isArray(page.entries)||!('nextCursor'in page))throw new Error('Incomplete Pixcall library listing')
    if(page.entries.length>PAGE_SIZE)throw new Error('Invalid Pixcall library page')
    for(const entry of page.entries){
      if(!entry||typeof entry.id!=='string'||!entry.id)throw new Error('Invalid Pixcall entry')
      liveIds.add(entry.id) // includes in-trash entries if the host lists them
    }
    if(page.hasMore&&!page.nextCursor)throw new Error('Pixcall library listing was truncated')
    if(page.nextCursor!==null&&(typeof page.nextCursor!=='string'||!page.nextCursor))throw new Error('Invalid Pixcall library cursor')
    const next=page.nextCursor??undefined
    if(next&&cursors.has(next))throw new Error('Pixcall library cursor repeated')
    if(next)cursors.add(next)
    cursor=next
    if(++pageCount>100000)throw new Error('Pixcall library listing exceeded safe page limit')
  }while(cursor)
  // A transient empty library response must not wipe a previously populated DB.
  if(!liveIds.size)return {deletable:[],liveCount:0,checked:0}
  const missing=[...new Set(trackedIds)].filter(id=>!liveIds.has(id))
  const remaining=new Set(missing)
  for(let i=0;i<missing.length;i+=LOOKUP_BATCH){
    signal?.throwIfAborted()
    await verify()
    const batch=missing.slice(i,i+LOOKUP_BATCH)
    const found=await source.getByIds(batch)
    if(!Array.isArray(found))throw new Error('Pixcall resource lookup incomplete')
    for(const entry of found){
      if(!entry||typeof entry.id!=='string'||!batch.includes(entry.id))throw new Error('Unexpected Pixcall lookup result')
      remaining.delete(entry.id)
    }
  }
  signal?.throwIfAborted()
  await verify()
  return {deletable:[...remaining],liveCount:liveIds.size,checked:missing.length}
}
