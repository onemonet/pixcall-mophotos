import {runChromeSmoke} from './smoke-chrome.mjs'

await runChromeSmoke({},async({call,evaluate,sleep})=>{
  await sleep(1600)
  const nav=await evaluate(`(()=>[...document.querySelectorAll('nav button')].map(b=>b.getAttribute('aria-label')))()`)
  console.log('SIDEBAR ACTIONS:',JSON.stringify(nav))
  for(const name of ['照片','探索','地图','人物','设置']){
    if(!nav.includes(name))throw Error('Sidebar is missing '+name)
  }
  if(nav.includes('任务管理'))throw Error('Removed task manager still visible')
  async function clickButton(label){
    const expression=`(()=>{
      const b=document.querySelector('nav button[aria-label="'+NAME+'"]')
      b?.click();return !!b
    })()`.replace('NAME',JSON.stringify(label))
    if(!await evaluate(expression))throw Error('Cannot click '+label)
  }
  async function verifyDialog(title){
    const found=await evaluate(`(()=>{
      const node=document.querySelector('[role="dialog"][aria-label="'+NAME+'"]')
      if(!node)return null
      const rect=node.getBoundingClientRect()
      return {width:rect.width,x:rect.x,windowWidth:innerWidth,visible:rect.width>200&&rect.height>100}
    })()`.replace('NAME',JSON.stringify(title)))
    console.log('DIALOG',title,JSON.stringify(found))
    if(!found?.visible||Math.abs(found.x+found.width/2-found.windowWidth/2)>35)throw Error(title+' is not centered')
  }
  await clickButton('设置')
  await sleep(250)
  await verifyDialog('设置')
  const body=await evaluate(`(()=>{
    const node=document.querySelector('[role="dialog"][aria-label="设置"]')
    return {
      folder:!!node.querySelector('[data-testid="folder-tree-trigger"]'),
      labels:node.innerText.slice(0,650),
      noTasks:!document.querySelector('[role="dialog"][aria-label="任务管理"]')
    }
  })()`)
  console.log('SETTINGS:',JSON.stringify(body))
  if(!body.folder||!body.noTasks||!body.labels.includes('相册文件夹'))throw Error('Settings content is missing')
  if(!body.labels.includes('此文件夹及子文件夹'))throw Error('Shared folder scope is not described')
  await evaluate(`(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))()`)
  await sleep(200)
  if(await evaluate(`(()=>!!document.querySelector('[role="dialog"][aria-label="设置"]'))()`))throw Error('Settings Escape failed')
  await clickButton('人物')
  await sleep(180)
  await verifyDialog('人物')
  if(!await evaluate(`(()=>document.querySelector('[role="dialog"][aria-label="人物"]')?.innerText.includes('扫描人脸'))()`))
    throw Error('People management actions missing')
  await evaluate(`(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))()`)
  await sleep(150)
  for(const page of ['照片','探索','地图']){
    await clickButton(page)
    await sleep(160)
    const selected=await evaluate(`(()=>document.querySelector('nav [aria-current="page"]')?.getAttribute('aria-label'))()`)
    if(selected!==page)throw Error('Navigation failed '+page)
    if(page==='照片'){
      await clickButton('设置')
      await sleep(160)
      await verifyDialog('设置')
      await evaluate(`(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})))()`)
      await sleep(150)
    }
  }
  const toolbar=await evaluate(`(()=>({
    mapFace:!!document.querySelector('button[aria-label="人物"]:not(nav button)'),
    mapSettings:!!document.querySelector('button[aria-label="设置"]:not(nav button)'),
    globalPeople:document.querySelectorAll('nav button[aria-label="人物"]').length,
    globalSettings:document.querySelectorAll('nav button[aria-label="设置"]').length,
    globalTasks:document.querySelectorAll('nav button[aria-label="任务管理"]').length
  }))()`)
  console.log('MAP TOOLBAR:',JSON.stringify(toolbar))
  if(toolbar.mapFace||toolbar.mapSettings||toolbar.globalPeople!==1||toolbar.globalSettings!==1||toolbar.globalTasks)
    throw Error('Duplicate global controls or stray task manager')
  await clickButton('设置')
  await sleep(200)
  const privacy=await evaluate("(()=>{\n const dialog=document.querySelector('[role=\"dialog\"]')\n const state=label=>{\n   const node=[...dialog.querySelectorAll('[aria-label]')].find(n=>n.getAttribute('aria-label')===label)\n   if(!node)return null\n   const control=node instanceof HTMLInputElement?node:node.querySelector('input[type=checkbox]')\n   if(control)return control.checked\n   const attr=node.getAttribute('aria-checked')\n   return attr==null?null:attr==='true'\n }\n const clear=[...dialog.querySelectorAll('button')].find(b=>b.textContent.trim()==='\\u6e05\\u9664\\u4eba\\u8138\\u6570\\u636e')\n return {reverse:state('\\u663e\\u793a\\u5730\\u70b9\\u540d\\u79f0'),face:state('\\u542f\\u7528\\u4eba\\u8138\\u8bc6\\u522b'),clearDisabled:clear?.disabled,hasOldProbe:dialog.innerText.includes('\\u6d4b\\u8bd5\\u590d\\u7528\\u6388\\u6743')}\n})()")
  if(privacy.reverse!==false||privacy.face!==false||privacy.clearDisabled!==true||privacy.hasOldProbe)throw Error('Unexpected privacy defaults: '+JSON.stringify(privacy))
  console.log('GLOBAL_DIALOG_SMOKE: OK (collapsed sidebar, settings wording, people, no tasks, all pages)')
})
