import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createAmapNativePins,nativeFrameSize} from '../src/AmapNativePins.ts'

class FakeLabelsLayer {
  constructor(options){this.options=options;this.markers=[];this.clears=0;this.map=null}
  add(markers){this.markers.push(...markers)}
  clear(){this.markers=[];this.clears++}
  setMap(map){this.map=map}
}
class FakeLabelMarker {
  constructor(options){this.options=options;this.events=new Map();this.iconUpdates=0}
  on(event,fn){this.events.set(event,fn)}
  setIcon(icon){this.options.icon=icon;this.iconUpdates++}
  click(){this.events.get('click')?.()}
}
class FakeMap {
  constructor(zoom){this.zoom=zoom;this.layers=[];this.events=new Map()}
  getZoom(){return this.zoom}
  add(layer){this.layers.push(layer)}
  on(event,handler){this.events.set(event,handler)}
  off(event,handler){if(this.events.get(event)===handler)this.events.delete(event)}
  emit(event){this.events.get(event)?.()}
}
const FakeAmap={LabelsLayer:FakeLabelsLayer,LabelMarker:FakeLabelMarker}
const point=(id,lat,lng,thumb='')=>({id,name:id,lat,lng,thumb,date:'2026-11-11'})
const frame=(count,active)=>'frame:'+count+':'+active

test('vector photo markers use GPU-native LabelsLayer and not DOM Marker',()=>{
  const map=new FakeMap(8),selected=[],groups=[]
  const pins=createAmapNativePins(FakeAmap,map,id=>selected.push(id),items=>groups.push(items.map(x=>x.id)),frame,()=> 'placeholder')
  const points=[point('a',39.9042,116.4074,'http://host/a.png'),point('b',39.9043,116.4075,'http://host/b.png'),point('c',31.2304,121.4737)]
  pins.update(points,'')
  assert.equal(map.layers.length,1)
  const layer=map.layers[0]
  assert.equal(layer.options.collision,false)
  assert.equal(layer.options.allowCollision,false)
  assert.equal(layer.markers.length,4)
  assert.equal(pins.getEntries().length,2)
  const pair=pins.getEntries().find(p=>p.items.length===2)
  assert.equal(pair.thumbnail.options.icon.image,'http://host/a.png')
  assert.deepEqual(pair.thumbnail.options.icon.size,[62,62],'photo exactly matches the 68px frame cutout with 3px inset')
  assert.deepEqual(pair.thumbnail.options.icon.offset,[0,-15],'photo bottom aligns with the frame cutout')
  assert.equal(pair.frame.options.icon.image,'frame:2:false')
  assert.deepEqual(pair.thumbnail.options.icon.anchor,'bottom-center')
  assert.deepEqual(pair.frame.options.icon.anchor,'bottom-center')
  pair.frame.click()
  pair.thumbnail.click()
  assert.deepEqual(groups,[['a','b'],['a','b']])
  assert.deepEqual(selected,[])
  const single=pins.getEntries().find(p=>p.items.length===1)
  assert.equal(single.thumbnail.options.icon.image,'placeholder')
  single.frame.click()
  assert.deepEqual(selected,['c'])
  assert.deepEqual(groups.at(-1),['c'])
  // Rendering on the vector map only changes for zoom, not pan/mouse movement.
  const clears=layer.clears
  map.emit('move')
  map.emit('moveend')
  assert.equal(layer.clears,clears)
  pins.update(points,'c')
  assert.equal(layer.clears,clears+1,'selection changes redraw native labels so the active pin can move on top')
  const selectedSingle=pins.getEntries().find(p=>p.items.length===1)
  const otherGroup=pins.getEntries().find(p=>p.items.length===2)
  assert.equal(selectedSingle.frame.options.icon.image,'frame:1:true')
  assert.equal(selectedSingle.frame.options.rank,selectedSingle.thumbnail.options.rank+1)
  assert.ok(selectedSingle.thumbnail.options.rank>otherGroup.frame.options.rank,'selected photo + frame stay together above neighbours')
  pins.update(points,'a')
  const selectedGroup=pins.getEntries().find(p=>p.items.length===2)
  const otherSingle=pins.getEntries().find(p=>p.items.length===1)
  assert.equal(selectedGroup.frame.options.icon.image,'frame:2:true','a selected photo highlights its whole cluster frame')
  assert.ok(selectedGroup.thumbnail.options.rank>otherSingle.frame.options.rank,'selected cluster is topmost as one unit')
  pins.destroy()
  assert.equal(layer.markers.length,0)
  assert.equal(layer.map,null)
  assert.equal(map.events.has('zoomend'),false)
})

test('zoom recalculates native groups without loss and preserves coordinate conversion',()=>{
  const map=new FakeMap(4)
  const pins=createAmapNativePins(FakeAmap,map,()=>{},()=>{},frame,()=> 'placeholder')
  const points=[point('a',39.9,116.4),point('b',39.9,116.6),point('c',22.5,113.3)]
  pins.update(points,'')
  assert.ok(pins.getEntries().length<=3)
  const centroid=pins.getEntries().find(e=>e.items.some(p=>p.id==='a'))
  assert.ok(centroid.position[0]>116.4,'WGS84 is converted to GCJ02 before placement')
  map.zoom=14
  map.emit('zoomend')
  assert.equal(pins.getEntries().length,3)
  assert.deepEqual(pins.getEntries().flatMap(e=>e.items.map(p=>p.id)).sort(),['a','b','c'])
  assert.deepEqual(nativeFrameSize(1),{square:48,width:76,height:76})
  assert.deepEqual(nativeFrameSize(2),{square:68,width:96,height:96})
  pins.destroy()
})

test('missing AMap GPU labels produces a controlled error instead of laggy DOM fallback',()=>{
  const map=new FakeMap(8)
  assert.throws(()=>createAmapNativePins({LabelsLayer:null,LabelMarker:null},map,()=>{},()=>{}),/unavailable/)
  assert.equal(map.layers.length,0)
})
