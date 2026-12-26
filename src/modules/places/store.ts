import type {SqliteConnection} from 'pixcall'

export type PlaceRecord={
  cell_key:string;lat:number;lng:number;country:string;province:string;city:string;district:string;address:string;updated_at:string
}
export const placeSchema=`CREATE TABLE IF NOT EXISTS dodophotos_places (
  cell_key TEXT PRIMARY KEY,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  province TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
)`
export function placeCellKey(lat:number,lng:number){
  return `${Math.round(lat*200)},${Math.round(lng*200)}`
}
export class PlaceStore{
  private readonly conn:SqliteConnection
  constructor(conn:SqliteConnection){this.conn=conn}
  async list(keys:string[]):Promise<Record<string,PlaceRecord>>{
    const result:PlaceRecord[]=[]
    for(let offset=0;offset<keys.length;offset+=300){
      const chunk=keys.slice(offset,offset+300)
      if(!chunk.length)continue
      result.push(...await this.conn.query<PlaceRecord>(
        `SELECT * FROM dodophotos_places WHERE cell_key IN (${chunk.map(()=>'?').join(',')})`,chunk))
    }
    return Object.fromEntries(result.map(item=>[item.cell_key,item]))
  }
  async save(record:PlaceRecord){
    await this.conn.run(`INSERT INTO dodophotos_places
      (cell_key,lat,lng,country,province,city,district,address,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(cell_key) DO UPDATE SET
      lat=excluded.lat,lng=excluded.lng,country=excluded.country,province=excluded.province,
      city=excluded.city,district=excluded.district,address=excluded.address,updated_at=excluded.updated_at`,
      [record.cell_key,record.lat,record.lng,record.country,record.province,record.city,record.district,record.address,record.updated_at])
  }
}
export async function initPlaceSchema(connection:SqliteConnection){await connection.run(placeSchema)}
