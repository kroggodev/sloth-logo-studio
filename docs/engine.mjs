export const WIDTH=791,HEIGHT=716;
export const VARIANTS=['Topología','Topología con negativos','Silueta de primer plano','Contraste claro','Contraste oscuro','Contraste cromático claro','Contraste cromático oscuro','Silueta'];
export function warningLabels(bits){return [[1,'Fondo ambiguo'],[2,'Sin modelo de color'],[4,'Zona negativa extensa'],[8,'Cortes fragmentados'],[16,'Regiones no conectadas']].filter(([n])=>bits&n).map(([,s])=>s)}
export async function loadMonochrome(bytes){
 const {instance}=await WebAssembly.instantiate(bytes,{env:{abort(){throw Error('El motor monocromático WASM rechazó los parámetros.')}}});
 const e=instance.exports;
 return {process(rgba,w,h,opts={}){
  if(w<1||h<1||w>820||h>820||rgba.byteLength!==w*h*4)throw Error('Tamaño de entrada no válido');
  const ptr=e.allocate(rgba.byteLength);new Uint8Array(e.memory.buffer,ptr,rgba.byteLength).set(rgba);
  const mode={auto:0,topologia:1,claro:2,oscuro:3,silueta:4}[opts.mode||'auto'];
  const result=e.process(w,h,mode,opts.threshold??50,opts.margin??8,opts.invert?1:0);
  if(!result)throw Error('No se pudo aislar un logo visible. Prueba otro modo o umbral.');
  const data=new Uint8Array(e.memory.buffer,e.resultPtr(),e.resultLen()).slice();
  if(data.length!==WIDTH*HEIGHT*4)throw Error('Dimensiones no válidas');
  const diag={engine:'monochrome-wasm-v1',method:VARIANTS[e.selectedMode()],mode:e.selectedMode(),warnings:warningLabels(e.warnings()),quality:e.score(),regions:e.regionsDetected()};
  // Managed AssemblyScript input/output arrays remain alive; reclaim temporaries
  // so repeated processing does not grow the browser worker indefinitely.
  e.__collect();
  return {data,width:WIDTH,height:HEIGHT,diag};
 }};
}
const table=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;table[i]=c>>>0}
export function crc32(a){let c=0xffffffff;for(const n of a)c=table[(c^n)&255]^(c>>>8);return (c^0xffffffff)>>>0}
export function concat(parts){const length=parts.reduce((n,a)=>n+a.length,0);const out=new Uint8Array(length);let p=0;for(const a of parts){out.set(a,p);p+=a.length}return out}
function be(n){const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b}
const enc=new TextEncoder();
function chunk(type,bytes){const t=enc.encode(type),body=concat([t,bytes]);return concat([be(bytes.length),body,be(crc32(body))])}
function storedZlib(bytes){const chunks=[new Uint8Array([0x78,0x01])];for(let i=0;i<bytes.length;){const n=Math.min(65535,bytes.length-i),h=new Uint8Array(5);h[0]=i+n===bytes.length?1:0;const v=new DataView(h.buffer);v.setUint16(1,n,true);v.setUint16(3,65535-n,true);chunks.push(h,bytes.subarray(i,i+n));i+=n}let s1=1,s2=0;for(const n of bytes){s1=(s1+n)%65521;s2=(s2+s1)%65521}chunks.push(be((s2<<16)|s1));return concat(chunks)}
export async function encodePNG(rgba,w=WIDTH,h=HEIGHT){const data=new Uint8Array(h*(1+w*4));for(let y=0;y<h;y++)data.set(rgba.subarray(y*w*4,(y+1)*w*4),y*(w*4+1)+1);let compressed;
 if(typeof CompressionStream!=='undefined'){const s=new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));compressed=new Uint8Array(await new Response(s).arrayBuffer())}else compressed=storedZlib(data);
 return concat([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',concat([be(w),be(h),new Uint8Array([8,6,0,0,0])])),chunk('IDAT',compressed),chunk('IEND',new Uint8Array(0))])
}
export function traceSVG(core,inkvec,png,settings={}){
 let p;
 try{
  if(inkvec.version()!=='0.3.6')throw Error('Versión de Inkvec inesperada');
  p=core.prepare(png,JSON.stringify({mode:'balanced',detail:'balanced',colors:2,removeBackground:false,...settings}));
  const svg=inkvec.trace_json(p.bytes(),p.options()),shapes=core.validate_svg(svg,p.width(),p.height());
  if(/<image\b/i.test(svg)||!shapes||p.width()!==WIDTH||p.height()!==HEIGHT)throw Error('El SVG no cumple el formato de salida.');
  return {svg,shapes};
 }finally{p?.free()}
}
export function zipStore(entries){
 const locals=[],central=[];let offset=0;
 for(const [name,raw] of entries){const n=enc.encode(name),data=typeof raw==='string'?enc.encode(raw):new Uint8Array(raw),crc=crc32(data);
  const l=new Uint8Array(30),lv=new DataView(l.buffer);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x800,true);lv.setUint16(12,0x21,true);lv.setUint32(14,crc,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,n.length,true);
  const c=new Uint8Array(46),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,0x21,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);
  locals.push(l,n,data);central.push(c,n);offset+=l.length+n.length+data.length;
 }
 const directory=concat(central),end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,directory.length,true);v.setUint32(16,offset,true);return concat([...locals,directory,end]);
}
