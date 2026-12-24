// Input from video::recordings::match_recordings. Keep the last three orders
// out of the library even though it contains the same spoken words.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const create=vm.runInNewContext(fs.readFileSync(require.resolve('../web/recognition.js'),'utf8')+
  '\n;createRecognition',{wallpaperView:true,atob,btoa});
const inputs=JSON.parse(fs.readFileSync(0,'utf8'));
assert.equal(inputs.length,6);
let data='[]';
const store={getItem:()=>data,setItem:(_,value)=>data=value};
const library=create(store,()=>{});
library.enable(true);
for(const {reference} of inputs.slice(0,3)) assert.equal(library.importTrack(reference),true);
const live=create(store,()=>{});
live.enable(true);
function check(id,name,meters,phase,period,stall=false) {
  live.reset();
  const labels=new Set();
  // Match the 33 ms timer in light.js as well as regular 20, 30 and 60 Hz.
  // Vary the phase within a fingerprint bin and jitter the timer by 3 ms.
  for(let tick=0; ;tick++) {
    const now=tick*period+(phase?3*Math.sin(tick):0);
    // Simulate a WebView busy long enough to miss two 100 ms boundaries.
    if(stall&&now>=2850&&now<3040) continue;
    const i=phase+Math.floor(now*60/1000+1e-8);
    if(i>=meters.length) break;
    live.feed(meters[i],now,id);
    if(live.found) labels.add(live.found);
  }
  assert.deepEqual([...labels],id<3?[name]:[],JSON.stringify({id,phase,period,stall}));
}
let cases=0;
for(const [id,{reference,probes}] of inputs.entries()) {
  assert.equal(probes.length,6);
  for(const meters of probes) {
    for(const period of [1000/60,1000/30,50,33]) {
      for(let phase=0;phase<12;phase++) {
        check(id,reference.name,meters,phase,period);
        check(id,reference.name,meters,phase,period,true);
        cases+=2;
      }
    }
  }
}
console.log('Verified',cases,'recognition cases across six speech sequences');
