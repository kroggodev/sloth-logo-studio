import {readAll,write,writeMany} from './storage.mjs';
import {safeImage,decodeRGBA,downloadOriginal,decodeBase64,encodeBase64,validVector} from './images.mjs';
import {zipStore} from './engine.mjs';
const $=id=>document.getElementById(id), grid=$('grid');
const state=new Map(),running=new Set(),urls=new Map(),openSettings=new Set(),jobs=new Map();
const defaults={mode:'auto',threshold:50,margin:8,invert:false};
const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
let operation='',timer,jobNum=0,storageOK=true;
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
const button=(text,cls,fn,disabled=false)=>{const b=el('button',cls,text);b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b};
const urlFor=blob=>{if(!urls.has(blob))urls.set(blob,URL.createObjectURL(blob));return urls.get(blob)};
function image(blob,alt){const i=el('img');i.alt=alt;i.loading='lazy';i.src=urlFor(blob);return i}
function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,5000)}
function notice(s){$('workNotice').textContent=s;$('workNotice').hidden=!s}
function status(s){return s.approved?'aprobado':s.error?'error':s.result?'revision':'pendiente'}
function source(s){return s.sources.find(x=>x.id===s.sourceId)}
function needsProcess(s){return !!source(s)&&!s.approved&&(!s.result||!s.result.svg||s.result.diag?.method?.startsWith('Python v4'))}
function slug(s){return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100)||'radio'}
function http(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function normalizeSettings(s){return {mode:['auto','topologia','claro','oscuro','silueta'].includes(s?.mode)?s.mode:'auto',threshold:Math.max(1,Math.min(99,Number(s?.threshold)||50)),margin:Math.max(0,Math.min(25,Number(s?.margin??8)||0)),invert:!!s?.invert}}
function emptyRecord(r){return {id:r.id,name:r.name,slug:r.slug||slug(r.name),group:r.group||'manual',page:http(r.page),links:(r.links||r.sources||[]).filter(x=>http(x.url)).map(x=>({url:http(x.url),origin:String(x.origin||'Fuente pública')})),sources:[],sourceId:null,settings:{...defaults},approved:false,result:null,error:''}}
function render(){
 const all=[...state.values()],query=$('search').value.trim().toLowerCase(),group=$('group').value,filter=$('filter').value;
 $('total').textContent=all.length;$('pending').textContent=all.filter(s=>!s.result&&!s.approved).length;$('review').textContent=all.filter(s=>s.result&&!s.approved).length;$('approved').textContent=all.filter(s=>s.approved).length;$('exportN').textContent=$('approved').textContent;
 for(const id of ['import','find','add','batch','backup','demo'])$(id).disabled=!!operation;
 $('export').disabled=!!operation||!all.some(s=>s.approved&&s.result?.svg);
 $('batch').disabled=!!operation||!all.some(needsProcess);
 const visible=all.filter(s=>(!query||s.name.toLowerCase().includes(query))&&(!group||s.group===group)&&(!filter||status(s)===filter));
 grid.replaceChildren(...visible.map(card));$('empty').hidden=!!visible.length;
 const used=new Set(all.flatMap(s=>[...s.sources.map(c=>c.blob),s.result?.png].filter(Boolean)));for(const [blob,url] of urls)if(!used.has(blob)){URL.revokeObjectURL(url);urls.delete(blob)}
}
async function save(s){state.set(s.id,s);if(storageOK)try{await write(s)}catch(e){storageOK=false;notice('No se pudo guardar en este navegador. Descarga una copia de trabajo antes de cerrar.');toast('Cambios disponibles solo en esta sesión.')}render()}
const invalidate=s=>{s.result=null;s.approved=false;s.error=''};
async function attach(s,info,origin,url=''){
 const c={...info,id:crypto.randomUUID(),origin,url};s.sources.push(c);s.sourceId=c.id;invalidate(s);await save(s);return c
}
async function addFile(s,file){if(!file||running.has(s.id))return;try{await attach(s,await safeImage(file,file.name),'Carga manual');toast('Original actualizado: '+s.name)}catch(e){toast(e.message)}}
function link(label,href){const a=el('a','source-link',label);a.href=href;a.rel='noopener noreferrer';a.target='_blank';return a}
function card(s){
 const busy=running.has(s.id),st=status(s),orig=source(s),c=el('article','card'+(s.approved?' approved':'')+(busy?' busy':''));
 const head=el('div','card-head');head.append(el('div','name',s.name),el('span','status '+st,busy?'Procesando':({pendiente:'Pendiente',revision:'Revisión',aprobado:'Aprobado',error:'Error'})[st]));c.append(head);
 const previews=el('div','previews'),left=el('div','preview-col'),right=el('div','preview-col');
 const label=el('div','preview-label','1 · Original');if(orig)label.append(el('span',null,orig.width+'×'+orig.height));left.append(label);
 const drop=el('div','drop'+(orig?'':' empty'));drop.tabIndex=0;drop.setAttribute('role','button');drop.setAttribute('aria-label','Cargar original de '+s.name);const input=el('input');input.type='file';input.accept='image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg';input.hidden=true;input.onchange=()=>addFile(s,input.files[0]);input.disabled=busy||!!operation;drop.onclick=()=>{if(!input.disabled)input.click()};drop.onkeydown=e=>{if((e.key==='Enter'||e.key===' ')&&!input.disabled){e.preventDefault();input.click()}};
 drop.ondragover=e=>{e.preventDefault();if(!input.disabled)drop.classList.add('drag')};drop.ondragleave=()=>drop.classList.remove('drag');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');if(!input.disabled)addFile(s,e.dataTransfer.files[0])};
 if(orig)drop.append(image(orig.blob,'Original de '+s.name));drop.append(el('div','uploadHint',orig?'Suelta otro logo o haz clic':'Suelta un logo o haz clic'));left.append(drop,input);
 const rlabel=el('div','preview-label','2 · Monocromo');rlabel.append(el('span',null,'791×716'));const result=el('div','result'+(s.result?'':' empty'));if(s.result){result.append(image(s.result.png,'Monocromo blanco de '+s.name),el('span','result-type',s.result.svg?'PNG + SVG':'PNG'))}else result.append(el('span','placeholder',busy?'Procesando…':'Resultado pendiente'));right.append(rlabel,result);previews.append(left,right);c.append(previews);
 const line=el('div','source-line');line.append(el('span','meta',orig?orig.origin+' · '+orig.format:'Sin original'),button('Fuentes'+(s.sources.length?' ('+s.sources.length+')':''),'secondary',()=>chooseSources(s),busy||!!operation));c.append(line);
 const details=el('details','settings');details.open=openSettings.has(s.id);details.ontoggle=()=>details.open?openSettings.add(s.id):openSettings.delete(s.id);details.append(el('summary',null,'Ajustes del proceso'));const fields=el('div','setting-grid');
 function field(name,v){const l=el('label',null,name);l.append(v);fields.append(l)}
 const mode=el('select');for(const [v,t] of [['auto','Inteligente'],['topologia','Topología'],['claro','Resaltar claros'],['oscuro','Resaltar oscuros'],['silueta','Silueta']]){let o=el('option',null,t);o.value=v;mode.append(o)}mode.value=s.settings.mode;mode.disabled=busy||!!operation;mode.onchange=()=>adjust(s,{mode:mode.value});field('Método',mode);
 for(const [key,title,min,max] of [['threshold','Umbral',1,99],['margin','Margen %',0,25]]){const v=el('input');v.type='range';v.min=min;v.max=max;v.value=s.settings[key];v.disabled=busy||!!operation;const l=el('label',null,title+' · '+v.value);v.oninput=()=>{l.firstChild.textContent=title+' · '+v.value};v.onchange=()=>adjust(s,{[key]:Number(v.value)});l.append(v);fields.append(l)}
 const l=el('label','toggle'),check=el('input');check.type='checkbox';check.checked=s.settings.invert;check.disabled=busy||!!operation;check.onchange=()=>adjust(s,{invert:check.checked});l.append(check,document.createTextNode('Invertir'));fields.append(l);details.append(fields);c.append(details);
 let msg=s.error||'';if(!msg&&s.result?.diag){const d=s.result.diag;msg=[d.method,...(d.warnings||[])].filter(Boolean).join(' · ')}c.append(el('div','note'+(s.error?' error':''),msg));
 const actions=el('div','action-row');actions.append(button(s.result?'Reprocesar':'Procesar','primary',()=>process(s),busy||!!operation||!orig));
 if(s.result){actions.append(button(s.approved?'Desaprobar':'Aprobar','approve',()=>{s.approved=!s.approved;save(s)},busy||!!operation||!s.result.svg));actions.append(button('PNG','secondary',()=>download(s.result.png,s.slug+'.png'),busy));if(s.result.svg)actions.append(button('SVG','secondary',()=>download(new Blob([s.result.svg],{type:'image/svg+xml'}),s.slug+'.svg'),busy))}
 c.append(actions);return c
}
async function adjust(s,settings){s.settings=normalizeSettings({...s.settings,...settings});if(s.result){s.approved=false;s.result=null}s.error='';await save(s)}
async function chooseSources(s){$('sourceTitle').textContent='Fuentes · '+s.name;const box=$('candidates');box.replaceChildren();
 for(const c of s.sources){const b=button('','candidate'+(c.id===s.sourceId?' active':''),async()=>{if(s.sourceId!==c.id){s.sourceId=c.id;invalidate(s);await save(s)}$('sourceDialog').close()});b.append(image(c.blob,c.origin),el('b',null,c.origin),el('small',null,c.width+' × '+c.height+' · '+c.format));box.append(b)}
 for(const l of s.links){const p=el('div','candidate');p.append(el('b',null,l.origin),link('Abrir imagen externa',l.url),button('Usar original','secondary',async()=>{try{await attach(s,await downloadOriginal(l.url),l.origin,l.url);$('sourceDialog').close()}catch(e){toast('La fuente no permite descarga directa. Abre y arrastra el archivo.')}}));box.append(p)}
 if(s.page){const p=el('div','candidate');p.append(el('b',null,'Ficha de la radio'),link('Abrir ficha pública',s.page));box.append(p)}if(!box.children.length)box.append(el('p',null,'Agrega un archivo arrastrándolo sobre el original.'));$('sourceDialog').showModal()
}
function request(type,data={},transfer=[]){return new Promise((resolve,reject)=>{const job=++jobNum;jobs.set(job,{resolve,reject});worker.postMessage({job,type,...data},transfer)})}
worker.onmessage=e=>{const j=jobs.get(e.data.job);if(!j)return;jobs.delete(e.data.job);e.data.ok?j.resolve(e.data):j.reject(Error(e.data.error))};
worker.onerror=()=>{for(const j of jobs.values())j.reject(Error('Error del motor. Recarga la página.'));jobs.clear()};
async function process(s){
 if(!source(s)||running.has(s.id))return false;running.add(s.id);s.error='';render();let ok=false;
 try{const d=await decodeRGBA(source(s).blob);const out=await request('process',{...d,settings:s.settings},[d.rgba]);let svg=null;if(out.svg)try{svg=validVector(out.svg)}catch(e){out.diag.warnings.push(e.message)}
 s.result={png:new Blob([out.png],{type:'image/png'}),svg,diag:out.diag};s.approved=false;ok=!!svg;
 if(!svg)s.error='Solo PNG: vuelve a procesar para generar SVG.';
 }catch(e){s.error=e.message;s.approved=false}finally{running.delete(s.id);await save(s)}return ok
}
function download(blob,name){const a=el('a');const u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000)}
async function withOperation(name,fn){if(operation||running.size)return;operation=name;render();try{await fn()}catch(e){toast(e.message)}finally{operation='';render();if(storageOK)notice('')}}
$('batch').onclick=()=>withOperation('batch',async()=>{const list=[...state.values()].filter(needsProcess);let ok=0;for(let i=0;i<list.length;i++){notice('Procesando '+(i+1)+' de '+list.length+' · '+list[i].name);if(await process(list[i]))ok++}toast(ok+' de '+list.length+' resultados PNG + SVG listos para revisar.')});
$('find').onclick=()=>withOperation('find',async()=>{const list=[...state.values()].filter(s=>!source(s)&&s.links.length);let ok=0,i=0;const workers=Array.from({length:Math.min(4,list.length)},async()=>{while(i<list.length){const s=list[i++];notice('Buscando originales '+i+' de '+list.length);for(const l of s.links){try{await attach(s,await downloadOriginal(l.url),l.origin,l.url);ok++;break}catch{}}}});await Promise.all(workers);toast(ok+' originales descargados de '+list.length+'. Si falla una fuente, importa o arrastra el archivo.')});
$('add').onclick=()=>{$('radioName').value='';$('addDialog').showModal();$('radioName').focus()};document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$('addForm').onsubmit=async e=>{e.preventDefault();const name=$('radioName').value.trim();if(!name)return;const s=emptyRecord({id:'manual-'+crypto.randomUUID(),name,group:'manual'});await save(s);$('addDialog').close();$('search').value=name;$('group').value='manual';$('filter').value='';render()};
$('demo').onclick=()=>withOperation('demo',async()=>{const id='demo--motor';let s=state.get(id);if(!s){s=emptyRecord({id,name:'Prueba del motor WASM',group:'manual'});const svg='<svg xmlns="http://www.w3.org/2000/svg" width="420" height="300" viewBox="0 0 420 300"><rect width="420" height="300" fill="#efe9df"/><path d="M65 152a145 145 0 0 1 290 0v24H65Z" fill="#5f4a38"/><path d="M110 155a100 100 0 0 1 200 0" fill="none" stroke="#efe9df" stroke-width="14"/><rect x="65" y="175" width="290" height="60" rx="14" fill="#a65e43"/><circle cx="210" cy="205" r="15" fill="#efe9df"/></svg>';await attach(s,await safeImage(new Blob([svg],{type:'image/svg+xml'}),'prueba.svg'),'Muestra sintética')} $('search').value='Prueba del motor';$('group').value='manual';$('filter').value='';render();const ok=await process(s);toast(ok?'Prueba completada: PNG + SVG generados localmente.':'Prueba incompleta. Revisa el mensaje del bloque.')});
$('export').onclick=()=>withOperation('export',async()=>{const approved=[...state.values()].filter(s=>s.approved&&s.result?.svg),entries=[],manifest=[],used=new Set();for(const s of approved){let name=s.slug;if(used.has(name))name+='-'+slug(s.id);used.add(name);entries.push([name+'.png',new Uint8Array(await s.result.png.arrayBuffer())],[name+'.svg',s.result.svg]);manifest.push({id:s.id,name:s.name,png:name+'.png',svg:name+'.svg',width:791,height:716})}entries.push(['manifest.json',JSON.stringify({version:1,stations:manifest},null,2)]);download(new Blob([zipStore(entries)],{type:'application/zip'}),'Sloth-logos-aprobados.zip');toast(approved.length+' logos aprobados exportados.')});
$('backup').onclick=()=>withOperation('backup',async()=>{const stations=[];for(const s of state.values()){if(!s.sources.length&&!s.result&&s.group!=='manual')continue;const sources=[];for(const c of s.sources){sources.push({...c,blob:await encodeBase64(c.blob),mime:c.blob.type})}const result=s.result?{...s.result,png:await encodeBase64(s.result.png)}:null;stations.push({...s,sources,result})}download(new Blob([JSON.stringify({kind:'sloth-logo-studio-backup',version:1,stations})],{type:'application/json'}),'Sloth-Logo-Studio-copia.json');toast('Copia local descargada.')});
$('import').onclick=()=>$('importFile').click();$('importFile').onchange=()=>{const f=$('importFile').files[0];$('importFile').value='';if(f)withOperation('import',()=>importWorkspace(f))};
async function importWorkspace(f){
 if(f.size>100_000_000)throw Error('El lote supera 100 MB');const data=JSON.parse(await f.text());if(data.version!==1||!['sloth-logo-studio-workspace','sloth-logo-studio-backup'].includes(data.kind)||!Array.isArray(data.stations)||data.stations.length>2000)throw Error('Formato de lote no reconocido.');
 const records=[];let skip=0,errors=0;const seen=new Set();
 for(const [i,r] of data.stations.entries()){notice('Importando '+(i+1)+' de '+data.stations.length);if(typeof r.id!=='string'||!r.id||typeof r.name!=='string'||seen.has(r.id)){errors++;continue}seen.add(r.id);const existing=state.get(r.id);if(existing&&(existing.sources.length||existing.result)){skip++;continue}
 try{const s=existing?{...existing,sources:[]}:emptyRecord(r);s.settings=normalizeSettings(r.settings);for(const raw of (r.sources||[]).slice(0,20)){try{const im=await safeImage(decodeBase64(raw.blob,raw.mime),raw.filename||'original');s.sources.push({...im,id:String(raw.id||crypto.randomUUID()),origin:String(raw.origin||'Lote privado'),url:http(raw.url)})}catch{errors++}}
 s.sourceId=s.sources.find(x=>x.id===r.sourceId)?.id||s.sources[0]?.id||null;if(r.result?.png){try{const p=await safeImage(decodeBase64(r.result.png,'image/png'),'resultado.png');if(p.width!==791||p.height!==716)throw Error('Dimensiones incorrectas');const svg=r.result.svg?validVector(r.result.svg):null;s.result={png:p.blob,svg,diag:{method:String(r.result.diag?.method||'Resultado importado'),warnings:Array.isArray(r.result.diag?.warnings)?r.result.diag.warnings.map(String):[]}};s.approved=data.kind==='sloth-logo-studio-backup'&&!!r.approved&&!!svg}catch{errors++}}records.push(s)}catch{errors++}}
 if(storageOK)try{await writeMany(records)}catch{storageOK=false;notice('No se pudo guardar. Descarga una copia antes de cerrar.')}for(const s of records)state.set(s.id,s);render();toast(records.length+' radios importadas'+(skip?' · '+skip+' conservadas sin sobrescribir':'')+(errors?' · '+errors+' elementos inválidos omitidos':'')+'.')
}
for(const id of ['search','group','filter'])$(id).addEventListener(id==='search'?'input':'change',render);
window.addEventListener('pagehide',()=>{for(const u of urls.values())URL.revokeObjectURL(u)});
async function init(){try{const r=await fetch('./catalog.json');if(!r.ok)throw Error('No se pudo abrir el catálogo');const data=await r.json();for(const x of data.stations)state.set(x.id,emptyRecord(x))}catch(e){notice(e.message)}try{for(const x of await readAll())state.set(x.id,x)}catch{storageOK=false;notice('No se pudo abrir almacenamiento local. Exporta antes de cerrar.')}render();try{const p=await request('probe');$('engineStatus').textContent='WASM listo · Inkvec '+p.version+' · 791×716'}catch{$('engineStatus').textContent='WASM · verifica Inkvec al procesar'}}
init();
