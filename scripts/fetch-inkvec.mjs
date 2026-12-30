import fs from 'node:fs/promises';
import crypto from 'node:crypto';
const base='https://kroggodev.github.io/kroggo-vectorizer-web/wasm/';
const files=[['core/vector_core_bg.wasm','000a2a16d0c29fbf3e7c72b7cdbffc9bba8b63ee7d0c753ecdd96ad390c63b11'],['inkvec/inkvec_wasm_bg.wasm','a5923691c3397a7242f7da41ca594299059e521aff8032c894473e42f1f8e07a']];
const dir=new URL('../docs/wasm/',import.meta.url);
await fs.mkdir(dir,{recursive:true});
for(const [path,hash] of files){const r=await fetch(base+path);if(!r.ok)throw Error('Error descargando '+path);const data=Buffer.from(await r.arrayBuffer());if(crypto.createHash('sha256').update(data).digest('hex')!==hash)throw Error('SHA-256 distinto: '+path);await fs.writeFile(new URL(path.split('/').pop(),dir),data);console.log(path+' verificado')}
