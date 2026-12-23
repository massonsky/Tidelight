const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

function setup() {
  const calls=[],nodes=new Map();
  const byId=id=>{
    if(!nodes.has(id)) nodes.set(id,{
      classList:{add(){},remove(){}},setAttribute(k,v){this[k]=v;},style:{}
    });
    return nodes.get(id);
  };
  const env={
    window:{tidelightAndroid:true},document:{body:byId('body')},wallpaperView:false,
    invoke:async(name,args)=>{calls.push([name,args.source]);},
    selected:'',levels:Array(7).fill(0),captureError:'',updateWave(){},revealHud(){},announce(){},
    byId,ambient:byId('ambient'),system:byId('system'),message:byId('message'),
    panel:{open:true},bars:[],equalizer:{clear(){}}
  };
  vm.createContext(env);
  for(const script of ['android','tray','tray-player']) {
    vm.runInContext(fs.readFileSync(require.resolve('../web/'+script+'.js'),'utf8'),env);
  }
  env.setupAndroidAudio();
  return {env,calls};
}

test('Android starts silent without tray or audio capture and stops explicitly',async()=>{
  const {env,calls}=setup();
  assert.deepEqual(calls,[]);
  await env.system.onclick();
  assert.equal(env.selected,'system');
  await env.system.onclick();
  await env.ambient.onclick();
  assert.equal(env.selected,'');
  assert.deepEqual(calls,[['select_source','system'],['select_source','']]);
});

test('Android handles permission denial, retries, and a revoked projection',async()=>{
  const {env}=setup();
  let reject;
  env.invoke=()=>new Promise((_,fail)=>{reject=fail;});
  const pending=env.system.onclick();
  assert.equal(env.system.disabled,true);
  reject('Отказ');
  await pending;
  assert.equal(env.selected,'');
  assert.equal(env.message.textContent,'Отказ');
  assert.equal(env.system.disabled,false);
  env.invoke=async()=>{};
  await env.system.onclick();
  env.levels.fill(1);
  env.androidCaptureStopped('Остановлено');
  assert.equal(env.selected,'');
  assert.equal(env.ambient['aria-pressed'],'true');
  assert.ok(env.levels.every(v=>v===0));
});

const settle=()=>new Promise(resolve=>setImmediate(resolve));

async function mediaSetup(){
  const {env,calls}=setup();
  const el=env.byId;
  const art='data:image/jpeg;base64,QUJD';
  const track={id:'player',transportKey:'a',title:'First',artist:'One',player:'Music',
    playing:true,duration:180,position:30,artId:'image-1',art,
    controls:{pause:true,previous:false,next:true,seek:true}};
  let response={access:true,track};
  const colors=[];
  const createNode=id=>{
    const node=el(id);
    return Object.assign(node,{
      querySelector:selector=>createNode(id+selector),after(){},replaceChildren(){},
      removeAttribute(k){delete this[k];},getAttribute(k){return this[k];},
      get valueAsNumber(){return Number(this.value);},
      firstElementChild:{},lastElementChild:{},dataset:node.dataset||{}
    });
  };
  Object.assign(env,{
    byId:createNode,island:el('titlebar'),motion:{matches:true},togglePanel(){},
    paintRange(){},appVolume:{active:false},sceneStorage:{getItem:()=>null},
    coverActive:()=>true,coverPalette:{load:src=>colors.push(src)},
    setInterval(fn){env.poll=fn;},
    invoke:async(name,args)=>{
      calls.push([name,args]);
      if(name==='media_sessions') return structuredClone(response);
    }
  });
  env.window.addEventListener=env.document.addEventListener=()=>{};
  for(const name of ['sessions','now-playing']) {
    vm.runInContext(fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8'),env);
  }
  await settle();
  return {el,calls,colors,env,track,async update(next) {
    response=next;
    await vm.runInContext('refresh()',env);
  }};
}

test('Android shares the cover with both views and the palette, including cache hits and session loss',async()=>{
  const {el,calls,colors,env,track,update}=await mediaSetup();
  assert.equal(el('song').textContent,'First');
  assert.equal(el('coverimg').src,track.art);
  assert.equal(el('track-chipimg').src,track.art);
  assert.equal(el('titlebar').hidden,false);
  assert.equal(colors.at(-1),track.art);
  await update({access:true,track:{...track,art:null}});
  assert.equal(calls.at(-1)[1].knownArt,'image-1');
  assert.equal(colors.at(-1),track.art);
  await update({access:true,track:{...track,art:null,artId:'',title:'New'}});
  assert.equal(colors.at(-1),'');
  assert.equal(el('coverimg').hidden,true);
  await update({access:false});
  assert.equal(el('titlebar').hidden,true);
  assert.equal(el('media-access').hidden,false);
  const count=calls.length;
  env.poll();
  assert.equal(calls.length,count);
  await el('media-access').onclick();
  assert.equal(calls.at(-1)[0],'media_access');
  assert.ok(!calls.some(([name])=>name==='select_source'));
});

test('Android sends only supported transport commands and drops a stale seek',async()=>{
  const {el,calls,track,update}=await mediaSetup();
  const commands=()=>calls.filter(([name])=>name==='media_control').map(([,args])=>args);
  assert.equal(el('previous-track').disabled,true);
  await el('previous-track').onclick();
  await el('play-track').onclick();
  await settle();
  await el('next-track').onclick();
  await settle();
  assert.deepEqual(commands().map(x=>x.action),['pause','next']);
  const scrub=el('scrub');
  scrub.onpointerdown();
  await update({access:true,track:{...track,transportKey:'b',title:'Second',playing:false,
    controls:{play:true,seek:true}}});
  scrub.onchange();
  assert.equal(commands().length,2);
  scrub.onpointercancel();
  await el('play-track').onclick();
  await settle();
  scrub.valueAsNumber=72;
  scrub.onchange();
  assert.deepEqual(commands().slice(2).map(x=>[x.action,x.key,x.position]),[['play','b',null],['seek','b',72]]);
});
