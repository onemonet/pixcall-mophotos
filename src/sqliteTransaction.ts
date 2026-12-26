import type {SqliteConnection} from 'pixcall'

/** One owner per transaction. A failed COMMIT must roll back the batch too. */
export async function withWriteTransaction<T>(connection:Pick<SqliteConnection,'run'>,write:()=>Promise<T>):Promise<T>{
  await connection.run('BEGIN IMMEDIATE')
  try{
    const result=await write()
    await connection.run('COMMIT')
    return result
  }catch(error){
    await connection.run('ROLLBACK').catch(()=>{})
    throw error
  }
}

// Cleanup queries bind each ID in up to three tables. Stay below SQLite's 999-parameter limit.
const ID_BATCH_SIZE=200
export function* idBatches(ids:readonly string[]){
  for(let i=0;i<ids.length;i+=ID_BATCH_SIZE){
    const batch=ids.slice(i,i+ID_BATCH_SIZE)
    yield {ids:batch,placeholders:batch.map(()=>'?').join(',')}
  }
}
