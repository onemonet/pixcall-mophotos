/**
 * Avatar previews are cached by the plugin page (IndexedDB, with in-memory
 * fallback). Pixcall SDK 0.2.1 doesn't provide a file-write API for the plugin
 * install directory. Never write previews into the user's photo library.
 */
const MEMORY_LIMIT=280
const memory=new Map<string,string>()
const DB_NAME='dodophotos-face-avatar-cache-v1'
const STORE_NAME='previews'
let openPromise:Promise<IDBDatabase|null>|undefined
const clearedLibraries=new Map<string,number>()
const clearedEntries=new Map<string,number>()

function database():Promise<IDBDatabase|null>{
  if(!openPromise){
    openPromise=new Promise(resolve=>{
      if(typeof indexedDB==='undefined'){resolve(null);return}
      try{
        const request=indexedDB.open(DB_NAME,1)
        request.onupgradeneeded=()=>request.result.createObjectStore(STORE_NAME)
        request.onsuccess=()=>resolve(request.result)
        request.onerror=()=>resolve(null)
        request.onblocked=()=>resolve(null)
      }catch{resolve(null)}
    })
  }
  return openPromise
}
export function cachedAvatarKey(library:string,entryId:string,hash:string,faceId:string,modelKey:string,rect:string){
  return [library,entryId,hash,faceId,modelKey,rect].join('|')
}
function cacheIdentity(key:string):{library:string;entryId:string}{
  // The final five fields never contain '|'; paths on macOS can.
  const fields=key.split('|')
  return {library:fields.slice(0,-5).join('|'),entryId:fields.at(-5)??''}
}
function entryKey(library:string,entryId:string){return JSON.stringify([library,entryId])}
export function avatarCacheGeneration(key:string):string{
  const {library,entryId}=cacheIdentity(key)
  return (clearedLibraries.get(library)??0)+':'+(clearedEntries.get(entryKey(library,entryId))??0)
}
export async function loadCachedAvatar(key:string,generation=avatarCacheGeneration(key)):Promise<string|null>{
  if(generation!==avatarCacheGeneration(key))return null
  const cached=memory.get(key)
  if(cached){memory.delete(key);memory.set(key,cached);return cached}
  const db=await database()
  if(!db)return null
  return new Promise(resolve=>{
    try{
      const request=db.transaction(STORE_NAME,'readonly').objectStore(STORE_NAME).get(key)
      request.onsuccess=()=>{
        const value=generation===avatarCacheGeneration(key)&&typeof request.result==='string'?request.result:null
        if(value)cacheInMemory(key,value)
        resolve(value)
      }
      request.onerror=()=>resolve(null)
    }catch{resolve(null)}
  })
}
function cacheInMemory(key:string,value:string){
  if(memory.has(key))memory.delete(key)
  memory.set(key,value)
  if(memory.size>MEMORY_LIMIT)memory.delete(memory.keys().next().value!)
}
export async function saveCachedAvatar(key:string,dataUrl:string,generation=avatarCacheGeneration(key)):Promise<void>{
  if(generation!==avatarCacheGeneration(key))return
  cacheInMemory(key,dataUrl)
  const db=await database()
  if(!db||generation!==avatarCacheGeneration(key))return
  await new Promise<void>(resolve=>{
    try{
      const request=db.transaction(STORE_NAME,'readwrite').objectStore(STORE_NAME).put(dataUrl,key)
      request.onsuccess=()=>resolve()
      request.onerror=()=>resolve()
    }catch{resolve()}
  })
}

/** Remove only previews belonging to the requested library (and optional entries). */
export async function clearCachedAvatars(library:string,entryIds?:ReadonlySet<string>):Promise<void>{
  if(entryIds){
    if(!entryIds.size)return
    for(const id of entryIds){
      const key=entryKey(library,id)
      clearedEntries.set(key,(clearedEntries.get(key)??0)+1)
    }
  }else clearedLibraries.set(library,(clearedLibraries.get(library)??0)+1)
  function matches(key:string){
    const id=cacheIdentity(key)
    return id.library===library&&(!entryIds||entryIds.has(id.entryId))
  }
  for(const key of memory.keys())if(matches(key))memory.delete(key)
  const db=await database()
  if(!db){
    if(typeof indexedDB!=='undefined')throw new Error('Cannot open the face preview cache')
    return
  }
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE_NAME,'readwrite')
    const request=tx.objectStore(STORE_NAME).openCursor()
    request.onsuccess=()=>{
      const cursor=request.result
      if(!cursor)return
      if(typeof cursor.key==='string'&&matches(cursor.key))cursor.delete()
      cursor.continue()
    }
    tx.oncomplete=()=>resolve()
    tx.onerror=()=>reject(tx.error??new Error('Cannot remove cached face previews'))
    tx.onabort=()=>reject(tx.error??new Error('Face preview cleanup was interrupted'))
  })
}
