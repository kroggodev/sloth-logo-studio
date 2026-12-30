import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {PNG} from 'pngjs';
import {loadMonochrome,encodePNG,traceSVG,WIDTH,HEIGHT,zipStore} from '../docs/engine.mjs';
const root=path.resolve(import.meta.dirname,'..');
const mono=await loadMonochrome(await fs.readFile(path.join(root,'docs/wasm/monochrome.wasm')));
let pixels=(w,h,f)=>{const a=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)a.set(f(x,y),4*(y*w+x));return a};
const triangle=pixels(80,60,(x,y)=>x>20&&x<60&&y>10&&y<50?[12,24,44,255]:[0,0,0,0]);
function assertContract(r){assert.equal(r.data.length,WIDTH*HEIGHT*4);let seen=0,transparent=0;for(let i=0;i<r.data.length;i+=4){assert.equal(r.data[i],255);assert.equal(r.data[i+1],255);assert.equal(r.data[i+2],255);if(r.data[i+3])seen++;else transparent++}assert.ok(seen&&transparent)}
test('single color alpha and aspect ratio',()=>{const r=mono.process(triangle,80,60,{mode:'auto'});assertContract(r);assert.equal(r.diag.engine,'monochrome-wasm-v1');assert.equal(r.data[3],0);assert.equal(r.data[(358*791+395)*4+3],255)});
test('edge-connected background, nested color inverse',()=>{const a=pixels(100,100,(x,y)=>{const q=Math.hypot(x-50,y-50);return q>42?[245,245,245,255]:q>18?[30,90,145,255]:[250,217,44,255]});const r=mono.process(a,100,100,{mode:'topologia'});assertContract(r);assert.equal(r.data[(358*791+395)*4+3],0);assert.ok(r.data[(358*791+545)*4+3]>200)});
test('manual threshold modes and inversion',()=>{const a=pixels(50,40,(x,y)=>[x<25?20:235,x<25?20:235,x<25?20:235,255]);assertContract(mono.process(a,50,40,{mode:'claro'}));assertContract(mono.process(a,50,40,{mode:'oscuro',margin:24,invert:1}))});
test('empty alpha rejects',()=>{assert.throws(()=>mono.process(new Uint8Array(16*16*4),16,16),/visible/)});
test('invalid dimensions reject',()=>{assert.throws(()=>mono.process(new Uint8Array(8),1000,2),/Tamaño/)});
test('PNG exact color/alpha roundtrip',async()=>{const r=mono.process(triangle,80,60);const bytes=await encodePNG(r.data);const png=PNG.sync.read(Buffer.from(bytes));assert.equal(png.width,791);assert.equal(png.height,716);assert.deepEqual(png.data,Buffer.from(r.data))});
test('ZIP local header',()=>{const z=zipStore([['a.txt','abc']]);assert.equal(new DataView(z.buffer).getUint32(0,true),0x04034b50);assert.equal(new DataView(z.buffer).getUint32(z.length-22,true),0x06054b50)});
test('Inkvec genuine SVG',async()=>{const dir=process.env.INKVEC_TEST_DIR||path.join(root,'docs/wasm');
 const core=await import(path.join(dir,'vector_core.mjs')),inkvec=await import(path.join(dir,'inkvec_wasm.mjs'));
 core.initSync({module:await fs.readFile(path.join(dir,'vector_core_bg.wasm'))});inkvec.initSync({module:await fs.readFile(path.join(dir,'inkvec_wasm_bg.wasm'))});
 const r=mono.process(triangle,80,60),png=await encodePNG(r.data),{svg,shapes}=traceSVG(core,inkvec,png);assert.ok(shapes>0&&svg.includes('<svg')&&!svg.includes('<image'));assert.ok(/791/.test(svg)&&/716/.test(svg))
});
