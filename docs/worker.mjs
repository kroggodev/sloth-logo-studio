import {loadMonochrome,encodePNG,traceSVG} from './engine.mjs';
import * as core from './wasm/vector_core.mjs';
import * as inkvec from './wasm/inkvec_wasm.mjs';
const pinned=[
 ['core/vector_core_bg.wasm','000a2a16d0c29fbf3e7c72b7cdbffc9bba8b63ee7d0c753ecdd96ad390c63b11'],
 ['inkvec/inkvec_wasm_bg.wasm','a5923691c3397a7242f7da41ca594299059e521aff8032c894473e42f1f8e07a']
];
async function fetchChecked(path,hash){
 const local=new URL('./wasm/'+path.split('/').pop(),import.meta.url);
 const remote=new URL('/kroggo-vectorizer-web/wasm/'+path,'https://kroggodev.github.io');
 // Deployment serves the pinned binaries locally when available, otherwise
 // reuses the existing same-origin Kroggo Vectorizer Pages distribution.
 for(const url of [remote,local]){
  try{
   const r=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(25000)});
   if(!r.ok)continue;const bytes=await r.arrayBuffer();
   const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
   if(actual!==hash)continue;return bytes;
  }catch{}
 }
 throw Error('No se pudo cargar la versión verificada de Inkvec WASM. Conserva el PNG y vuelve a intentar.');
}
let mono,vectorPromise;
async function getMono(){
 if(!mono){const res=await fetch(new URL('./wasm/monochrome.wasm',import.meta.url));if(!res.ok)throw Error('Motor monocromático no disponible');mono=await loadMonochrome(await res.arrayBuffer())}return mono
}
function getVector(){
 if(!vectorPromise)vectorPromise=Promise.all(pinned.map(([p,h])=>fetchChecked(p,h))).then(([a,b])=>{core.initSync({module:a});inkvec.initSync({module:b});if(inkvec.version()!=='0.3.6')throw Error('Versión de Inkvec incorrecta')}).catch(e=>{vectorPromise=null;throw e});
 return vectorPromise;
}
let tasks=Promise.resolve();
self.onmessage=e=>{const {job,type}=e.data;tasks=tasks.then(async()=>{
 try{
  if(type==='probe'){await getMono();await getVector();self.postMessage({job,ok:true,version:inkvec.version()});return}
  const start=performance.now(),m=await getMono();
  const r=m.process(new Uint8Array(e.data.rgba),e.data.width,e.data.height,e.data.settings);
  const png=await encodePNG(r.data);let svg=null,shapes=0;
  try{await getVector();const t=traceSVG(core,inkvec,png);svg=t.svg;shapes=t.shapes}catch(err){r.diag.warnings.push(String(err.message||err))}
  r.diag.ms=Math.round(performance.now()-start);r.diag.shapes=shapes;
  self.postMessage({job,ok:true,png:png.buffer,svg,diag:r.diag},[png.buffer]);
 }catch(err){self.postMessage({job,ok:false,error:String(err.message||err)})}
})};
