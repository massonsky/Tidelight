const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

function setup(status=async()=>({active:false,starting:false})) {
  const calls=[],nodes=new Map();
  const byId=id=>{
    if(!nodes.has(id)) nodes.set(id,{
      classList:{add(){},remove(){}},setAttribute(k,v){this[k]=v;},style:{}
    });
    return nodes.get(id);
  };
  const env={
    window:{tidelightAndroid:true},document:{body:byId('body'),addEventListener(name,fn){env[name]=fn;}},wallpaperView:false,
    setInterval(fn){env.tick=fn;},paused:false,
    invoke:async(name,args)=>{
      if(name==='capture_status') return status();
      calls.push([name,args.source]);
    },
    captureEpoch:0,rhythm:{receive(){}},selected:'',levels:Array(7).fill(0),captureError:'',updateWave(){},revealHud(){},announce(){},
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
      querySelector:selector=>createNode(id+selector),after(){},replaceChildren(...options){this.options=options;},dispatchEvent(){},
      removeAttribute(k){delete this[k];},getAttribute(k){return this[k];},
      get valueAsNumber(){return Number(this.value);},
      firstElementChild:{},lastElementChild:{},dataset:node.dataset||{}
    });
  };
  Object.assign(env,{
    Option:function(label,value){this.label=label;this.value=value;},
    Event:function(type){this.type=type;},
    byId:createNode,island:el('titlebar'),motion:{matches:true},togglePanel(){},
    paintRange(){},appVolume:{active:false},sceneStorage:{getItem:()=>null},
    scenes:{cycle:{reset(){}},cover(src){env.vinylArt=src;}},
    coverActive:()=>true,coverPalette:{load:src=>colors.push(src)},
    setInterval(fn){env.poll=fn;},
    invoke:async(name,args)=>{
      calls.push([name,args]);
      if(name==='media_sessions') return structuredClone(response);
    }
  });
  env.window.addEventListener=env.document.addEventListener=()=>{};
  env.now=0;
  env.performance={now:()=>env.now};
  env.setTimeout=(fn,delay)=>env.timer={fn,delay};
  env.clearTimeout=id=>{if(id===env.timer) env.timer=null;};
  const light=fs.readFileSync(require.resolve('../web/light.js'),'utf8');
  env.flow=Array(7).fill(0);
  env.paused=false;
  env.pending=false;
  env.equalizer.bins=new Float32Array(32);
  vm.runInContext(light.slice(light.indexOf('let trackReset='),light.indexOf('if(invoke) {',light.indexOf('async function pollSpectrum'))),env);
  for(const name of ['sessions','lrc','track-memory','now-playing']) {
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
  assert.equal(env.vinylArt,track.art);
  await update({access:true,track:{...track,art:null}});
  assert.equal(calls.at(-1)[1].knownArt,'image-1');
  assert.equal(colors.at(-1),track.art);
  assert.equal(env.vinylArt,track.art);
  await update({access:true,track:{...track,art:null,artId:'',title:'New'}});
  assert.equal(colors.at(-1),'');
  assert.equal(env.vinylArt,'');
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
test('Android lists players, pins a session and sends heart only when supported',async()=>{
  const {el,calls,track,update}=await mediaSetup();
  const players=[track,{...track,id:'other',title:'Second'}];
  await update({access:true,track,players});
  assert.equal(el('player-row').hidden,false);
  const picker=el('session-picker');
  assert.equal(picker.options.length,3);
  assert.ok(el('favorite-track').hidden);
  picker.value='other';
  picker.onchange();
  await settle();
  assert.equal(calls.at(-1)[1].preferred,'other');
  await update({access:true,players,track:{...players[1],controls:{favorite:true},favorite:false}});
  assert.equal(el('favorite-track').hidden,false);
  await el('favorite-track').onclick();
  const cmd=calls.find(([name])=>name==='media_control');
  assert.equal(cmd[1].action,'favorite');
  assert.equal(cmd[1].id,'other');
});


test('Android reattaches to a running service and notices revocation while paused without waking FFT',async()=>{
  let active=true,reads=0;
  const {env,calls}=setup(async()=>{reads++;return {active,starting:false};});
  await settle();
  assert.equal(env.selected,'system');
  env.paused=true;
  env.panel.open=false;
  env.document.hidden=true;
  active=false;
  env.tick();
  await settle();
  assert.equal(reads,1);
  env.document.hidden=false;
  env.tick();
  await settle();
  assert.equal(env.selected,'');
  assert.equal(env.message.textContent,'Захват остановлен');
  assert.deepEqual(calls,[]);
});

test('Android ignores late startup state after user changes capture and keeps stop available on failure',async()=>{
  let finish;
  const {env}=setup(()=>new Promise(resolve=>{finish=resolve;}));
  await env.system.onclick();
  finish({active:false,starting:false});
  await settle();
  assert.equal(env.selected,'system');
  env.invoke=async()=>{throw new Error('stop failed');};
  await env.ambient.onclick();
  assert.equal(env.selected,'system');
  assert.equal(env.ambient.disabled,false);
  assert.match(env.message.textContent,/stop failed/);
});

test('Android waits for pending native start after recreation and checks again on resume',async()=>{
  let state={active:false,starting:true};
  const {env,calls}=setup(async()=>state);
  await settle();
  assert.equal(env.selected,'');
  state={active:true,starting:false};
  env.tick();
  await settle();
  assert.equal(env.selected,'system');
  state={active:false,starting:false};
  await env.visibilitychange();
  assert.equal(env.selected,'');
  assert.deepEqual(calls,[]);
});

test('the timeline advances between media polls, preserves a held seek and stops at pause',async()=>{
  const {el,env,calls,track,update}=await mediaSetup();
  const playing={...track,position:30.8,positionAgeMs:200,rate:1.5};
  await update({access:true,track:playing});
  const count=calls.length;
  const scrub=el('scrub');
  assert.equal(scrub.value,'31');
  assert.equal(el('position').textContent,'00:31');
  assert.equal(env.timer.delay,600);
  env.now=600;
  env.timer.fn();
  assert.equal(el('position').textContent,'00:32');
  assert.equal(scrub.value,'32');
  scrub.onpointerdown();
  scrub.value='89';
  env.now=1300;
  env.timer.fn();
  assert.equal(el('position').textContent,'00:33');
  assert.equal(scrub.value,'89');
  scrub.onpointercancel();
  assert.equal(scrub.value,'33');
  assert.equal(calls.length,count);
  await update({access:true,track:{...playing,playing:false,position:12.99}});
  assert.equal(scrub.value,'12');
  assert.equal(el('position').textContent,'00:12');
  assert.equal(env.timer,null);
  await update({access:true,track:{...playing,position:179.9}});
  assert.equal(scrub.value,'180');
  assert.equal(env.timer,null);
  await update({access:true,track:playing});
  env.now=5000;
  env.timer.fn();
  assert.equal(scrub.value,'35');
  assert.equal(env.timer,null);
});

test('track changes fence stale spectrum replies and overlapping resets, late artwork and album do not restart',async()=>{
  const {env,track,update}=await mediaSetup();
  const native=env.invoke,resets=[],spectra=[],received=[];
  let restarts=0;
  env.cinema={restart(){restarts++;}};
  env.rhythm.receive=value=>received.push(value);
  env.panel.open=false;
  env.selected='system';
  env.invoke=(name,args)=>{
    if(name==='spectrum') return new Promise(resolve=>spectra.push(resolve));
    if(name==='reset_analysis') return new Promise(resolve=>resets.push(resolve));
    return native(name,args);
  };
  const frame=section=>[Array(7).fill(.5),'',Array(32).fill(.6),[120,0,1,1,0,0,0,section]];
  const old=env.pollSpectrum();
  await update({access:true,track:{...track,album:'Album',artId:'image-2'}});
  assert.equal(restarts,0);
  await update({access:true,track:{...track,title:'Second'}});
  spectra[0](frame(5));
  await old;
  await update({access:true,track:{...track,title:'Third'}});
  assert.equal(restarts,2);
  resets[0]();
  await settle();
  await env.pollSpectrum();
  assert.equal(spectra.length,1);
  assert.deepEqual(received,[null,null]);
  resets[1]();
  await settle();
  const current=env.pollSpectrum();
  spectra[1](frame(1));
  await current;
  assert.equal(received.at(-1)[7],1);
});

test('Android media ID change restarts Cinema once even with the same title and artist',async()=>{
  const {env,track,update,calls}=await mediaSetup();
  const keys=[];
  env.window.lyricOverlay={sync:(_,received,key)=>keys.push(key)};
  let restarts=0;
  env.cinema={restart(){restarts++;}};
  const show=patch=>update({access:true,track:{...track,...patch}});
  await show({recordingId:'local-1'});
  await show({transportKey:'late-tags',album:'Tagged',position:145});
  await show({recordingId:'local-1',position:0,playing:false});
  await show({recordingId:'local-2',transportKey:'new-recording'});
  await show({recordingId:'local-2',transportKey:'new-recording',artId:'late'});
  assert.equal(restarts,1);
  assert.equal(calls.filter(([name])=>name==='reset_analysis').length,1);
  assert.deepEqual(keys,['1','1','1','2','2']);
});

test('tag updates keep the same island notification, automation key and phrase clock',async()=>{
  const {env,track,update}=await mediaSetup();
  let resets=0;
  const notices=[],keys=[];
  env.scenes.cycle.reset=()=>{resets++;};
  env.window.islandUI={track:(_,key)=>notices.push(key),art(){}};
  env.cinemaUI={track:(_,extra,key)=>keys.push(key)};
  const send=patch=>update({access:true,track:{...track,...patch}});
  await send({album:'New album',transportKey:'more tags',recordingId:'one'});
  await send({artId:'cover',transportKey:'art',recordingId:'one'});
  assert.equal(resets,0);
  assert.deepEqual(notices,[]);
  assert.equal(new Set(keys).size,1);
  await send({recordingId:'two',transportKey:'next'});
  assert.equal(resets,1);
  assert.deepEqual(notices,[keys.at(-1)]);
  assert.notEqual(keys[0],keys.at(-1));
});

test('island drops a held press and seek after a player switch even with the same media key',async()=>{
  const {el,calls,track,update}=await mediaSetup();
  const next=el('next-track'),scrub=el('scrub');
  next.onpointerdown();
  scrub.onpointerdown();
  await update({access:true,track:{...track,id:'new-player'}});
  await next.onclick();
  scrub.onchange();
  assert.equal(calls.some(([name])=>name==='media_control'),false);
  scrub.onpointercancel();
  next.onpointerdown();
  await next.onclick();
  const commands=calls.filter(([name])=>name==='media_control');
  assert.equal(commands.length,1);
  assert.equal(commands[0][1].id,'new-player');
});

test('island keyboard activation never reverses a play or favorite toggle changed during the press',async()=>{
  const {el,calls,track,update}=await mediaSetup();
  const song={...track,controls:{...track.controls,play:true,favorite:true},favorite:false};
  await update({access:true,track:song});
  const play=el('play-track'),favorite=el('favorite-track');
  play.onkeydown({key:' '});
  favorite.onpointerdown();
  await update({access:true,track:{...song,playing:false,favorite:true}});
  await play.onclick();
  await favorite.onclick();
  assert.equal(calls.some(([name])=>name==='media_control'),false);
  play.onpointerdown();
  await play.onclick();
  assert.equal(calls.find(([name])=>name==='media_control')[1].action,'play');
});
