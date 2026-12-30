// Sloth Logo Studio. Browser-native implementation of v4's topology/contrast strategy.
// Differences from Python: 5-bit weighted median cut, 4-neighbour region propagation,
// chamfer edge-distance scoring and bilinear resampling. No identity or OCR inference.
let input = new Uint8Array(0);
let output = new Uint8Array(0);
let modeUsed: i32 = 0, warningBits: i32 = 0, regionCount: i32 = 0;
let chosenScore: f64 = 0;
const OW:i32=791, OH:i32=716;
export function allocate(length:i32):usize {
  if(length < 4 || length > 820*820*4) throw new Error("Input exceeds 820×820 limit");
  input=new Uint8Array(length); return input.dataStart;
}
export function resultPtr():usize{return output.dataStart}
export function resultLen():i32{return output.length}
export function selectedMode():i32{return modeUsed}
export function warnings():i32{return warningBits}
export function regionsDetected():i32{return regionCount}
export function score():f64{return chosenScore}
function clamp(x:f64,min:f64,max:f64):f64{return Math.max(min,Math.min(max,x))}
function byte(x:f64):u8{return <u8>clamp(Math.round(x),0,255)}
function edge(i:i32,w:i32,h:i32,k:i32=1):bool {
  const x=i%w,y=i/w;return x<k||x>=w-k||y<k||y>=h-k;
}
function adj(i:i32,w:i32,h:i32,d:i32):i32 {
 const x=i%w,y=i/w;
 if(d==0)return x>0?i-1:-1;
 if(d==1)return x<w-1?i+1:-1;
 if(d==2)return y>0?i-w:-1;
 return y<h-1?i+w:-1;
}
function linear(x:f64):f64{return x<=0.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)}
function labf(x:f64):f64{return x>0.008856451679?Math.pow(x,1.0/3.0):x/0.128418549+.13793103448}
function labColor(r:f64,g:f64,b:f64,out:Float32Array,p:i32):void{
 const R=linear(r/255),G=linear(g/255),B=linear(b/255);
 const x=labf((R*.4124564+G*.3575761+B*.1804375)/.95047);
 const y=labf(R*.2126729+G*.7151522+B*.0721750);
 const z=labf((R*.0193339+G*.1191920+B*.9503041)/1.08883);
 out[p]=<f32>(116*y-16);out[p+1]=<f32>(500*(x-y));out[p+2]=<f32>(200*(y-z));
}
function labs(a:Uint8Array):Float32Array{
 const out=new Float32Array(a.length/4*3);
 // Cache lab for exact RGB; the dense lookup avoids repeated pow for flat artwork.
 const cache=new Map<i32,i32>();const vals=new Array<f32>();
 for(let i=0;i<a.length/4;i++){
  const p=4*i,key=(<i32>a[p]<<16)|(<i32>a[p+1]<<8)|a[p+2];
  if(cache.has(key)){const j=cache.get(key);out[i*3]=vals[j];out[i*3+1]=vals[j+1];out[i*3+2]=vals[j+2];}
  else {labColor(a[p],a[p+1],a[p+2],out,i*3);if(cache.size<65536){cache.set(key,vals.length);vals.push(out[i*3]);vals.push(out[i*3+1]);vals.push(out[i*3+2]);}}
 }
 return out;
}
function dist(a:Float32Array,p:i32,b:Float32Array,q:i32):f64{
 const x=<f64>a[p]-b[q],y=<f64>a[p+1]-b[q+1],z=<f64>a[p+2]-b[q+2];return x*x+y*y+z*z;
}
class Bin { constructor(public key:i32,public n:i32,public r:i32,public g:i32,public b:i32){} }
class Box {
 bins:Array<Bin>; count:i32=0; channel:i32=0; spread:i32=0;
 constructor(bins:Array<Bin>){
  this.bins=bins;let r0=255,r1=0,g0=255,g1=0,b0=255,b1=0;
  for(let i=0;i<bins.length;i++){const v=bins[i];this.count+=v.n;const r=(v.key>>10)&31,g=(v.key>>5)&31,b=v.key&31;
   if(r<r0)r0=r;if(r>r1)r1=r;if(g<g0)g0=g;if(g>g1)g1=g;if(b<b0)b0=b;if(b>b1)b1=b;}
  this.spread=r1-r0; if(g1-g0>this.spread){this.spread=g1-g0;this.channel=1;} if(b1-b0>this.spread){this.spread=b1-b0;this.channel=2;}
 }
}
function binCompareR(a:Bin,b:Bin):i32{return ((a.key>>10)&31)-((b.key>>10)&31)}
function binCompareG(a:Bin,b:Bin):i32{return ((a.key>>5)&31)-((b.key>>5)&31)}
function binCompareB(a:Bin,b:Bin):i32{return (a.key&31)-(b.key&31)}
function countCompare(a:Box,b:Box):i32{return b.count-a.count}
function palette(a:Uint8Array, use:Uint8Array, n:i32,minShare:f64,merge:f64):Float32Array{
 const counts=new Int32Array(32768),rr=new Int32Array(32768),gg=new Int32Array(32768),bb=new Int32Array(32768);let total=0;
 for(let i=0;i<use.length;i++){if(!use[i])continue;const p=i*4,r=<i32>a[p],g=<i32>a[p+1],b=<i32>a[p+2],k=((r>>3)<<10)|((g>>3)<<5)|(b>>3);
  counts[k]++;rr[k]+=r;gg[k]+=g;bb[k]+=b;total++;}
 if(!total)return new Float32Array(0);
 const bins=new Array<Bin>();for(let i=0;i<32768;i++)if(counts[i])bins.push(new Bin(i,counts[i],rr[i],gg[i],bb[i]));
 const boxes=new Array<Box>();boxes.push(new Box(bins));
 while(boxes.length<n){
  let j=-1,best:i32=0;for(let k=0;k<boxes.length;k++){const x=boxes[k];if(x.bins.length<2)continue;const s=x.spread*x.count;if(s>best){best=s;j=k;}}
  if(j<0)break;
  const box=boxes[j],ar=box.bins;if(box.channel==0)ar.sort(binCompareR);else if(box.channel==1)ar.sort(binCompareG);else ar.sort(binCompareB);
  let acc=0,split=1;for(let k=0;k<ar.length-1;k++){acc+=ar[k].n;if(acc>=box.count/2){split=k+1;break;}split=k+1;}
  boxes[j]=new Box(ar.slice(0,split));boxes.push(new Box(ar.slice(split)));
 }
 boxes.sort(countCompare);
 const centers=new Float32Array(n*3),weights=new Int32Array(n);let size=0;
 const v=new Float32Array(3);
 for(let i=0;i<boxes.length;i++){const box=boxes[i];if(<f64>box.count/total<minShare)continue;
  let r=0,g=0,b=0;for(let j=0;j<box.bins.length;j++){const x=box.bins[j];r+=x.r;g+=x.g;b+=x.b;}
  labColor(<f64>r/box.count,<f64>g/box.count,<f64>b/box.count,v,0);
  let idx=-1,dd=merge*merge;for(let j=0;j<size;j++){const d=dist(centers,j*3,v,0);if(d<dd){idx=j;dd=d;}}
  if(idx>=0){const q=weights[idx]+box.count;for(let k=0;k<3;k++)centers[idx*3+k]=<f32>((<f64>centers[idx*3+k]*weights[idx]+<f64>v[k]*box.count)/q);weights[idx]=q;}
  else{for(let k=0;k<3;k++)centers[size*3+k]=v[k];weights[size]=box.count;size++;}
 }
 return centers.slice(0,size*3);
}
class Nearest {
 constructor(public labels:Int32Array,public distance:Float32Array){}
}
function nearest(a:Float32Array,c:Float32Array):Nearest{
 const n=a.length/3,l=new Int32Array(n),dd=new Float32Array(n);
 for(let i=0;i<n;i++){let best:f64=1e20,k=0;for(let j=0;j<c.length/3;j++){const d=dist(a,i*3,c,j*3);if(d<best){best=d;k=j;}}l[i]=k;dd[i]=<f32>best;}
 return new Nearest(l,dd);
}
function flood(eligible:Uint8Array,w:i32,h:i32):Uint8Array{
 const n=w*h,visited=new Uint8Array(n),q=new Int32Array(n);let head=0,tail=0;
 for(let i=0;i<n;i++)if(edge(i,w,h)&&eligible[i]){visited[i]=1;q[tail++]=i;}
 while(head<tail){const i=q[head++];for(let d=0;d<4;d++){const k=adj(i,w,h,d);if(k>=0&&eligible[k]&&!visited[k]){visited[k]=1;q[tail++]=k;}}}
 return visited;
}
class BG{constructor(public fg:Uint8Array,public removed:Uint8Array,public state:i32,public count:i32){}}
function background(a:Uint8Array,lab:Float32Array,w:i32,h:i32):BG{
 const n=w*h,fg=new Uint8Array(n),use=new Uint8Array(n),z=new Uint8Array(n);
 let border=0,op=0,total=0;const k=max<i32>(1,<i32>Math.round(min<i32>(w,h)*.025));
 for(let i=0;i<n;i++){if(a[i*4+3]>127){fg[i]=1;total++;}if(edge(i,w,h,min<i32>(k,max<i32>(1,min<i32>(w,h)/4)))){border++;if(fg[i]){op++;use[i]=1;}}}
 if(<f64>op/max<i32>(1,border)<.96)return new BG(fg,z,0,total);
 const colors=palette(a,use,10,.025,10);if(!colors.length)return new BG(fg,z,2,total);
 const dd=nearest(lab,colors).distance,eligible=new Uint8Array(n);
 for(let i=0;i<n;i++)if(fg[i]&&dd[i]<=576)eligible[i]=1;
 const removed=flood(eligible,w,h);let ct=0;for(let i=0;i<n;i++)ct+=removed[i];
 if(<f64>ct/max<i32>(1,total)<.18||<f64>(total-ct)/max<i32>(1,total)<.05)return new BG(fg,z,2,total);
 for(let i=0;i<n;i++)if(removed[i])fg[i]=0;
 return new BG(fg,removed,1,total-ct);
}
class Reg{constructor(public ids:Int32Array,public colors:Array<i32>,public areas:Array<i32>){}}
function regions(labels:Int32Array,fg:Uint8Array,w:i32,h:i32):Reg{
 const n=w*h,ids=new Int32Array(n),q=new Int32Array(n),colors=new Array<i32>(),areas=new Array<i32>();colors.push(-1);areas.push(0);
 for(let i=0;i<n;i++){if(!fg[i]||ids[i])continue;const c=labels[i],id=colors.length;let head=0,tail=0;ids[i]=id;q[tail++]=i;
  while(head<tail){const p=q[head++];for(let d=0;d<4;d++){const k=adj(p,w,h,d);if(k>=0&&fg[k]&&!ids[k]&&labels[k]==c){ids[k]=id;q[tail++]=k;}}}
  colors.push(c);areas.push(tail);
 }
 // Tiny islands inherit neighbouring large region using multi-source propagation.
 const lut=new Int32Array(colors.length),newColors=new Array<i32>(),newAreas=new Array<i32>();newColors.push(-1);newAreas.push(0);
 for(let i=1;i<colors.length;i++)if(areas[i]>=8){lut[i]=newColors.length;newColors.push(colors[i]);newAreas.push(areas[i]);}
 if(newColors.length<=1)return new Reg(ids,colors,areas);
 let head=0,tail=0;for(let i=0;i<n;i++){ids[i]=lut[ids[i]];if(ids[i])q[tail++]=i;}
 while(head<tail){const i=q[head++];for(let d=0;d<4;d++){const k=adj(i,w,h,d);if(k>=0&&fg[k]&&!ids[k]){ids[k]=ids[i];q[tail++]=k;}}}
 return new Reg(ids,newColors,newAreas);
}
function addPair(map:Map<i64,i32>,a:i32,b:i32,n:i32):void{
 if(a==b)return;const k=<i64>min<i32>(a,b)*n+max<i32>(a,b);
 map.set(k,map.has(k)?map.get(k)+1:1);
}
function depths(r:Reg,c:Float32Array,w:i32,h:i32):Int32Array{
 const n=r.colors.length, map=new Map<i64,i32>(),ids=r.ids;
 for(let i=0;i<ids.length;i++){
  const x=i%w,y=i/w, a=ids[i];if(x==0)addPair(map,a,0,n);if(y==0)addPair(map,a,0,n);
  addPair(map,a,x<w-1?ids[i+1]:0,n);addPair(map,a,y<h-1?ids[i+w]:0,n);
 }
 const head=new Int32Array(n);head.fill(-1);
 const keys=map.keys(),to=new Int32Array(keys.length*2),next=new Int32Array(keys.length*2),weights=new Uint8Array(keys.length*2);
 let edgeCount=0;
 for(let i=0;i<keys.length;i++){const k=keys[i];if(map.get(k)<3)continue;const u=<i32>(k/n),v=<i32>(k%n);
  const weight:u8=(u==0||dist(c,r.colors[u]*3,c,r.colors[v]*3)>=289)?1:0;
  to[edgeCount]=v;weights[edgeCount]=weight;next[edgeCount]=head[u];head[u]=edgeCount++;
  to[edgeCount]=u;weights[edgeCount]=weight;next[edgeCount]=head[v];head[v]=edgeCount++;
 }
 const ds=new Int32Array(n);ds.fill(999);ds[0]=0;const q=new Array<i32>();q.push(0);
 // All weights are 0 or 1; queue relaxation computes shortest depths.
 for(let j=0;j<q.length;j++){const u=q[j];for(let e=head[u];e>=0;e=next[e]){const v=to[e],nd=ds[u]+weights[e];if(nd<ds[v]){ds[v]=nd;q.push(v);}}}
 return ds;
}
function alpha(a:Uint8Array):Uint8Array{const b=new Uint8Array(a.length/4);for(let i=0;i<b.length;i++)b[i]=a[i*4+3];return b}
function resample(a:Uint8Array,w:i32,h:i32,nw:i32,nh:i32,channels:i32):Uint8Array{
 if(w==nw&&h==nh)return a.slice();
 const out=new Uint8Array(nw*nh*channels);
 for(let y=0;y<nh;y++){const sy=clamp((y+.5)*h/nh-.5,0,h-1),y0=<i32>sy,y1=min<i32>(h-1,y0+1),fy=sy-y0;
  for(let x=0;x<nw;x++){const sx=clamp((x+.5)*w/nw-.5,0,w-1),x0=<i32>sx,x1=min<i32>(w-1,x0+1),fx=sx-x0;
   for(let c=0;c<channels;c++){const p=(y*nw+x)*channels+c;out[p]=byte((<f64>a[(y0*w+x0)*channels+c]*(1-fx)+<f64>a[(y0*w+x1)*channels+c]*fx)*(1-fy)+(<f64>a[(y1*w+x0)*channels+c]*(1-fx)+<f64>a[(y1*w+x1)*channels+c]*fx)*fy);}
  }
 }
 return out;
}
function matteToAlpha(a:Uint8Array,removed:Uint8Array,cut:Uint8Array,w:i32,h:i32,rw:i32,rh:i32):Uint8Array{
 const m=new Uint8Array(w*h);
 for(let i=0;i<m.length;i++){
  const v=removed[i]||cut[i]?1.:0.;let b=v*.888,weight=.888;
  for(let d=0;d<4;d++){const k=adj(i,w,h,d);if(k>=0){b+=(removed[k]||cut[k]?1.:0.)*.028;weight+=.028;}}
  m[i]=byte(255*(1-b/weight));
 }
 const n=resample(m,w,h,rw,rh,1),out=alpha(a);for(let i=0;i<out.length;i++)out[i]=byte(<f64>out[i]*n[i]/255);return out;
}
class Topology{constructor(public guarded:Uint8Array,public negatives:Uint8Array,public w:i32,public h:i32,public colors:i32,public warning:i32,public regions:i32){}}
function topology(raw:Uint8Array,rw:i32,rh:i32):Topology{
 const factor=Math.min(1,720.0/max<i32>(rw,rh)),w=max<i32>(1,<i32>Math.round(rw*factor)),h=max<i32>(1,<i32>Math.round(rh*factor));
 const a=resample(raw,rw,rh,w,h,4),la=labs(a),bg=background(a,la,w,h),n=w*h,stable=new Uint8Array(n);
 let warnings=bg.state==2?1:0,stableCt=0;
 for(let i=0;i<n;i++){if(!bg.fg[i]||a[i*4+3]<245)continue;let good=true;for(let d=0;d<4;d++){const k=adj(i,w,h,d);if(k<0||dist(la,i*3,la,k*3)>=49){good=false;break;}}if(good){stable[i]=1;stableCt++;}}
 const c=palette(a,stableCt>=.2*bg.count?stable:bg.fg,14,.003,17);
 if(!bg.count||!c.length){const al=alpha(raw);return new Topology(al,al,rw,rh,0,warnings|2,0);}
 if(c.length==3&&bg.state!=1){const al=alpha(raw);return new Topology(al,al,rw,rh,1,warnings,1);}
 const r=regions(nearest(la,c).labels,bg.fg,w,h),ds=depths(r,c,w,h),cut=new Uint8Array(n);let count=0,nested=false;
 for(let i=1;i<ds.length;i++){if(ds[i]==999)warnings|=16;if(ds[i]>=3&&ds[i]<999&&(ds[i]&1)==1)nested=true;}
 for(let i=0;i<n;i++){const d=ds[r.ids[i]];if(bg.fg[i]&&d>0&&d<999&&(d&1)==0){cut[i]=1;count++;}}
 const share=<f64>count/max<i32>(1,bg.count);let guard=false;
 if(share>.8){warnings|=4;if(!nested)guard=true;}
 if(share>=.55&&r.colors.length-1>=50){warnings|=8;guard=true;}
 const negative=matteToAlpha(raw,bg.removed,cut,w,h,rw,rh);
 const normal=guard?matteToAlpha(raw,bg.removed,new Uint8Array(n),w,h,rw,rh):negative;
 return new Topology(normal,negative,rw,rh,c.length/3,warnings,r.colors.length-1);
}
function otsu(values:Uint8Array,support:Uint8Array):i32{
 const hist=new Int32Array(256);let count=0,mean=0;
 for(let i=0;i<values.length;i++)if(support[i]>127){hist[values[i]]++;count++;mean+=values[i];}
 let w=0,mu=0,best=-1.,th=0;
 for(let i=0;i<256;i++){w+=hist[i];mu+=hist[i]*i;if(!w||w==count)continue;const num=<f64>mean*w-<f64>mu*count,s=num*num/(<f64>w*(count-w));if(s>best){best=s;th=i;}}
 return th;
}
function contrast(values:Uint8Array,support:Uint8Array,th:f64,light:bool):Uint8Array{
 const m=new Uint8Array(values.length);for(let i=0;i<m.length;i++){let x=clamp((values[i]/255.-th)*18+.5,0,1);if(!light)x=1-x;m[i]=byte(x*support[i]);}return m;
}
function gradient(a:Uint8Array,w:i32,h:i32,channels:i32):Float32Array{
 const out=new Float32Array(w*h);
 for(let i=0;i<w*h;i++){let best=0.;const l=i%w>0?i-1:i,r=i%w<w-1?i+1:i,u=i>=w?i-w:i,d=i<w*(h-1)?i+w:i;
  for(let c=0;c<channels;c++){
   let L=<f64>a[l*channels+c],R=<f64>a[r*channels+c],U=<f64>a[u*channels+c],D=<f64>a[d*channels+c];
   if(channels==4&&c<3){L=L*a[l*4+3]/255+127.5*(1-a[l*4+3]/255.);R=R*a[r*4+3]/255+127.5*(1-a[r*4+3]/255.);U=U*a[u*4+3]/255+127.5*(1-a[u*4+3]/255.);D=D*a[d*4+3]/255+127.5*(1-a[d*4+3]/255.);}
   const dx=(R-L)/510,dy=(D-U)/510,mag=Math.sqrt(dx*dx+dy*dy);best=Math.max(best,mag);
  }out[i]=<f32>best;
 }return out;
}
function chamfer(e:Float32Array,w:i32,h:i32,threshold:f64):Float32Array{
 const d=new Float32Array(e.length);for(let i=0;i<d.length;i++)d[i]=e[i]>threshold?0:999;
 for(let i=0;i<d.length;i++){const x=i%w,y=i/w;let v=d[i];if(x)v=min<f32>(v,d[i-1]+1);if(y){v=min<f32>(v,d[i-w]+1);if(x)v=min<f32>(v,d[i-w-1]+1.4142);if(x<w-1)v=min<f32>(v,d[i-w+1]+1.4142);}d[i]=v;}
 for(let i=d.length-1;i>=0;i--){const x=i%w,y=i/w;let v=d[i];if(x<w-1)v=min<f32>(v,d[i+1]+1);if(y<h-1){v=min<f32>(v,d[i+w]+1);if(x)v=min<f32>(v,d[i+w-1]+1.4142);if(x<w-1)v=min<f32>(v,d[i+w+1]+1.4142);}d[i]=v;}
 return d;
}
class QualityCtx { constructor(public e:Float32Array,public ds:Float32Array,public threshold:f64,public w:i32,public h:i32){} }
function qualityCtx(a:Uint8Array,w:i32,h:i32):QualityCtx{
 const k=Math.min(1,260./max<i32>(w,h)),nw=max<i32>(1,<i32>Math.round(w*k)),nh=max<i32>(1,<i32>Math.round(h*k));
 const e=gradient(resample(a,w,h,nw,nh,4),nw,nh,4),hist=new Int32Array(256);
 for(let i=0;i<e.length;i++)hist[<i32>clamp(e[i]*255,0,255)]++;
 let ct=0,q=0;for(let i=0;i<256;i++){ct+=hist[i];if(ct>=e.length*.87){q=i;break;}}
 const th=Math.max(.035,q/255.*.55);return new QualityCtx(e,chamfer(e,nw,nh,th),th,nw,nh);
}
function quality(mask:Uint8Array,rw:i32,rh:i32,ctx:QualityCtx):f64{
 const w=ctx.w,h=ctx.h,sm=resample(mask,rw,rh,w,h,1),ed=gradient(sm,w,h,1),dt=chamfer(ed,w,h,.065);
 let num=0.,den=0.,prec=0.,precDen=0.,n=0,border=0,borderN=0,x0=w,x1=0,y0=h,y1=0;
 for(let i=0;i<sm.length;i++){
   const v=ctx.e[i]>ctx.threshold?Math.min(ctx.e[i],.24):0.;
   den+=v;num+=v*Math.exp(-dt[i]*dt[i]/5);
   precDen+=ed[i];prec+=ed[i]*Math.exp(-ctx.ds[i]*ctx.ds[i]/5);
   if(edge(i,w,h)){borderN++;if(sm[i]>114)border++;}
   if(sm[i]>114){n++;const x=i%w,y=i/w;x0=min<i32>(x0,x);x1=max<i32>(x1,x);y0=min<i32>(y0,y);y1=max<i32>(y1,y);}
 }
 if(!n)return -100.;
 const recall=num/Math.max(den,1e-8),precision=prec/Math.max(precDen,1e-8),density=<f64>n/((x1-x0+1)*(y1-y0+1));
 return .67*recall+.33*precision-Math.max(0,density-.86)*1.2*(1-recall)-.12*border/max<i32>(1,borderN)-(<f64>n/sm.length<.007?.15:0.);
}
function normalize(mask:Uint8Array,w:i32,h:i32,margin:i32):Uint8Array{
 let x0=w,y0=h,x1=-1,y1=-1;
 for(let i=0;i<mask.length;i++)if(mask[i]>8){const x=i%w,y=i/w;x0=min<i32>(x0,x);x1=max<i32>(x1,x);y0=min<i32>(y0,y);y1=max<i32>(y1,y);}
 if(x1<0)return new Uint8Array(0);
 const cw=x1-x0+1,ch=y1-y0+1,cut=new Uint8Array(cw*ch);
 for(let y=0;y<ch;y++)for(let x=0;x<cw;x++)cut[y*cw+x]=mask[(y+y0)*w+x+x0];
 const k=Math.min(Math.round(OW*(1-margin/50.))/cw,Math.round(OH*(1-margin/50.))/ch);
 const nw=max<i32>(1,<i32>Math.round(cw*k)),nh=max<i32>(1,<i32>Math.round(ch*k)),dst=resample(cut,cw,ch,nw,nh,1),rgba=new Uint8Array(OW*OH*4);
 for(let i=0;i<OW*OH;i++){rgba[i*4]=255;rgba[i*4+1]=255;rgba[i*4+2]=255;}
 const dx=(OW-nw)/2,dy=(OH-nh)/2;
 for(let y=0;y<nh;y++)for(let x=0;x<nw;x++)rgba[((dy+y)*OW+dx+x)*4+3]=dst[y*nw+x];
 return rgba;
}
// Modes 0 Auto, 1 topology, 2 light, 3 dark, 4 silhouette. Auto diagnostics:
// 0 topology, 1 negatives, 2 foreground, 3 luminance_light, 4 luminance_dark, 5 chroma_light, 6 chroma_dark.
export function process(w:i32,h:i32,mode:i32,threshold:i32,margin:i32,invert:i32):i32{
 if(w<=0||h<=0||w>820||h>820||w*h*4!=input.length||mode<0||mode>4||threshold<0||threshold>100||margin<8||margin>24)return 0;
 const a=input;warningBits=0;regionCount=0;chosenScore=0;modeUsed=0;const al=alpha(a);let mask=al;
 if(mode>=2){
  if(mode==4)modeUsed=7;else{const gray=new Uint8Array(w*h);for(let i=0;i<gray.length;i++)gray[i]=byte(.299*a[i*4]+.587*a[i*4+1]+.114*a[i*4+2]);mask=contrast(gray,al,threshold/100.,mode==2);modeUsed=mode==2?3:4;}
 }else{
  const t=topology(a,w,h);warningBits=t.warning;regionCount=t.regions;mask=t.guarded;
  if(mode==0){
    const ctx=qualityCtx(a,w,h);let best=quality(mask,w,h,ctx)+.045;chosenScore=best;
    if(t.warning){const s=quality(t.negatives,w,h,ctx)+.015;if(s>best){best=s;modeUsed=1;mask=t.negatives;}}
    const bg=background(a,labs(a),w,h),support=al.slice();for(let i=0;i<support.length;i++)if(bg.removed[i])support[i]=0;
    if(bg.state!=2){const sc=quality(support,w,h,ctx)+(t.colors==1?.02:0);if(sc>best){mask=support;modeUsed=2;best=sc;}}
    const gray=new Uint8Array(w*h),chroma=new Uint8Array(w*h);
    for(let i=0;i<gray.length;i++){const r=<i32>a[i*4],g=<i32>a[i*4+1],b=<i32>a[i*4+2];gray[i]=byte(.299*r+.587*g+.114*b);chroma[i]=<u8>(max<i32>(r,max<i32>(g,b))-min<i32>(r,min<i32>(g,b)));}
    for(let channel=0;channel<2;channel++){
     const ar=channel==0?gray:chroma;let sum=0.,ss=0.,ct=0;
     for(let i=0;i<ar.length;i++)if(support[i]>127){sum+=ar[i];ss+=<f64>ar[i]*ar[i];ct++;}
     if(ct<10||Math.sqrt(Math.max(0,ss/ct-(sum/ct)*(sum/ct)))<.07*255)continue;
     const th=otsu(ar,support)/255.;if(th<.035||th>.965)continue;
     for(let l=0;l<2;l++){const m=contrast(ar,support,th,l==0),sc=quality(m,w,h,ctx);if(sc>best){best=sc;mask=m;modeUsed=3+channel*2+l;}}
    }chosenScore=best;
  }
 }
 if(invert){const mm=new Uint8Array(mask.length);for(let i=0;i<mm.length;i++)mm[i]=<u8>max<i32>(0,<i32>al[i]-mask[i]);mask=mm;}
 output=normalize(mask,w,h,margin);
 if(output.length==0)return 0;return 1;
}
