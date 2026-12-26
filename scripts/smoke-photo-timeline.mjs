import {runChromeSmoke} from './smoke-chrome.mjs'

await runChromeSmoke({config:'scripts/smoke-photo-timeline.config.mjs',path:'/tests/fixtures/timeline-smoke.html',logErrors:true},async({call,evaluate,sleep,url})=>{
  await sleep(1600)
  for(let i=0;i<45;i++){const ready=await evaluate('(()=>!!document.querySelector("[role=slider]"))()');if(ready)break;await sleep(300)}
  const before=await evaluate('(()=>({years:[...document.querySelectorAll(\'aside button\')].map(b=>b.textContent.trim()).filter(v=>/^[0-9]{4}$/.test(v)),slider:!!document.querySelector(\'[role="slider"]\'),photos:document.querySelectorAll(\'[data-timeline-photo]\').length,sections:document.querySelectorAll(\'[data-timeline-day]\').length,scrollHeight:document.querySelector(\'.overflow-y-auto[tabindex]\')?.scrollHeight}))()')
  console.log('BEFORE:',JSON.stringify(before));if(!before.slider)console.log('BODY:',await evaluate('(()=>document.body.innerText.slice(0,600)+" // "+document.documentElement.outerHTML.slice(0,400))()'))
  if(!before.slider||before.years.length<10)throw Error('Year rail is missing or incomplete')
  if(before.photos>150)throw Error('Virtualization rendered excessive thumbnails: '+before.photos)
  if(!await evaluate("Array.from(document.querySelectorAll('[data-timeline-photo] img')).some(img=>img.naturalWidth>0)"))
    throw Error('Timeline fixture did not load thumbnails')
  const marker=await evaluate('(()=>{const b=[...document.querySelectorAll(\'aside button\')].find(e=>e.textContent.trim()===\'2012\');b?.click();return !!b})()')
  if(!marker)throw Error('Year 2012 marker missing')
  await sleep(360)
  const afterYear=await evaluate('(()=>({top:document.querySelector(\'.overflow-y-auto[tabindex]\').scrollTop,month:document.querySelector(\'[role="slider"]\').getAttribute(\'aria-valuetext\'),photos:document.querySelectorAll(\'[data-timeline-photo]\').length}))()')
  console.log('AFTER YEAR JUMP:',JSON.stringify(afterYear))
  if(afterYear.top<10000||!afterYear.month.includes('2012'))throw Error('Year click did not jump to 2012')
  if(afterYear.photos>150)throw Error('Virtual thumbnails not bounded after jump')
  const monthClick=await evaluate(`(()=>{const b=[...document.querySelectorAll('aside button[aria-label$="月"]')].find(e=>e.getAttribute("aria-label").startsWith("2016年"));b?.click();return b?.getAttribute("aria-label")||""})()`)
  if(!monthClick)throw Error('2016 month tick missing')
  await sleep(300)
  const afterMonth=await evaluate(`(()=>document.querySelector('[role="slider"]').getAttribute('aria-valuetext'))()`)
  console.log('AFTER MONTH JUMP:',monthClick,afterMonth)
  if(afterMonth!==monthClick)throw Error('Month click did not jump to '+monthClick)
  async function checkDrag(selector,motion){
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:motion}]})
    const {x,y,top,height}=await evaluate(`(()=>{
      const rail=document.querySelector('[role=slider]')
      const rect=rail.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
      return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,top:rail.getBoundingClientRect().top,height:rail.clientHeight}
    })()`)
    const markerDate=await evaluate(`(()=>{const b=document.querySelector('[role=slider]').querySelector(${JSON.stringify(selector)});return b.getAttribute('aria-label')||b.title})()`)
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1})
    await evaluate(`window.addEventListener('pointerup',()=>requestAnimationFrame(()=>{
      const rect=document.querySelector('.overflow-y-auto[tabindex]').getBoundingClientRect()
      window.jumpCovered=!!document.elementFromPoint(rect.left+10,rect.top+rect.height/2)?.closest('[data-timeline-day]')
    }),{once:true})`)
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1})
    await sleep(80)
    const clickedDate=await evaluate("document.querySelector('[role=slider]').getAttribute('aria-valuetext')")
    if(!clickedDate.includes(markerDate))throw Error('Marker click selected '+clickedDate+' instead of '+markerDate)
    if(!await evaluate('window.jumpCovered'))throw Error('Empty viewport on first frame after marker click')
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1})
    await evaluate(`(()=>{
      const list=document.querySelector('.overflow-y-auto[tabindex]')
      const slider=document.querySelector('[role=slider]')
      const thumb=slider.querySelector(':scope > span')
      const stats={frames:0,blank:0,maxError:0}
      let frame, pointerY
      function move(event){pointerY=event.clientY}
      function sample(){
        if(pointerY!==undefined){
          const rect=list.getBoundingClientRect()
          const day=document.elementFromPoint(rect.left+10,rect.top+rect.height/2)?.closest('[data-timeline-day]')
          const dot=thumb.getBoundingClientRect()
          stats.frames++
          if(!day)stats.blank++
          stats.maxError=Math.max(stats.maxError,Math.abs(dot.y+dot.height/2-pointerY))
        }
        frame=requestAnimationFrame(sample)
      }
      slider.addEventListener('pointermove',move)
      sample()
      window.finishDragSample=()=>{cancelAnimationFrame(frame);slider.removeEventListener('pointermove',move);return stats}
    })()`)
    for(const [start,end] of [[.35,.85],[.85,.12],[.12,.33]]){
      for(let step=1;step<=24;step++){
        const ratio=start+(end-start)*step/24
        const pointerY=Math.round(top+12+ratio*(height-24))
        await call('Input.dispatchMouseEvent',{type:'mouseMoved',x,y:pointerY,button:'left',buttons:1})
      }
    }
    const frames=await evaluate('window.finishDragSample()')
    console.log('CONTINUOUS DRAG:',selector,motion,frames)
    if(!frames.frames||frames.blank||frames.maxError>2)throw Error('Unstable drag: '+JSON.stringify(frames))
    const releaseY=Math.round(top+12+.33*(height-24))
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y:releaseY,button:'left',clickCount:1})
    await sleep(80)
    const progress=await evaluate("Number(document.querySelector('[role=slider]').getAttribute('aria-valuenow'))")
    if(Math.abs(progress-33)>1)throw Error('Drag snapped back on release: '+progress)
  }
  for(const motion of ['reduce','no-preference'])await checkDrag('button[title="2012"]',motion)
  const dims=await evaluate('(()=>{const r=document.querySelector(\'[role="slider"]\').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y,height:r.height}})()')
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:dims.x,y:dims.y+10})
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:dims.x,y:dims.y+10,button:'left',clickCount:1})
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:dims.x,y:dims.y+dims.height*.93,button:'left',buttons:1})
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:dims.x,y:dims.y+dims.height*.93,button:'left',clickCount:1})
  await sleep(320)
  const afterDrag=await evaluate('(()=>({month:document.querySelector(\'[role="slider"]\').getAttribute(\'aria-valuetext\'),top:document.querySelector(\'.overflow-y-auto[tabindex]\').scrollTop,photos:document.querySelectorAll(\'[data-timeline-photo]\').length}))()')
  console.log('AFTER DRAG:',JSON.stringify(afterDrag))
  if(afterDrag.top<afterYear.top||afterDrag.photos>150)throw Error('Pointer drag failed or virtual DOM unbounded')
  const beforeResize=await evaluate('(()=>document.querySelector(\'[data-timeline-photo]\')?.getBoundingClientRect().width)()')
  await evaluate('(()=>{document.getElementById(\'root\').style.width=\'800px\';return true})()')
  await sleep(350)
  const afterResize=await evaluate('(()=>({width:document.querySelector(\'[data-timeline-photo]\')?.getBoundingClientRect().width,rail:!!document.querySelector(\'[role="slider"]\')}))()')
  console.log('RESIZE:',JSON.stringify({beforeResize,afterResize}))
  if(!afterResize.rail||!afterResize.width||Math.abs(beforeResize-afterResize.width)<1)throw Error('Timeline failed to adjust layout on resize')
  await evaluate(`(()=>{document.querySelector('[role="slider"]').dispatchEvent(
    new KeyboardEvent('keydown',{key:'Home',bubbles:true}));return true})()`)
  await sleep(220)
  const afterKeyboard=await evaluate(`(()=>document.querySelector('[role="slider"]').getAttribute('aria-valuetext'))()`)
  if(!afterKeyboard.includes('2022'))throw Error('Slider keyboard Home failed: '+afterKeyboard)
  // Match the 300px-wide photo list on the map.
  await call('Page.navigate',{url:url+'?map'})
  for(let n=0;n<60;n++){
    if(await evaluate("location.search==='?map'&&!!document.querySelector('[role=slider]')"))break
    await sleep(100)
  }
  await evaluate("document.getElementById('root').style.width='300px'")
  await sleep(350)
  const rail=await evaluate("document.querySelector('[role=slider]').getBoundingClientRect().toJSON()")
  for(const motion of ['reduce','no-preference'])await checkDrag('button[aria-label]',motion)
  await evaluate("document.querySelector('[role=slider]').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))")
  await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:rail.x+10,y:rail.y+40,deltaX:0,deltaY:480})
  await sleep(250)
  if(!await evaluate("document.querySelector('.overflow-y-auto[tabindex]').scrollTop>0"))
    throw Error('Wheel over the date rail did not scroll the photo list')
  await evaluate("document.querySelector('[role=slider]').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}))")
  await sleep(250)
  const remaining=await evaluate("(()=>{const n=document.querySelector('.overflow-y-auto[tabindex]');return n.scrollHeight-n.clientHeight-n.scrollTop})()")
  if(remaining>1)throw Error('End left '+remaining+'px below the photo list viewport')
  const lastPhotoVisible=await evaluate(`(()=>{
    const list=document.querySelector('.overflow-y-auto[tabindex]').getBoundingClientRect()
    const last=document.querySelector('[data-timeline-photo="6200"]')?.getBoundingClientRect()
    return !!last&&last.top>=list.top&&last.bottom<=list.bottom+1
  })()`)
  if(!lastPhotoVisible)throw Error('Last photo is not fully visible at the bottom')
  console.log('TIMELINE_SMOKE: OK (7,000 synthetic photos; years/months, pointer drag, resizing, keyboard, virtual grid)')
})
