import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EMPTY_FILTERS,hasActiveFilters,toggleFilter,filterEntries,buildFacets,cameraKey} from '../src/mapFilters.ts'
const entry=(id,creation,name=id)=>({id,name,creation,modification:null,createdAt:creation})
const geo=(lat,lng,make='',model='',lens='',taken_at='')=>({
  entry_id:'',fingerprint:'hash',lat,lng,manual_lat:null,manual_lng:null,status:lat==null?'no_gps':'ok',error:'',scanned_at:'',
  camera_make:make,camera_model:model,lens_model:lens,taken_at,metadata_scanned:1
})
const entries=[entry('a','2020-04-01'),entry('b','2021-04-01'),entry('c','2021-04-02'),entry('d','2022-05-01')]
const rows={
  a:geo(31,121,'Canon','R6','RF 24-70','2024-01-04T12:00:00Z'),
  b:geo(32,122,'Canon','R6','RF 50mm','2021-04-01T00:00:00Z'),
  c:geo(null,null,'Sony','A7','FE 35mm','2021-04-02T00:00:00Z'),
  d:geo(30,120,'Sony','A7','FE 35mm','')
}
test('filter facets combine multi-select and other dimensions with AND',()=>{
  let filters=EMPTY_FILTERS
  filters=toggleFilter(filters,'years','2021',true)
  filters=toggleFilter(filters,'years','2024',true)
  assert.equal(hasActiveFilters(filters),true)
  assert.deepEqual(filterEntries(entries,rows,filters).map(e=>e.id),['a','b','c'])
  const canon=cameraKey(rows.a)
  filters=toggleFilter(filters,'cameras',canon,true)
  assert.deepEqual(filterEntries(entries,rows,filters).map(e=>e.id),['a','b'])
  filters=toggleFilter(filters,'lenses','RF 50mm',true)
  assert.deepEqual(filterEntries(entries,rows,filters).map(e=>e.id),['b'])
  filters=toggleFilter(filters,'lenses','RF 24-70',true)
  assert.deepEqual(filterEntries(entries,rows,filters).map(e=>e.id),['a','b'])
  filters=toggleFilter(filters,'lenses','RF 50mm',false)
  assert.deepEqual(filterEntries(entries,rows,filters).map(e=>e.id),['a'])
})
test('dependent facet counts preserve selected zero-count values',()=>{
  let filters=toggleFilter(EMPTY_FILTERS,'years','2021',true)
  filters=toggleFilter(filters,'cameras',cameraKey(rows.a),true)
  const facets=buildFacets(entries,rows,filters)
  assert.deepEqual(facets.years.filter(x=>x.count).map(x=>[x.value,x.count]),[['2024',1],['2021',1]])
  assert.deepEqual(facets.lenses.filter(x=>x.count).map(x=>[x.value,x.count]),[['RF 50mm',1]])
  assert.ok(facets.cameras.some(x=>x.label==='Sony A7'&&x.count===1))
  const missing=toggleFilter(filters,'lenses','unknown lens',true)
  assert.deepEqual(filterEntries(entries,rows,missing),[])
  assert.equal(buildFacets(entries,rows,missing).lenses.find(x=>x.value==='unknown lens').selected,true)
})
test('GPS statuses include manual coordinates and unscanned items; search narrows facets',()=>{
  const modified={...rows,c:{...rows.c,manual_lat:22.5,manual_lng:113.3}}
  let filters=toggleFilter(EMPTY_FILTERS,'gpsModes','mapped',true)
  assert.deepEqual(filterEntries(entries,modified,filters).map(x=>x.id),['a','b','c','d'])
  filters=toggleFilter(filters,'gpsModes','missing',true)
  assert.deepEqual(filterEntries(entries,modified,filters).map(x=>x.id),['a','b','c','d'])
  const facets=buildFacets(entries,rows,EMPTY_FILTERS,'d')
  assert.equal(facets.gpsModes.find(x=>x.value==='mapped').count,1)
  assert.equal(facets.gpsModes.find(x=>x.value==='missing').count,0)
})
