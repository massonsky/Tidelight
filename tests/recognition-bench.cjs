// Reproducible load probe. Input consists solely of synthetic spectrum
// readings, not audio. Timings depend on the host and are not CI thresholds.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const create=vm.runInNewContext(fs.readFileSync(require.resolve('../web/recognition.js'),'utf8')+
  '\n;createRecognition',{wallpaperView:true,atob,btoa});

let seed=12345;
function next(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed>>>24;
}
const references=Array.from({length:32},()=>Buffer.alloc(48000));
for(const ref of references) for(let i=0;i<ref.length;i++) ref[i]=next();
const payload=JSON.stringify(references.map((ref,i)=>({name:'Item '+i,packed:ref.toString('base64')})));
const start=performance.now(),r=create({getItem:()=>payload},()=>{});
r.enable(true);
const load=performance.now()-start;
const timings=[];
let hits=0;
for(let i=0;i<references.length;i++){
  const ref=references[i];
  r.reset();
  const offset=200*(10+83*i)+31*i%200;
  for(let ms=0;ms<=6700;ms+=33) {
    const t=Math.floor((offset+ms)/200);
    const bins=Array.from({length:32},(_,j)=>.12+.72*ref[t*16+(j>>1)]/255+(next()/255-.5)*.08);
    const before=performance.now();
    r.feed(bins,ms,i);
    const elapsed=performance.now()-before;
    if(ms>=6000&&ms%100<33) timings.push(elapsed);
  }
  if(r.found==='Item '+i) hits++;
}
r.reset();
for(let ms=0;ms<12000;ms+=33) {
  r.feed(Array.from({length:32},()=>next()/255),ms,32);
  assert.equal(r.found,'');
}
timings.sort((a,b)=>a-b);
const ms=n=>Number(n.toFixed(2));
console.log({hits,references:references.length,loadMs:ms(load),queries:timings.length,
  medianMs:ms(timings[Math.floor(timings.length/2)]),p95Ms:ms(timings[Math.floor(timings.length*.95)])});
assert.equal(hits,references.length);
