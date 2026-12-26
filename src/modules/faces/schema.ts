/**
 * Local face index lives in the EXISTING custom-dodophotos.sqlite, alongside GPS.
 * All tables are namespaced and may be moved to a standalone plugin in future.
 * Embeddings are base64 float32 TEXT because Pixcall 0.2.1 SQL bridge accepts
 * scalar values, not SQLite BLOB parameters.
 */
export const faceSchema=[
  `CREATE TABLE IF NOT EXISTS dodophotos_face_scans (
    entry_id TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL,
    model_key TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('ok','error')),
    face_count INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '',
    scanned_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dodophotos_face_persons (
    person_id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dodophotos_face_detections (
    face_id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL,
    face_index INTEGER NOT NULL,
    x REAL NOT NULL, y REAL NOT NULL,
    width REAL NOT NULL, height REAL NOT NULL,
    confidence REAL NOT NULL,
    embedding TEXT NOT NULL DEFAULT '',
    model_key TEXT NOT NULL,
    person_id TEXT REFERENCES dodophotos_face_persons(person_id) ON DELETE SET NULL,
    UNIQUE(entry_id,face_index)
  )`,
  `CREATE INDEX IF NOT EXISTS ix_dodophotos_face_detect_entry ON dodophotos_face_detections(entry_id)`,
  `CREATE INDEX IF NOT EXISTS ix_dodophotos_face_detect_person ON dodophotos_face_detections(person_id)`
] as const
export type FaceScan={entry_id:string;fingerprint:string;model_key:string;status:'ok'|'error';face_count:number;error:string;scanned_at:string}
export type FaceRecord={
  face_id:string;entry_id:string;face_index:number;x:number;y:number;width:number;height:number;
  confidence:number;embedding:string;model_key:string;person_id:string|null
}
export type FaceResult=Pick<FaceRecord,'x'|'y'|'width'|'height'|'confidence'|'embedding'>
export type Person={person_id:string;name:string;created_at:string;face_count:number;cover_entry_id:string|null}
export function faceIsFresh(scan:FaceScan|undefined,fingerprint:string,modelKey:string){
  return scan?.status==='ok'&&scan.fingerprint===fingerprint&&scan.model_key===modelKey
}
