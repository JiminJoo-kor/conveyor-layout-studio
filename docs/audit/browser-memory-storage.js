export const MEMORY_RECORD_KEY='conveyor-browser-memory-audit-v1';
export function saveMemoryRecord(storage,record){
 try{storage.setItem(MEMORY_RECORD_KEY,JSON.stringify({...record,samples:record.samples.slice(-1800)}));return true;}catch{return false;}
}
export function loadMemoryRecord(storage){
 try{const record=JSON.parse(storage.getItem(MEMORY_RECORD_KEY));return record&&Array.isArray(record.samples)&&record.samples.length<=1800?record:null;}catch{return null;}
}
