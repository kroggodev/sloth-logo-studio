import fs from 'node:fs/promises';
import path from 'node:path';
import {PNG} from 'pngjs';
import {loadMonochrome,encodePNG,traceSVG} from '../docs/engine.mjs';
const dir=path.resolve(process.argv[2]),engine=path.resolve(process.argv[3]);
const mono=await loadMonochrome(await fs.readFile(new URL('../docs/wasm/monochrome.wasm',import.meta.url)));
const core=await import(path.join(engine,'vector_core.mjs')),inkvec=await import(path.join(engine,'inkvec_wasm.mjs'));
core.initSync({module:await fs.readFile(path.join(engine,'vector_core_bg.wasm'))});inkvec.initSync({module:await fs.readFile(path.join(engine,'inkvec_wasm_bg.wasm'))});
const rows=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8')),results=[];
await fs.mkdir(path.join(dir,'outputs'),{recursive:true});
for(const row of rows){
 const start=performance.now(),r={name:row.name,cohort:row.cohort,station:row.station,v4mode:row.v4mode};
 try{
  const png=PNG.sync.read(await fs.readFile(row.input)),ref=PNG.sync.read(await fs.readFile(row.reference));
  const result=mono.process(png.data,png.width,png.height);
  r.mask_ms=Math.round(performance.now()-start);r.wasm_mode=result.diag.method;r.warnings=result.diag.warnings;
  let min=0,max=0,white=true,visible=0,transparent=0;
  for(let i=0;i<result.data.length;i+=4){for(let j=0;j<3;j++)if(result.data[i+j]!==255)white=false;const a=result.data[i+3],b=ref.data[i+3];min+=Math.min(a,b);max+=Math.max(a,b);if(a>8)visible++;if(!a)transparent++}
  r.reference_iou=min/max;r.png_valid=white&&visible>0&&transparent>0;
  const bytes=await encodePNG(result.data),svgStart=performance.now(),s=traceSVG(core,inkvec,bytes);r.trace_ms=Math.round(performance.now()-svgStart);r.svg_valid=true;r.shapes=s.shapes;
  await fs.writeFile(path.join(dir,'outputs',row.name+'.png'),bytes);await fs.writeFile(path.join(dir,'outputs',row.name+'.svg'),s.svg);
 }catch(e){r.error=String(e)}
 r.total_ms=Math.round(performance.now()-start);results.push(r);console.log(results.length,row.station,r.reference_iou?.toFixed(3),r.total_ms,r.error||r.wasm_mode);
 await fs.writeFile(path.join(dir,'benchmark.json'),JSON.stringify(results,null,2));
}
