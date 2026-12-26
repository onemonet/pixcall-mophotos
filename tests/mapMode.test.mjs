import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mapMode} from '../src/mapMode.ts'
test('vector-first with automatic raster fallback',()=>{
  assert.equal(mapMode('jsapi-key',false),'vector')
  assert.equal(mapMode('jsapi-key',true),'tiles')
  assert.equal(mapMode('',false),'tiles')
  assert.equal(mapMode('  ',false),'tiles')
})
