/**
 * Pixcall-local ONNX inference. Selected face packs are hash-verified and
 * loaded from the plugin page's IndexedDB cache.
 * Runtime: <plugin>/wasm/ort-wasm-simd-threaded.{mjs,wasm}
 *
 * Model weights and embeddings are never stored in Pixcall's photo library.
 */
import type * as Ort from 'onnxruntime-web/webgpu'
type OrtModule=typeof Ort
import {decodeScrfd} from './detectorMath.ts'
import {arcFaceTransform} from './alignment.ts'
import type {FaceResult} from './schema.ts'
import {readCachedFaceModel,type FaceModelId,type FaceModelFile} from './modelAssets.ts'

const WASM_DIR='./wasm/'
const INPUT_SIZE=640
let modelPromise:Promise<{det:Ort.InferenceSession;rec:Ort.InferenceSession;ort:OrtModule;backend:string}>|null=null
let loadedModel:FaceModelId|null=null

export function faceAssets(){
  return {wasm:new URL(WASM_DIR,document.baseURI).href}
}
async function modelBytes(model:FaceModelId,file:FaceModelFile):Promise<ArrayBuffer>{
  const cached=await readCachedFaceModel(model,file)
  if(!cached)throw new Error('请先下载所选人脸模型')
  return cached
}
async function releaseCurrentModels(){
  const previous=modelPromise
  modelPromise=null;loadedModel=null
  const sessions=await previous?.catch(()=>null)
  if(sessions)await Promise.all([sessions.det.release().catch(()=>{}),sessions.rec.release().catch(()=>{})])
}
export async function releaseFaceModels(){await releaseCurrentModels()}
export function faceModelKey(model:FaceModelId,detectionThreshold:number){
  return model+'_arcface_v2_det_'+detectionThreshold.toFixed(2)
}
export async function loadFaceModels(model:FaceModelId='buffalo_s'):Promise<{det:Ort.InferenceSession;rec:Ort.InferenceSession;ort:OrtModule;backend:string}>{
  if(modelPromise&&loadedModel!==model)await releaseCurrentModels()
  if(!modelPromise){
    loadedModel=model
    modelPromise=(async()=>{
      const assets=faceAssets()
      const [detBytes,recBytes]=await Promise.all([
        modelBytes(model,'detection'),modelBytes(model,'recognition')
      ])
      const create=async(ort:OrtModule,providers:string[])=>{
        ort.env.wasm.wasmPaths=assets.wasm
        // Multi-threaded WASM needs SharedArrayBuffer, which the host CSP
        // may disable; only enable it when cross-origin isolated. Half the
        // logical cores, capped at 8, leaves headroom for UI and host.
        ort.env.wasm.numThreads=globalThis.crossOriginIsolated
          ? Math.max(1,Math.min(8,Math.floor((navigator.hardwareConcurrency||2)/2)))
          : 1
        ort.env.wasm.proxy=false
        const options:Ort.InferenceSession.SessionOptions={executionProviders:providers,graphOptimizationLevel:'all'}
        const det=await ort.InferenceSession.create(detBytes,options)
        try{
          const rec=await ort.InferenceSession.create(recBytes,options)
          return {det,rec,ort,backend:providers[0]==='webgpu'?'WebGPU':'WASM ×'+ort.env.wasm.numThreads}
        }catch(error){await det.release();throw error}
      }
      // Prefer GPU when the host WebView exposes a WebGPU adapter. The
      // webgpu and wasm bundles are separate modules: a failed WebGPU
      // init poisons its WASM runtime, so fallback must load the plain
      // wasm bundle fresh instead of reusing the webgpu one.
      const gpu=(navigator as Navigator&{gpu?:{requestAdapter():Promise<unknown>}}).gpu
      if(gpu){
        try{
          const adapter=await gpu.requestAdapter()
          if(adapter){
            const ort=await import('onnxruntime-web/webgpu') as OrtModule
            const sessions=await create(ort,['webgpu'])
            console.info('[MoPhotos] face inference backend: webgpu')
            return sessions
          }
        }catch(error){
          console.info('[MoPhotos] WebGPU unavailable, falling back to wasm',error)
        }
      }
      const ort=await import('onnxruntime-web/wasm') as OrtModule
      const sessions=await create(ort,['wasm'])
      console.info('[MoPhotos] face inference backend: wasm threads='+ort.env.wasm.numThreads)
      return sessions
    })().catch(error=>{if(loadedModel===model){modelPromise=null;loadedModel=null}throw error})
  }
  return modelPromise
}
function tensorFloats(tensor:Ort.Tensor):Float32Array{
  if(tensor.data instanceof Float32Array)return tensor.data
  throw new Error('人脸模型输出不是 Float32 数据')
}
function rgbToChw(image:ImageData,size:number,order:'rgb'|'bgr'){
  const output=new Float32Array(3*size*size),plane=size*size
  for(let i=0;i<plane;i++){
    const src=i*4
    const red=(image.data[src]-127.5)/128
    const green=(image.data[src+1]-127.5)/128
    const blue=(image.data[src+2]-127.5)/128
    output[i]=order==='rgb'?red:blue
    output[i+plane]=green
    output[i+2*plane]=order==='rgb'?blue:red
  }
  return output
}
function embedString(floats:Float32Array):string{
  let norm=0
  for(const f of floats)norm+=f*f
  norm=Math.sqrt(norm)
  if(!norm||!Number.isFinite(norm))throw new Error('人脸特征向量无效')
  const data=new Float32Array(floats.length)
  for(let i=0;i<floats.length;i++)data[i]=floats[i]/norm
  const bytes=new Uint8Array(data.buffer)
  let raw=''
  for(let i=0;i<bytes.length;i++)raw+=String.fromCharCode(bytes[i])
  return btoa(raw)
}
export async function processFaceImage(blob:Blob,signal:AbortSignal,model:FaceModelId,detectionThreshold:number):Promise<FaceResult[]>{
  signal.throwIfAborted()
  const models=await loadFaceModels(model)
  signal.throwIfAborted()
  const bitmap=await createImageBitmap(blob,{imageOrientation:'from-image'})
  try{
    const scale=INPUT_SIZE/Math.max(bitmap.width,bitmap.height)
    const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale))
    const canvas=document.createElement('canvas');canvas.width=INPUT_SIZE;canvas.height=INPUT_SIZE
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    if(!ctx)throw new Error('无法初始化人脸检测画布')
    ctx.drawImage(bitmap,0,0,width,height)
    const image=ctx.getImageData(0,0,INPUT_SIZE,INPUT_SIZE)
    const name=models.det.inputNames[0]
    const outputs=await models.det.run({[name]:new models.ort.Tensor('float32',rgbToChw(image,INPUT_SIZE,'bgr'),[1,3,INPUT_SIZE,INPUT_SIZE])})
    const arrays=models.det.outputNames.map(name=>tensorFloats(outputs[name]))
    const faces=decodeScrfd(arrays,INPUT_SIZE,bitmap.width,bitmap.height,scale,detectionThreshold)
    const results:FaceResult[]=[]
    const aligned=document.createElement('canvas');aligned.width=112;aligned.height=112
    const alignedCtx=aligned.getContext('2d',{willReadFrequently:true})
    if(!alignedCtx)throw new Error('无法初始化人脸特征画布')
    for(const box of faces){
      signal.throwIfAborted()
      if(!box.landmarks||box.landmarks.length!==5)continue
      // The MobileFaceNet embedding model expects ArcFace-aligned eyes/nose/mouth.
      // Bounding-box squashing distorts identity features, especially rotated faces.
      const tx=arcFaceTransform(box.landmarks)
      alignedCtx.setTransform(1,0,0,1,0,0)
      alignedCtx.clearRect(0,0,112,112)
      alignedCtx.setTransform(tx.a,tx.b,tx.c,tx.d,tx.e,tx.f)
      alignedCtx.drawImage(bitmap,0,0)
      alignedCtx.setTransform(1,0,0,1,0,0)
      const rgb=alignedCtx.getImageData(0,0,112,112)
      const output=await models.rec.run({
        [models.rec.inputNames[0]]:new models.ort.Tensor('float32',rgbToChw(rgb,112,'rgb'),[1,3,112,112])
      })
      results.push({...box,embedding:embedString(tensorFloats(output[models.rec.outputNames[0]]))})
    }
    return results
  }finally{bitmap.close()}
}
