import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildJustifiedRows,MIN_GALLERY_WIDTH} from '../src/modules/gallery/justifiedRows.ts'
import {DAY_HEADER,buildPhotoTimeline,sectionAt,visibleTimelineRange,findTimelineMonth,timelineMonthLabel} from '../src/modules/gallery/photoTimeline.ts'

const entry=(id,creation)=>({
 id,name:id+'.jpg',mediaType:'image',contentType:'image/jpeg',
 creation,createdAt:creation,modification:null,isDeleted:false,isFolder:false
})
test('full date index includes years, months and photos regardless of GPS',()=>{
 const entries=[
   entry('new','2026-10-14T09:00:00'),
   entry('old','2019-02-01T03:00:00'),
   entry('old2','2019-02-02T04:00:00'),
   entry('again','2026-01-30T06:00:00'),
   entry('no-gps','2026-10-14T11:00:00'),
   entry('new','2026-10-14T09:00:00')
 ]
 const layout=buildPhotoTimeline(entries,780)
 assert.deepEqual(layout.photos.map(p=>p.id),['no-gps','new','again','old2','old'])
 assert.deepEqual(layout.years.map(y=>y.key),['2026','2019'])
 assert.deepEqual(layout.months.map(m=>m.key),['2026-10','2026-01','2019-02'])
 assert.equal(layout.sections.length,4)
 assert.equal(layout.months[0].count,2)
 assert.equal(layout.totalHeight,layout.sections.reduce((n,s)=>n+s.height,0))
})
test('month jumping identifies the exact first section of that month',()=>{
 const layout=buildPhotoTimeline([
  entry('a','2026-11-10'),entry('b','2024-06-12'),entry('c','2024-06-13')
 ],600)
 const jump=findTimelineMonth(layout,'2024-06')
 assert.ok(jump)
 assert.equal(layout.sections[jump.section].monthKey,'2024-06')
 assert.equal(sectionAt(layout,jump.top),jump.section)
 assert.equal(sectionAt(layout,layout.totalHeight-1),layout.sections.length-1)
 assert.equal(sectionAt(layout,0),0)
})
test('virtual window preserves spacer heights and keeps visible days bounded',()=>{
 const entries=[]
 for(let day=0;day<900;day++){
  const date=new Date(Date.UTC(2026,10,11-day)).toISOString().slice(0,10)
  entries.push(entry('asset-'+day,date+'T12:00:00'))
 }
 const layout=buildPhotoTimeline(entries,720)
 const viewport=visibleTimelineRange(layout,layout.totalHeight/2,650)
 assert.ok(viewport.end-viewport.start<40)
 assert.ok(viewport.end-viewport.start>0)
 const sum=viewport.before+
   layout.sections.slice(viewport.start,viewport.end).reduce((n,s)=>n+s.height,0)+
   viewport.after
 assert.ok(Math.abs(sum-layout.totalHeight)<.001)
 assert.equal(layout.years.length,3)
})
test('large single-day library uses bounded row geometry and remains jumpable',()=>{
 const entries=Array.from({length:5000},(_,i)=>entry('item-'+i,'2026-06-15T12:00:00'))
 const layout=buildPhotoTimeline(entries,960)
 assert.equal(layout.sections.length,1)
 assert.equal(layout.sections[0].entries.length,5000)
 assert.equal(layout.years.length,1)
 assert.ok(layout.totalHeight>25000)
 assert.equal(sectionAt(layout,layout.totalHeight/2),0)
})
test('undated and multilingual labels are supported',()=>{
 const layout=buildPhotoTimeline([entry('a','2026-06-01'),entry('unknown','')],600)
 assert.equal(layout.sections.at(-1).key,'unknown')
 assert.equal(timelineMonthLabel('2026-06','zh-CN'),'2026年6月')
 assert.equal(timelineMonthLabel('unknown','en-US'),'Undated')
})
test('map rows share dates across three portraits, preserve aspect ratios and start months on seekable rows',()=>{
 const photo=(id,date,w,h)=>({...entry(id,date),imageWidth:w,imageHeight:h})
 const photos=[photo('a','2025-04-27',2,3),photo('b','2025-04-06',2,3),photo('c','2025-04-05',2,3),
   photo('d','2025-03-02',4,3),photo('e','2025-03-02',3,2),photo('f','2025-02-13',3,1)]
 const layout=buildPhotoTimeline(photos,300,{},true)
 assert.deepEqual(layout.sections.map(s=>s.entries.length),[3,2,1])
 assert.equal(layout.sections[1].strip.tiles[1].heading,'')
 const firstStrip=layout.sections[0].strip
 const firstRight=firstStrip.tiles.at(-1).left+firstStrip.tiles.at(-1).width
 assert.ok(Math.abs(firstRight-300)<.001)
 for(const section of layout.sections){
   const {tiles,height}=section.strip
   tiles.forEach((tile,i)=>{
     const e=section.entries[i]
     assert.ok(Math.abs(tile.width/height-e.imageWidth/e.imageHeight)<.00001)
     assert.ok(tile.left+tile.width<=300.001)
   })
 }
 for(const m of layout.months)assert.equal(layout.sections[sectionAt(layout,m.top)].monthKey,m.key)
})

test('adaptive timeline reuses gallery row layout and renders only one heading per day',()=>{
 const items=Array.from({length:28},(_,i)=>({...entry('p'+String(i).padStart(2,'0'),'2026-12-01'),imageWidth:600+i*25,imageHeight:600}))
 for(const width of [100,MIN_GALLERY_WIDTH,840,1280]){
   const timeline=buildPhotoTimeline(items,width,{},false,true)
   const grid=buildJustifiedRows(items,width)
   assert.equal(timeline.sections.length,grid.length)
   for(const [index,section] of timeline.sections.entries()){
     assert.equal(section.strip.header,index===0?DAY_HEADER:0)
     assert.equal(section.strip.height,grid[index].height)
     assert.deepEqual(section.strip.tiles.map(tile=>[tile.width,tile.left]),grid[index].tiles.map(tile=>[tile.width,tile.left]))
   }
 }
})
