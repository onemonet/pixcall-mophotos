import {runChromeSmoke} from './smoke-chrome.mjs'

await runChromeSmoke({},async({call,evaluate,sleep})=>{
  await sleep(1600)
  const nav=await evaluate(`(()=>({
    width:document.querySelector('nav')?.getBoundingClientRect().width,
    items:[...document.querySelectorAll('nav[aria-label="相册导航"] button')].map(b=>({label:b.getAttribute('aria-label'),current:b.getAttribute('aria-current'),text:b.textContent.trim()}))
  }))()`)
  console.log('SIDEBAR:',JSON.stringify(nav))
  if(Math.abs(nav.width-60)>1)throw Error('Sidebar is not collapsed by default: '+nav.width)
  if(!['照片','探索','地图','人物','设置'].every(label=>nav.items.some(item=>item.label===label)))
    throw Error('One or more sidebar pages are missing')
  if(nav.items.some(item=>item.label==='任务管理'))throw Error('Task Manager must not exist')
  const centers=await evaluate(`(()=>{
    const n=document.querySelector('nav').getBoundingClientRect()
    const labels=['展开导航','照片','探索','地图','人物','设置']
    return labels.map(label=>{
      const button=document.querySelector('nav button[aria-label="'+label+'"]')
      const rect=button?.getBoundingClientRect()
      return {label,width:rect?.width,height:rect?.height,offset:rect?rect.x+rect.width/2-(n.x+n.width/2):99}
    })
  })()`)
  console.log('CENTERS:',JSON.stringify(centers))
  if(centers.some(item=>Math.abs(item.offset)>1||item.width<38||item.height<38))
    throw Error('Collapsed icons are not centered with 40px hit targets')
  const r=await evaluate(`(()=>{
    const rect=document.querySelector('nav button[aria-label="照片"]').getBoundingClientRect()
    return {x:rect.x+rect.width/2,y:rect.y+rect.height/2}
  })()`)
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:r.x,y:r.y})
  await sleep(700)
  const tooltip=await evaluate(`(()=>{
    const nodes=[...document.querySelectorAll('[role="tooltip"]')]
    return nodes.map(n=>n.textContent.trim()).filter(Boolean)
  })()`)
  console.log('TOOLTIP ON HOVER:',JSON.stringify(tooltip))
  if(!tooltip.some(value=>value.includes('照片')))throw Error('Sidebar HeroUI hover tooltip is missing')
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:320,y:100})
  const footer=await evaluate(`(()=>{
    const rect=document.querySelector('nav button[aria-label="设置"]').getBoundingClientRect()
    return {x:rect.x+rect.width/2,y:rect.y+rect.height/2}
  })()`)
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:footer.x,y:footer.y})
  await sleep(300)
  const footerTooltip=await evaluate(`(()=>[...document.querySelectorAll('[role="tooltip"]')].some(n=>n.textContent.trim()==='设置'))()`)
  console.log('FOOTER TOOLTIP:',footerTooltip)
  if(!footerTooltip)throw Error('Settings footer tooltip did not appear on hover')
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:320,y:100})
  async function navigate(label){
    const ok=await evaluate(`(()=>{
      const b=document.querySelector('nav button[aria-label="'+LABEL+'"]')
      b?.click();return !!b
    })()`.replace('LABEL',JSON.stringify(label)))
    if(!ok)throw Error('Navigation button missing '+label)
    await sleep(280)
    const selected=await evaluate(`(()=>document.querySelector('nav [aria-current="page"]')?.getAttribute('aria-label'))()`)
    if(selected!==label)throw Error('Navigation failed '+label+': '+selected)
    console.log('NAVIGATED',label)
  }
  await navigate('照片')
  await navigate('探索')
  await navigate('地图')
  const toggle=await evaluate(`(()=>{
    const button=document.querySelector('nav button[aria-label="展开导航"]')
    button?.click();return !!button
  })()`)
  if(!toggle)throw Error('Cannot expand sidebar')
  await sleep(300)
  const expanded=await evaluate(`(()=>({
    width:document.querySelector('nav')?.getBoundingClientRect().width,
    labels:[...document.querySelectorAll('nav button')].map(b=>b.textContent.trim()).filter(Boolean)
  }))()`)
  console.log('EXPANDED:',JSON.stringify(expanded))
  if(Math.abs(expanded.width-184)>1||!expanded.labels.includes('设置'))throw Error('Expand failed')
  console.log('SHELL_SMOKE: OK (default collapsed, centered, HeroUI hover tooltip, navigation and expand)')
})
