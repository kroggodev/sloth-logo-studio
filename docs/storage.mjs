const DB='sloth-logo-studio-v1',STORE='stations';
let pending;
function open(){if(!pending)pending=new Promise((ok,fail)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore(STORE,{keyPath:'id'})};r.onsuccess=()=>ok(r.result);r.onerror=()=>{pending=null;fail(r.error)}});return pending}
export async function readAll(){const db=await open();return new Promise((ok,fail)=>{const t=db.transaction(STORE,'readonly'),r=t.objectStore(STORE).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})}
export async function write(record){const db=await open();return new Promise((ok,fail)=>{const t=db.transaction(STORE,'readwrite');t.objectStore(STORE).put(record);t.oncomplete=()=>ok(record);t.onerror=()=>fail(t.error);t.onabort=()=>fail(t.error||Error('No se pudo guardar'))})}
export async function writeMany(records){const db=await open();return new Promise((ok,fail)=>{const t=db.transaction(STORE,'readwrite'),s=t.objectStore(STORE);for(const r of records)s.put(r);t.oncomplete=()=>ok();t.onerror=()=>fail(t.error);t.onabort=()=>fail(t.error||Error('No se pudo guardar el lote'))})}
