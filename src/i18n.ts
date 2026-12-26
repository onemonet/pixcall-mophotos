import zh from '../l10n/zh-CN.json'
import en from '../l10n/en.json'
import tw from '../l10n/zh-TW.json'
let locale='zh-CN'
export function setLocale(value:string){locale=value;document.documentElement.lang=value}
export function t(key:string){const dictionary=locale==='zh-TW'||locale==='zh-HK'?tw:locale.startsWith('zh')?zh:en;return (dictionary as Record<string,string>)[key]??key}
