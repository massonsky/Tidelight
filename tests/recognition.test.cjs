const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const create=vm.runInNewContext(fs.readFileSync(require.resolve('../web/recognition.js'),'utf8')+
  '\n;createRecognition',{wallpaperView:true,atob,btoa});
function storage(){
  let data='[]';
  return {getItem:()=>data,setItem:(k,v)=>data=v};
}
// These fixtures are arrays of normalized UI meter readings, without PCM.
function meters(i) {
  return Array.from({length:32},(_,j)=>.2+.6*((i*137+j*11+i*j*7)%101)/100);
}
function clip(r,n,source=1,fn=meters) {
  for(let i=0;i<=n*5;i++) r.feed(fn(Math.floor(i/5)),i*40,source);
}
test('opt-in local reference recognizes an offset excerpt after a gain change and expires',()=>{
  const store=storage(),r=create(store,()=>{});
  r.learn('Example');clip(r,60);
  assert.equal(store.getItem(),'[]');
  r.enable(true);r.learn('Example');clip(r,60);
  assert.equal(JSON.parse(store.getItem())[0].data.length,960);
  const next=create(store,()=>{});
  next.enable(true);
  clip(next,30,2,i=>meters(i+16).map(v=>v-.15));
  assert.equal(next.found,'Example');
  for(let i=151;i<340;i++) next.feed(Array(32).fill(0),i*40,2);
  assert.equal(next.found,'');
  next.clear();
  assert.equal(store.getItem(),'[]');
});
test('silence, isolated transients and interrupted capture cannot create references',()=>{
  const store=storage(),r=create(store,()=>{});
  r.enable(true);
  for(const n of [-1,12]){
    r.learn('Quiet');clip(r,60,1,i=>Array(32).fill(i===n?1:0));
  }
  r.learn('Change');clip(r,20);r.feed(meters(0),4040,2);
  assert.equal(r.learning,false);
  r.learn('Gap');clip(r,20);r.feed(meters(0),5000,1);
  assert.equal(r.learning,false);
  assert.equal(store.getItem(),'[]');
});
test('equally strong competing labels are rejected and failed writes leave no phantom reference',()=>{
  const store=storage(),r=create(store,()=>{});
  r.enable(true);
  for(const name of ['A','B']) {r.learn(name);clip(r,60);}
  clip(r,30);
  assert.equal(r.found,'');
  const failed=create({setItem(){throw Error('quota');}},()=>{});
  failed.enable(true);failed.learn('X');clip(failed,60);clip(failed,30);
  assert.equal(failed.found,'');
});

function bank(seed=1) {
  // Independent, deterministic vectors, with no waveform or audio output.
  return i=>{
    let s=Math.imul(i+1,0x9e3779b1)^seed;
    return Array.from({length:32},()=>{
      s^=s<<13;s^=s>>>17;s^=s<<5;
      return .15+.65*(s>>>0)/4294967296;
    });
  };
}
function packed(frames,reading) {
  const bytes=Buffer.alloc(frames*16);
  for(let i=0;i<frames;i++) {
    const row=reading(i);
    for(let j=0;j<16;j++) bytes[i*16+j]=Math.round(127.5*(row[2*j]+row[2*j+1]));
  }
  return bytes.toString('base64');
}
test('long live references persist with legacy clips and recognize late passages after restart',()=>{
  const store=storage(),r=create(store,()=>{});
  r.enable(true);
  r.learn('Legacy');clip(r,60);
  const track=bank(421);
  r.learn('Long',true);clip(r,1300,1,track);
  assert.equal(r.long,true);
  assert.ok(r.finish());
  const [legacy,full]=JSON.parse(store.getItem());
  assert.equal(legacy.data.length,960);
  assert.equal(full.packed,packed(1300,track));
  for(const [start,label,source] of [[680,'Long',track],[1270,'Long',track],[0,'Legacy',meters]]) {
    const next=create(store,()=>{});
    next.enable(true);
    clip(next,30,1,i=>source(i+start).map(v=>v*.85+.02));
    assert.equal(next.found,label);
  }
});
test('imported fingerprints survive corrupt neighbors and quota failure preserves existing matches',()=>{
  const store=storage(),track=bank(30);
  store.setItem('',JSON.stringify([{name:'bad',packed:'!'}, {name:'zero',packed:'AA=='}]));
  const r=create(store,()=>{});
  r.enable(true);
  assert.ok(r.importTrack({name:'File',packed:packed(600,track)}));
  assert.equal(JSON.parse(store.getItem()).length,1);
  store.setItem=()=>{throw Error('quota');};
  assert.equal(r.importTrack({name:'Duplicate',packed:packed(600,track)}),false);
  clip(r,30,1,i=>track(i+520));
  assert.equal(r.found,'File');
});
test('long capture stops at ten minutes, too short or silent input cannot overwrite the library',()=>{
  const store=storage(),r=create(store,()=>{});
  r.enable(true);
  r.learn('Maximum',true);clip(r,3000,1,bank(44));
  assert.equal(r.learning,false);
  r.learn('Brief',true);clip(r,20);r.finish();
  r.importTrack({name:'Silent',packed:Buffer.alloc(960).toString('base64')});
  r.importTrack({name:'Invalid',packed:Buffer.alloc(48016).toString('base64')});
  assert.deepEqual(JSON.parse(store.getItem()).map(x=>x.name),['Maximum']);
});

test('odd offsets, half-bin starts and quantization noise match despite 31 other titles',()=>{
  const track=bank(421),store=storage();
  const entries=Array.from({length:32},(_,i)=>({name:'Track '+i,
    packed:packed(300,bank(i===31?421:(i+2)*67459))}));
  store.setItem('',JSON.stringify(entries));
  const r=create(store,()=>{});
  r.enable(true);
  for(let ms=0;ms<=6100;ms+=20) {
    const frame=track(151+Math.floor((ms+100)/200));
    r.feed(frame.map((v,i)=>v*.7+.01*(i%3)),ms,2);
  }
  assert.equal(r.found,'Track 31');
  assert.equal(r.entries()[31].seconds,60);
  assert.equal(r.remove(31),true);
  assert.equal(r.remove(-1),false);
  assert.equal(r.found,'');
  clip(r,30,2,i=>track(151+i));
  assert.equal(r.found,'');
  assert.equal(JSON.parse(store.getItem()).length,31);
});

function ui(touchApp) {
  const elements={}, map=new Map(),calls=[];
  const byId=id=>elements[id]??={value:'',dataset:{},dispatchEvent(){},
    replaceChildren(first){this.value=first.value;}};
  const context={atob,btoa,wallpaperView:false,touchApp,byId,selected:'system',captureError:'',
    Event:class {},Option:class {constructor(label,value){this.value=value;}},
    document:{addEventListener(){},dispatchEvent(){}},setTimeout(){},clearTimeout(){},
    sceneStorage:{getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value)},
    invoke:async cmd=>{calls.push(cmd);return {name:'From file',packed:packed(100,bank(42))};}};
  vm.runInNewContext(fs.readFileSync('web/recognition.js','utf8'),context);
  const enable=byId('recognize');
  enable.checked=true;
  enable.onchange();
  return {context,byId,map,calls};
}
test('desktop picker stores just the name and fingerprint and individual removal updates the menu',async()=>{
  const {byId,map,calls}=ui(false);
  const picker=byId('reference-import');
  assert.equal(picker.hidden,false);
  await Promise.all([picker.onclick(),picker.onclick()]);
  assert.deepEqual(calls,['reference_import']);
  const library=()=>JSON.parse(map.get('tidelight.references.v1'));
  assert.deepEqual(library(),[{name:'From file',packed:packed(100,bank(42))}]);
  assert.equal(byId('reference-library').hidden,false);
  byId('reference-remove').onclick();
  assert.deepEqual(library(),[]);
  assert.equal(byId('reference-library').hidden,true);
});
test('Android uses the existing capture and commits the previous title when the song changes',()=>{
  const {context,byId,map,calls}=ui(true);
  assert.ok(byId('reference-import').hidden);
  const r=context.recognition;
  r.session({artist:'Artist',title:'One'});
  byId('reference-long').onclick();
  assert.equal(byId('reference-long').disabled,true);
  clip(r,75,1,bank(40));
  assert.equal(byId('reference-long').disabled,false);
  r.session({artist:'Artist',title:'Two'});
  const entries=JSON.parse(map.get('tidelight.references.v1'));
  assert.equal(entries[0].name,'Artist — One');
  assert.deepEqual(calls,[]);
});

test('uneven polling splits one reading across both fingerprint windows by duration',()=>{
  const store=storage(),r=create(store,()=>{});
  r.enable(true);
  r.learn('Timed');
  r.feed(Array(32).fill(0),0,1);
  r.feed(Array(32).fill(1),150,1);
  r.feed(Array(32).fill(0),260,1);
  for(let i=2;i<=60;i++) r.feed(meters(i),i*200,1);
  const {data}=JSON.parse(store.getItem())[0];
  assert.deepEqual(data.slice(0,16),Array(16).fill(64)); // 50 ms of 200
  assert.deepEqual(data.slice(16,32),Array(16).fill(77)); // 60 ms of 200
});

test('short polling stalls preserve reference timing and both query phases',()=>{
  const store=storage(),r=create(store,()=>{});
  r.enable(true);
  r.learn('Timed');
  r.feed(meters(0),0,1);
  r.feed(meters(1),150,1);
  r.feed(meters(2),500,1); // 350 ms spanning two learning boundaries
  assert.ok(r.learning);
  for(let t=600;t<=12000;t+=40) r.feed(meters(Math.floor(t/200)),t,1);
  const {data}=JSON.parse(store.getItem())[0];
  for(let i=0;i<3;i++) {
    const weights=[[150,50,0],[0,200,0],[0,100,100]][i];
    const expected=Array.from({length:16},(_,j)=>Math.round(weights.reduce(
      (v,w,k)=>v+w*127.5*(meters(k)[2*j]+meters(k)[2*j+1]),0)/200));
    assert.deepEqual(data.slice(i*16,i*16+16),expected);
  }
  for(let t=0;t<=6000;t+=40) {
    if(t>1960&&t<2120) continue;
    r.feed(meters(5+Math.floor(t/200)),t,2);
  }
  assert.equal(r.found,'Timed');
  r.feed(meters(35),6351,2);
  assert.equal(r.found,'');
});

test('sparse polling cannot match on missing data and a healthy stream recovers',()=>{
  const r=create(storage(),()=>{});
  r.enable(true);
  r.learn('Example');
  clip(r,60);
  for(let t=0;t<=6000;t+=200) r.feed(meters(t/200),t,2);
  assert.equal(r.found,'');
  for(let t=6040;t<=12000;t+=40) r.feed(meters(Math.floor(t/200)),t,2);
  assert.equal(r.found,'Example');
  for(const invalid of [NaN,Infinity,-1]) {
    r.learn('Broken');
    r.feed(meters(0),0,1);
    r.feed(meters(1),invalid,1);
    assert.equal(r.learning,false);
  }
  assert.equal(r.entries().length,1);
});
