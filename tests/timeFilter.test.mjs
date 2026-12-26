import {test} from 'node:test'
import assert from 'node:assert/strict'
import {photoDay,filterByTime,timelineHistogram,timelineRatioToDay,timelineDayToRatio,clampTimelineViewport,zoomTimelineViewport,MS_DAY,dayToUtc} from '../src/timeFilter.ts'
const e=(id,creation)=>({id,name:id,creation})
const rows={a:{taken_at:'2016-09-20T09:40:00'},b:{taken_at:'2023-02-28T12:00:00'},c:{}}
const items=[e('a','2016-01-02'),e('b','2020-02-03'),e('c','2026-11-11')]
test('capture date is preferred over resource creation and time range is inclusive',()=>{
  assert.equal(photoDay(items[0],rows.a),'2016-09-20')
  assert.deepEqual(filterByTime(items,rows,{start:'2016-09-20',end:'2023-02-28'}).map(x=>x.id),['a','b'])
  assert.deepEqual(filterByTime(items,rows,{start:'2026-01-01',end:'2026-12-31'}).map(x=>x.id),['c'])
  assert.deepEqual(filterByTime(items,rows,null),items)
})
test('invalid calendar dates are rejected; histogram and brush endpoints are bounded',()=>{
  assert.equal(photoDay(e('bad','2024-02-30'),{}),'')
  const histogram=timelineHistogram(items,rows,20)
  assert.ok(histogram)
  assert.equal(histogram.dated,3)
  assert.equal(histogram.bins.reduce((n,v)=>n+v,0),3)
  assert.equal(timelineRatioToDay(0,histogram),'2016-09-20')
  assert.equal(timelineRatioToDay(1,histogram),'2026-11-11')
  assert.equal(timelineDayToRatio('2016-09-20',histogram),0)
  assert.equal(timelineDayToRatio('2026-11-11',histogram),1)
})

test('wheel zoom anchors around cursor and clamps at full extent and minimum day',()=>{
  const full={start:dayToUtc('2016-01-01'),end:dayToUtc('2026-01-01')}
  const focused=zoomTimelineViewport(full,full,.3,.8)
  assert.ok(focused.end-focused.start<full.end-full.start)
  const expectedFocus=full.start+(full.end-full.start)*.3
  const actualFocus=focused.start+(focused.end-focused.start)*.3
  assert.ok(Math.abs(expectedFocus-actualFocus)<1,'date under cursor stays fixed')
  const restored=zoomTimelineViewport(full,focused,.3,1.25)
  assert.deepEqual(restored,full)
  const atLeft=zoomTimelineViewport(full,full,0,.8)
  assert.equal(atLeft.start,full.start)
  const atRight=zoomTimelineViewport(full,full,1,.8)
  assert.equal(atRight.end,full.end)
  let view=full
  for(let i=0;i<100;i++)view=zoomTimelineViewport(full,view,.5,.8)
  assert.ok(view.end-view.start>=MS_DAY)
  assert.ok(view.start>=full.start&&view.end<=full.end)
  for(let i=0;i<100;i++)view=zoomTimelineViewport(full,view,.5,1.25)
  assert.deepEqual(view,full)
})
test('zoomed histogram bins redistribute actual photos without altering filter range',()=>{
  const full=timelineHistogram(items,rows,24)
  const only2023={start:dayToUtc('2022-01-01'),end:dayToUtc('2024-12-31')}
  const histogram=timelineHistogram(items,rows,24,only2023)
  assert.equal(histogram.dated,full.dated)
  assert.equal(histogram.min,only2023.start)
  assert.equal(histogram.max,only2023.end)
  assert.equal(histogram.bins.reduce((n,v)=>n+v,0),1)
  const selection={start:'2016-09-20',end:'2023-02-28'}
  assert.deepEqual(filterByTime(items,rows,selection).map(x=>x.id),['a','b'])
  const clamped=clampTimelineViewport({start:0,end:1000},{start:900,end:1500})
  assert.deepEqual(clamped,{start:400,end:1000})
})
