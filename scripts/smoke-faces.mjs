import {runChromeSmoke} from './smoke-chrome.mjs'

await runChromeSmoke({},async({call,evaluate,sleep})=>{
  await sleep(1600)
  const before=await evaluate('(()=>({header:document.querySelector("header")?.innerText,faceButton:!!document.querySelector(\'button[aria-label="人物"]\'),closeButton:!!document.querySelector(\'header button[aria-label="关闭"]\')}))()')
  console.log('BEFORE:',JSON.stringify(before))
  if(!before.faceButton||!before.closeButton)throw new Error('Face/close toolbar buttons are missing')
  const point=await evaluate('(()=>{const r=document.querySelector(\'button[aria-label="人物"]\').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()')
  for(const type of ['mouseMoved','mousePressed','mouseReleased'])
    await call('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',clickCount:1})
  await sleep(450)
  const after=await evaluate('(()=>({opened:!!document.querySelector(\'[role="dialog"][aria-label="人物"]\'),scan:!![...document.querySelectorAll("button")].find(x=>x.textContent.includes("扫描人脸")),hint:document.querySelector(\'[role="dialog"][aria-label="人物"]\')?.innerText.slice(0,230)}))()')
  console.log('AFTER:',JSON.stringify(after))
  if(!after.opened||!after.scan)throw new Error('People panel did not open')
  console.log('UI_SMOKE: OK (without Pixcall host or model weights)')
})
