import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clusterMapPoints} from '../src/mapClusters.ts'

const point=(id,lat,lng)=>({id,lat,lng})
test('nearby map photos share one group and preserve all originals',()=>{
  const items=[point('a',31.2304,121.4737),point('b',31.2305,121.4738),point('c',39.9042,116.4074)]
  const result=clusterMapPoints(items,8)
  assert.equal(result.length,2)
  assert.deepEqual(result.map(group=>group.items.length).sort(),[1,2])
  assert.deepEqual(result.flatMap(group=>group.items.map(item=>item.id)).sort(),['a','b','c'])
  assert.equal(result.find(group=>group.items.length===2).lat,(31.2304+31.2305)/2)
})
test('clusters split with map zoom while pins remain independent of pan position',()=>{
  const items=[point('a',39.9,116.4),point('b',39.9,116.6)]
  assert.equal(clusterMapPoints(items,5).length,1)
  assert.equal(clusterMapPoints(items,14).length,2)
  assert.deepEqual(clusterMapPoints(items,6),clusterMapPoints(items,6))
})
test('many coincident photos stay in one cluster and are never dropped',()=>{
  const items=Array.from({length:1100},(_,i)=>point(String(i),22.5,113.3))
  const groups=clusterMapPoints(items,17)
  assert.equal(groups.length,1)
  assert.equal(groups[0].items.length,1100)
})
