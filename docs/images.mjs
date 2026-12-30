const MIME=['image/png','image/jpeg','image/webp','image/svg+xml','image/gif'];
const MAX=8_000_000;
function validSvg(text){
 if(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))throw Error('SVG con DTD o recursos externos no permitido');
 const doc=new DOMParser().parseFromString(text,'image/svg+xml');if(doc.querySelector('parsererror')||doc.documentElement.localName!=='svg')throw Error('SVG inválido');
 for(const e of doc.querySelectorAll('*')){
  if(['script','foreignObject','image','iframe','audio','video','animate','set','feImage','filter','use'].includes(e.localName)&&e.localName!=='use')throw Error('SVG con contenido activo o raster incrustado no permitido');
  for(const a of e.attributes){if(/^on/i.test(a.localName)||((a.localName==='href'||a.localName==='src')&&!a.value.startsWith('#'))||/url\(\s*["']?(?![#])/i.test(a.value.replace(/url\(["']?#/gi,'local(')))throw Error('SVG con recursos externos no permitido')}
  if(e.localName==='style'&&(/@import/i.test(e.textContent)||/url\(\s*["']?(?![#])/i.test(e.textContent.replace(/url\(["']?#/gi,'local('))))throw Error('CSS externo no permitido')
 }
 return new Blob([new XMLSerializer().serializeToString(doc.documentElement)],{type:'image/svg+xml'})
}
export async function safeImage(blob,name='logo'){
 if(!(blob instanceof Blob)||blob.size<20||blob.size>MAX)throw Error('Imagen inválida o de más de 8 MB');
 let type=blob.type.toLowerCase().split(';')[0];
 const bytes=new Uint8Array(await blob.slice(0,40).arrayBuffer()),text=new TextDecoder().decode(bytes).trimStart();
 if(bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47)type='image/png';
 else if(bytes[0]===0xff&&bytes[1]===0xd8)type='image/jpeg';
 else if(text.startsWith('RIFF')&&text.includes('WEBP'))type='image/webp';
 else if(text.startsWith('GIF8'))type='image/gif';
 else if(text.startsWith('<svg')||text.startsWith('<?xml')||/\.svg$/i.test(name)&&type==='image/svg+xml')type='image/svg+xml';
 else throw Error('Formato no reconocido. Usa PNG, JPEG, WebP, GIF o SVG.');
 if(!MIME.includes(type))throw Error('Formato no permitido.');
 const canon=type==='image/svg+xml'?validSvg(await blob.text()):new Blob([blob],{type});
 const im=await loadImage(canon);if(!im.naturalWidth||!im.naturalHeight||im.naturalWidth*im.naturalHeight>30_000_000)throw Error('Imagen demasiado grande o inválida');
 return {blob:canon,width:im.naturalWidth,height:im.naturalHeight,format:type.split('/')[1].toUpperCase().replace('+XML',''),filename:name}
}
function loadImage(blob){return new Promise((ok,fail)=>{const url=URL.createObjectURL(blob),im=new Image();im.onload=()=>{URL.revokeObjectURL(url);ok(im)};im.onerror=()=>{URL.revokeObjectURL(url);fail(Error('El navegador no pudo abrir la imagen.'))};im.src=url})}
export async function decodeRGBA(blob){
 const im=await loadImage(blob),k=Math.min(1,820/Math.max(im.naturalWidth,im.naturalHeight));
 const width=Math.max(1,Math.round(im.naturalWidth*k)),height=Math.max(1,Math.round(im.naturalHeight*k));
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const c=canvas.getContext('2d',{willReadFrequently:true});c.imageSmoothingQuality='high';c.drawImage(im,0,0,width,height);return {rgba:c.getImageData(0,0,width,height).data.buffer,width,height}
}
export async function downloadOriginal(url){
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw Error('Solo se permiten enlaces HTTPS públicos');
 const r=await fetch(u.href,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('La fuente no está disponible');if(Number(r.headers.get('content-length'))>MAX)throw Error('Imagen demasiado grande');
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX)throw Error('Imagen demasiado grande');chunks.push(value)}}finally{reader.cancel().catch(()=>{})}
 return safeImage(new Blob(chunks,{type:r.headers.get('content-type')?.split(';')[0]||''}),u.pathname.split('/').pop()||'original')
}
export function decodeBase64(s,type){
 if(typeof s!=='string'||s.length>12_000_000)throw Error('Tamaño de datos no válido');
 const binary=atob(s);const a=new Uint8Array(binary.length);for(let i=0;i<a.length;i++)a[i]=binary.charCodeAt(i);return new Blob([a],{type})
}
export async function encodeBase64(blob){const a=new Uint8Array(await blob.arrayBuffer());let out='';for(let i=0;i<a.length;i+=32768)out+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(out)}
export function validVector(svg){
 if(typeof svg!=='string'||svg.length>6_000_000||/<(?:script|image|foreignObject|iframe|filter|animate|set)\b|<!DOCTYPE|<!ENTITY|\son\w+\s*=|href\s*=\s*["'](?!#)/i.test(svg))throw Error('SVG final no válido');
 const d=new DOMParser().parseFromString(svg,'image/svg+xml');
 const root=d.documentElement;if(root.localName!=='svg'||d.querySelector('parsererror'))throw Error('SVG final no válido');
 if(!(Number(root.getAttribute('width'))===791&&Number(root.getAttribute('height'))===716)&&root.getAttribute('viewBox')!=='0 0 791 716')throw Error('El SVG no tiene dimensiones 791 × 716');
 // Built-in generated SVGs only use flat paths. Reject URLs and unexpected elements before saving.
 for(const e of d.querySelectorAll('*')){if(!['svg','g','path','rect','circle','ellipse','polygon','polyline','line','defs','clipPath','title','desc'].includes(e.localName))throw Error('Contenido SVG no admitido');for(const a of e.attributes)if(/url\s*\(/i.test(a.value)&&!/url\(#[\w.-]+\)/i.test(a.value))throw Error('Referencia SVG no admitida')}
 return svg
}
