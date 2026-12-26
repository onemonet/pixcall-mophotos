import {DEFAULT_FACE_MODEL,DEFAULT_FACE_MODEL_DOWNLOAD_SOURCE,FACE_MODEL_DOWNLOAD_SOURCE_IDS,FACE_MODEL_IDS,faceModelTotalSize,type FaceModelDownloadSource,type FaceModelId} from './modelAssets.ts'

export const FACE_SETTING_LIMITS={
  minDetectionThreshold:{min:0,max:1,step:0.01,fallback:0.7},
  maxRecognitionThreshold:{min:0,max:2,step:0.01,fallback:0.5},
  minRecognitionCount:{min:2,max:Number.MAX_SAFE_INTEGER,step:1,fallback:3}
} as const

export const FACE_SETTINGS_STORAGE='face.settings.v1'
export type FaceSettings={
  enabled:boolean;model:FaceModelId;downloadSource:FaceModelDownloadSource;minDetectionThreshold:number;maxRecognitionThreshold:number;minRecognitionCount:number
}
export const DEFAULT_FACE_SETTINGS:FaceSettings={
  enabled:false,model:DEFAULT_FACE_MODEL,downloadSource:DEFAULT_FACE_MODEL_DOWNLOAD_SOURCE,
  minDetectionThreshold:FACE_SETTING_LIMITS.minDetectionThreshold.fallback,
  maxRecognitionThreshold:FACE_SETTING_LIMITS.maxRecognitionThreshold.fallback,
  minRecognitionCount:FACE_SETTING_LIMITS.minRecognitionCount.fallback
}
export function normalizeFaceNumber(key:keyof typeof FACE_SETTING_LIMITS,value:unknown,fallback:number=FACE_SETTING_LIMITS[key].fallback){
  const limits=FACE_SETTING_LIMITS[key]
  const number=typeof value==='number'?value:typeof value==='string'&&value.trim()?Number(value):Number.NaN
  if(!Number.isFinite(number))return fallback
  const bounded=Math.max(limits.min,Math.min(limits.max,number))
  return limits.step===1?Math.floor(bounded):Math.round(bounded*100)/100
}
export function faceModelSizeLabel(model:FaceModelId){return `≈ ${Math.round(faceModelTotalSize(model)/1_000_000)} MB`}
export function parseFaceSettings(raw:string|null):FaceSettings{
  if(!raw)return {...DEFAULT_FACE_SETTINGS}
  try{
    const value=JSON.parse(raw) as Record<string,unknown>
    const model=FACE_MODEL_IDS.includes(value.model as FaceModelId)?value.model as FaceModelId:DEFAULT_FACE_MODEL
    const downloadSource=FACE_MODEL_DOWNLOAD_SOURCE_IDS.includes(value.downloadSource as FaceModelDownloadSource)
      ?value.downloadSource as FaceModelDownloadSource:DEFAULT_FACE_MODEL_DOWNLOAD_SOURCE
    return {
      enabled:typeof value.enabled==='boolean'?value.enabled:DEFAULT_FACE_SETTINGS.enabled,
      model,downloadSource,
      minDetectionThreshold:normalizeFaceNumber('minDetectionThreshold',value.minDetectionThreshold),
      maxRecognitionThreshold:normalizeFaceNumber('maxRecognitionThreshold',value.maxRecognitionThreshold),
      minRecognitionCount:normalizeFaceNumber('minRecognitionCount',value.minRecognitionCount)
    }
  }catch{return {...DEFAULT_FACE_SETTINGS}}
}
