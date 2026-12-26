import {test} from 'node:test'
import assert from 'node:assert/strict'
import {findPermanentlyMissingIds} from '../src/scanCleanup.ts'
const page=(ids,nextCursor=null)=>({entries:ids.map(id=>({id})),nextCursor,hasMore:!!nextCursor})
const verify=async()=>{}
test('library-wide IDs preserve moved photos and retained trash while pruning permanently absent',async()=>{
  const resources={
    async list({cursor}){return cursor?page(['moved-into-new-folder','other-album']):page(['active','trash'], 'next')},
    async getByIds(ids){
      assert.deepEqual(ids,['permanently-gone'])
      return []
    }
  }
  const result=await findPermanentlyMissingIds(
    ['active','trash','moved-into-new-folder','permanently-gone','other-album'],
    resources,verify)
  assert.deepEqual(result.deletable,['permanently-gone'])
  assert.equal(result.liveCount,4)
})
test('trash records discovered in getByIds are never deleted',async()=>{
  const resources={
    async list(){return page(['active'])},
    async getByIds(){return [{id:'in-trash',isDeleted:true}]}
  }
  const decision=await findPermanentlyMissingIds(['active','in-trash'],resources,verify)
  assert.deepEqual(decision.deletable,[])
})
test('failed/incomplete enumeration and lookup fail closed',async()=>{
  await assert.rejects(()=>findPermanentlyMissingIds(['x'],{
    async list(){return {entries:[{id:'y'}],hasMore:true,nextCursor:null}},
    async getByIds(){return []}
  },verify),/truncated/)
  await assert.rejects(()=>findPermanentlyMissingIds(['x'],{
    async list(){return page(['y'])},
    async getByIds(){throw new Error('Host bridge failed')}
  },verify),/Host bridge failed/)
  const empty=await findPermanentlyMissingIds(['x'],{
    async list(){return page([])},
    async getByIds(){throw Error('should not be queried')}
  },verify)
  assert.deepEqual(empty.deletable,[])
})
test('cancellation and repeated cursors prevent clean-up',async()=>{
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(()=>findPermanentlyMissingIds(['x'],{
    async list(){throw Error('should not be queried')},
    async getByIds(){return []}
  },verify,controller.signal),/abort/i)
  await assert.rejects(()=>findPermanentlyMissingIds(['x'],{
    async list(){return page(['a'],'repeat')},
    async getByIds(){return []}
  },verify),/repeated/)
})
