import type {Entry,PluginContext} from 'pixcall'

/** No SDK calls or image reads: derive media URLs from the current Pixcall view. */
export function urls(context:PluginContext,entry:Entry) {
  const base=context.library.fileServer?.replace(/\/+$/,'')
  const current=context.current?.entry?.id===entry.id?context.current:null
  return {
    original:current?.originalUrl || current?.masterUrl || (base?`${base}/masters/${encodeURIComponent(entry.id)}`:''),
    thumb:current?.thumbUrl || (base&&entry.contentHash&&entry.hasThumb?`${base}/thumbs/${encodeURIComponent(entry.contentHash)}?thumb=${entry.hasThumb}`:'')
  }
}
