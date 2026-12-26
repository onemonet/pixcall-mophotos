import {spawn,spawnSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const HOST='127.0.0.1'
const VITE='node_modules/vite/bin/vite.js'
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function chromeBinary(){
  const paths=[process.env.CHROME_BIN,
    ...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(dir=>[
      join(dir,'Google','Chrome','Application','chrome.exe'),join(dir,'Microsoft','Edge','Application','msedge.exe')
    ]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium','/usr/bin/google-chrome']
  const chrome=paths.find(path=>path&&existsSync(path))
  if(!chrome)throw new Error('Chrome/Edge not found. Set CHROME_BIN to a local browser executable.')
  return chrome
}
async function freePort(){
  const server=createServer()
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,HOST,resolve))
  const {port}=server.address()
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))
  return port
}
async function waitFor(find,description,child){
  for(let i=0;i<100;i++){
    if(child?.exitCode!=null)throw new Error(description+' exited with '+child.exitCode)
    try{const result=await find();if(result)return result}catch{}
    await sleep(125)
  }
  throw new Error(description+' not available')
}

export async function runChromeSmoke(options,work){
  const chrome=chromeBinary()
  const root=mkdtempSync(join(tmpdir(),'dodophotos-smoke-')), profile=join(root,'chrome')
  let preview,child,websocket
  try{
    const port=await freePort()
    const base='http://'+HOST+':'+port, url=base+(options.path??'/')
    const config=options.config?['--config',options.config]:[]
    const out=options.config?join(root,'dist'):process.env.DODOPHOTOS_SMOKE_DIST
    const output=out?['--outDir',out]:[]
    if(options.config){
      const built=spawnSync(process.execPath,[VITE,'build','--configLoader','runner',...config,...output],{encoding:'utf8',timeout:60000})
      if(built.status!==0)throw new Error('Smoke fixture build failed: '+(built.stderr||built.stdout||built.error))
    }
    preview=spawn(process.execPath,[VITE,'preview','--configLoader','runner',...config,...output,'--host',HOST,'--port',String(port),'--strictPort'],{stdio:'ignore'})
    await waitFor(async()=>{const res=await fetch(url,{signal:AbortSignal.timeout(500)});return res.ok},'Vite preview',preview)
    child=spawn(chrome,['--headless=new','--no-first-run','--disable-gpu','--disable-background-networking','--disable-component-update','--remote-debugging-address='+HOST,'--remote-debugging-port=0','--window-size=1480,900','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'})
    const debugPort=await waitFor(()=>Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/,1)[0]),'Chrome debugger',child)
    const tab=await waitFor(async()=>{
      const res=await fetch('http://'+HOST+':'+debugPort+'/json/list',{signal:AbortSignal.timeout(500)})
      const tabs=await res.json();return tabs.find(item=>item.type==='page'&&item.webSocketDebuggerUrl)
    },'Headless tab',child)
    websocket=new WebSocket(tab.webSocketDebuggerUrl)
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('CDP connection timeout')),4000)
      websocket.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true})
      websocket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('CDP connection failed'))},{once:true})
    })
    let messageId=0
    const pending=new Map()
    function call(method,params={}){
      const id=++messageId
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method))},10000)
        pending.set(id,data=>{clearTimeout(timer);if(data.error)reject(new Error(method+': '+JSON.stringify(data.error)));else resolve(data.result)})
        websocket.send(JSON.stringify({id,method,params}))
      })
    }
    websocket.onmessage=event=>{
      const data=JSON.parse(event.data)
      if(data.id&&pending.has(data.id)){const finish=pending.get(data.id);pending.delete(data.id);finish(data);return}
      if(data.method==='Fetch.requestPaused'){
        const {requestId,request}=data.params
        const allowed=request.url.startsWith(base+'/')||/^(data|blob|about):/.test(request.url)
        const action=allowed?call('Fetch.continueRequest',{requestId}):call('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'})
        void action.catch(()=>{})
      }
      if(options.logErrors&&(data.method==='Runtime.exceptionThrown'||(data.method==='Log.entryAdded'&&data.params?.entry?.level==='error')))
        console.log('CHROME ERROR',data.method,JSON.stringify(data.params).slice(0,1200))
    }
    async function evaluate(expression){
      const result=await call('Runtime.evaluate',{expression,returnByValue:true})
      if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
      return result.result.value
    }
    await call('Runtime.enable')
    if(options.logErrors)await call('Log.enable')
    // Smoke tests use fixtures only. Never download model weights or send test coordinates externally.
    await call('Fetch.enable',{patterns:[{urlPattern:'*'}]})
    await call('Page.navigate',{url})
    await waitFor(()=>evaluate('document.readyState === "complete"'),'Plugin page',child)
    await work({call,evaluate,sleep,url})
  }finally{
    websocket?.close();child?.kill();preview?.kill()
    await sleep(250)
    rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:125})
  }
}
