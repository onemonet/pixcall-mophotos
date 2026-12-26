import type {PluginContext} from 'pixcall'
import {normalizePath} from './core.ts'

export function isWindows(context:PluginContext){
  return /^(?:windows|win32)$/i.test(context.env.platform)
}

// Both paths must be absolute host paths. Reject dot segments rather than trying
// to resolve them in JavaScript: that would be unsafe with links and aliases.
function rootKey(path:string,windows:boolean){
  if(!path||path.includes('\0'))return null
  const raw=windows?path.replace(/\\/g,'/'):path
  if(windows?!/^(?:[a-z]:\/|\/\/)/i.test(raw):!raw.startsWith('/'))return null
  const key=normalizePath(raw,windows)
  if(windows&&!/^(?:[a-z]:(?:\/|$)|\/\/[^/?]+\/[^/]+)/.test(key))return null
  if(key.split('/').some(part=>part==='.'||part==='..'))return null
  return key
}

export function matchesLibraryPath(context:PluginContext,actual:string){
  const windows=isWindows(context)
  const expected=rootKey(context.library.path,windows)
  return expected!==null&&rootKey(actual,windows)===expected
}

export function sameLibrary(context:PluginContext,current:PluginContext|null|undefined){
  return !!current&&isWindows(current)===isWindows(context)&&matchesLibraryPath(context,current.library.path)
}
