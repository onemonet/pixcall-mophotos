/** Vector is preferred for a configured JS API credential.
 * Missing or failed vector rendering falls back to tiles. */
export function mapMode(key:string,vectorFailed:boolean):'vector'|'tiles'{
  return key.trim()&&!vectorFailed?'vector':'tiles'
}
