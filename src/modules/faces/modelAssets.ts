export const FACE_MODEL_ASSETS={
  antelopev2:{
    detection:{path:'/immich-app/antelopev2/resolve/main/detection/model.onnx',sha256:'5838f7fe053675b1c7a08b633df49e7af5495cee0493c7dcf6697200b85b5b91',size:16_900_000},
    recognition:{path:'/immich-app/antelopev2/resolve/main/recognition/model.onnx',sha256:'4ab1d6435d639628a6f3e5008dd4f929edf4c4124b1a7169e1048f9fef534cdf',size:261_000_000}
  },
  buffalo_l:{
    detection:{path:'/immich-app/buffalo_l/resolve/main/detection/model.onnx',sha256:'5838f7fe053675b1c7a08b633df49e7af5495cee0493c7dcf6697200b85b5b91',size:16_900_000},
    recognition:{path:'/immich-app/buffalo_l/resolve/main/recognition/model.onnx',sha256:'4c06341c33c2ca1f86781dab0e829f88ad5b64be9fba56e56bc9ebdefc619e43',size:174_000_000}
  },
  buffalo_m:{
    detection:{path:'/immich-app/buffalo_m/resolve/main/detection/model.onnx',sha256:'041f73f47371333d1d17a6fee6c8ab4e6aecabefe398ff32cca4e2d5eaee0af9',size:3_290_000},
    recognition:{path:'/immich-app/buffalo_m/resolve/main/recognition/model.onnx',sha256:'4c06341c33c2ca1f86781dab0e829f88ad5b64be9fba56e56bc9ebdefc619e43',size:174_000_000}
  },
  buffalo_s:{
    detection:{path:'/immich-app/buffalo_s/resolve/main/detection/model.onnx',sha256:'5e4447f50245bbd7966bd6c0fa52938c61474a04ec7def48753668a9d8b4ea3a',size:2_520_000},
    recognition:{path:'/immich-app/buffalo_s/resolve/main/recognition/model.onnx',sha256:'9cc6e4a75f0e2bf0b1aed94578f144d15175f357bdc05e815e5c4a02b319eb4f',size:13_600_000}
  }
} as const

export const FACE_MODEL_DOWNLOAD_SOURCES={
  huggingface:'https://huggingface.co',
  hfMirror:'https://hf-mirror.com'
} as const
export type FaceModelDownloadSource=keyof typeof FACE_MODEL_DOWNLOAD_SOURCES
export const FACE_MODEL_DOWNLOAD_SOURCE_IDS=Object.keys(FACE_MODEL_DOWNLOAD_SOURCES) as FaceModelDownloadSource[]
export const DEFAULT_FACE_MODEL_DOWNLOAD_SOURCE:FaceModelDownloadSource='huggingface'

export type FaceModelId=keyof typeof FACE_MODEL_ASSETS
export type FaceModelFile='detection'|'recognition'
export const FACE_MODEL_IDS=Object.keys(FACE_MODEL_ASSETS) as FaceModelId[]
export const DEFAULT_FACE_MODEL:FaceModelId='buffalo_s'
export function faceModelTotalSize(model:FaceModelId){
  const definition=FACE_MODEL_ASSETS[model]
  return definition.detection.size+definition.recognition.size
}
export function faceModelFileUrl(source:FaceModelDownloadSource,model:FaceModelId,file:FaceModelFile){
  return FACE_MODEL_DOWNLOAD_SOURCES[source]+FACE_MODEL_ASSETS[model][file].path
}
export type FaceModelDownloadProgress={file:number;files:number;name:FaceModelFile;loaded:number;total:number}

const DB_NAME='dodophotos-face-models-v1'
const STORE_NAME='onnx'
let dbPromise:Promise<IDBDatabase>|null=null
const downloads=new Map<FaceModelId,{promise:Promise<void>;signal?:AbortSignal}>()

function database():Promise<IDBDatabase>{
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    if(typeof indexedDB==='undefined'){reject(new Error('当前环境不支持模型缓存'));return}
    try{
      const request=indexedDB.open(DB_NAME,1)
      request.onupgradeneeded=()=>request.result.createObjectStore(STORE_NAME)
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>{dbPromise=null;reject(request.error??new Error('无法打开模型缓存'))}
      request.onblocked=()=>{dbPromise=null;reject(new Error('模型缓存被其他窗口占用'))}
    }catch(error){dbPromise=null;reject(error)}
  })
  return dbPromise
}

function assetKey(model:FaceModelId,file:FaceModelFile){return model+':'+file}
export async function readCachedFaceModel(model:FaceModelId,file:FaceModelFile):Promise<ArrayBuffer|null>{
  const db=await database()
  return new Promise((resolve,reject)=>{
    const request=db.transaction(STORE_NAME,'readonly').objectStore(STORE_NAME).get(assetKey(model,file))
    request.onsuccess=()=>resolve(request.result instanceof ArrayBuffer?request.result:null)
    request.onerror=()=>reject(request.error??new Error('读取模型缓存失败'))
  })
}
/** Check the model cache without loading large files into memory. */
export async function listDownloadedFaceModels():Promise<FaceModelId[]>{
  const db=await database()
  const store=db.transaction(STORE_NAME,'readonly').objectStore(STORE_NAME)
  const keys=await new Promise<IDBValidKey[]>((resolve,reject)=>{
    const request=store.getAllKeys()
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error??new Error('无法检查模型缓存'))
  })
  const available=new Set(keys.map(String))
  return FACE_MODEL_IDS.filter(model=>available.has(assetKey(model,'detection'))&&available.has(assetKey(model,'recognition')))
}

async function saveCachedFaceModel(model:FaceModelId,file:FaceModelFile,bytes:ArrayBuffer):Promise<void>{
  const db=await database()
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE_NAME,'readwrite')
    tx.objectStore(STORE_NAME).put(bytes,assetKey(model,file))
    tx.oncomplete=()=>resolve()
    tx.onerror=()=>reject(tx.error??new Error('保存模型缓存失败'))
    tx.onabort=()=>reject(tx.error??new Error('保存模型缓存失败'))
  })
}
async function removeCachedFaceModel(model:FaceModelId,file:FaceModelFile):Promise<void>{
  const db=await database()
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE_NAME,'readwrite')
    tx.objectStore(STORE_NAME).delete(assetKey(model,file))
    tx.oncomplete=()=>resolve()
    tx.onerror=()=>reject(tx.error??new Error('删除模型缓存失败'))
    tx.onabort=()=>reject(tx.error??new Error('删除模型缓存失败'))
  })
}
async function sha256(bytes:ArrayBuffer):Promise<string>{
  if(typeof crypto==='undefined'||!crypto.subtle)throw new Error('当前环境不支持模型完整性校验')
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return [...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('')
}
async function readResponse(response:Response,estimatedSize:number,report:(loaded:number,total:number)=>void,signal?:AbortSignal):Promise<ArrayBuffer>{
  const total=Number(response.headers.get('content-length'))||estimatedSize
  if(total>1024*1024*1024)throw new Error('模型文件超过 1 GiB，已中止下载')
  if(!response.body){
    const bytes=await response.arrayBuffer()
    report(bytes.byteLength,total)
    return bytes
  }
  let bytes=new Uint8Array(total),length=0
  const reader=response.body.getReader()
  try{
    while(true){
      signal?.throwIfAborted()
      const {done,value}=await reader.read()
      if(done)break
      if(length+value.length>bytes.length){
        const expanded=new Uint8Array(Math.max(length+value.length,bytes.length*2))
        expanded.set(bytes.subarray(0,length));bytes=expanded
      }
      bytes.set(value,length);length+=value.length;report(length,total)
    }
  }finally{reader.releaseLock()}
  return length===bytes.byteLength?bytes.buffer:bytes.slice(0,length).buffer
}

async function download(model:FaceModelId,source:FaceModelDownloadSource,onProgress:(progress:FaceModelDownloadProgress)=>void,signal?:AbortSignal){
  const definition=FACE_MODEL_ASSETS[model],files:FaceModelFile[]=['detection','recognition']
  for(let index=0;index<files.length;index++){
    signal?.throwIfAborted()
    const name=files[index],file=definition[name]
    const cached=await readCachedFaceModel(model,name)
    if(cached){
      if(await sha256(cached)===file.sha256){
        onProgress({file:index+1,files:files.length,name,loaded:file.size,total:file.size})
        continue
      }
      await removeCachedFaceModel(model,name)
    }
    const response=await fetch(faceModelFileUrl(source,model,name),{signal,cache:'force-cache',credentials:'omit'})
    if(!response.ok)throw new Error('模型下载失败（HTTP '+response.status+'）')
    const bytes=await readResponse(response,file.size,(loaded,total)=>onProgress({file:index+1,files:files.length,name,loaded,total}),signal)
    if(bytes.byteLength<100_000||await sha256(bytes)!==file.sha256)
      throw new Error('模型文件校验失败：'+name)
    signal?.throwIfAborted()
    await saveCachedFaceModel(model,name,bytes)
    onProgress({file:index+1,files:files.length,name,loaded:bytes.byteLength,total:bytes.byteLength})
  }
}
export function downloadFaceModel(model:FaceModelId,source:FaceModelDownloadSource,onProgress:(progress:FaceModelDownloadProgress)=>void,signal?:AbortSignal):Promise<void>{
  const existing=downloads.get(model)
  if(existing&&!existing.signal?.aborted)return existing.promise
  if(existing)downloads.delete(model)
  let promise:Promise<void>
  promise=download(model,source,onProgress,signal).finally(()=>{
    if(downloads.get(model)?.promise===promise)downloads.delete(model)
  })
  downloads.set(model,{promise,signal})
  return promise
}
