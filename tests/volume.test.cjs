const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function setup() {
  const elements={}, requests=[], timers=new Map();
  const byId=id=>elements[id]??={
    dataset:{},setAttribute(){},
    addEventListener(type,fn){this[type]=fn;}
  };
  const api=vm.runInNewContext(fs.readFileSync(require.resolve('../web/volume.js'),'utf8')+
    '\nappVolume',{
      byId,window:byId('window'),paintRange(){},announce(){},
      setTimeout(fn){timers.set(fn,fn);return fn;},
      clearTimeout(fn){timers.delete(fn);},
      invoke(name,args){return new Promise(resolve=>requests.push({name,args,resolve}));}
    });
  const wheel=deltaY=>elements.titlebar.wheel({deltaY,preventDefault(){}});
  const tick=()=>{for(const fn of timers.values()){timers.delete(fn);fn();}};
  return {api,requests,elements,wheel,tick};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('tray wheel takes the player from 40 to 100 and never redirects the gesture to the mixer',async()=>{
  const {api,requests,tick}=setup();
  const window={};
  let time=0;
  vm.runInNewContext(fs.readFileSync(require.resolve('../web/tray-player.js'),'utf8'),{
    window,appVolume:api,wallpaperView:false,queueMicrotask,
    performance:{now:()=>time},trayAudio:{player:()=>({title:'Song',art:''})},
    invoke:async()=>{}
  });
  const source={pid:321,generation:'134053510123456789'};
  api.bind(source,null);
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  for(let i=0;i<48;i++) {
    time+=5;
    window.trayPlayerAction('wheel','30');
  }
  tick();
  assert.equal(requests.length,2);
  assert.equal(requests[1].args.backend,'player');
  assert.equal(requests[1].args.level,100);
  assert.equal(requests[1].args.generation,source.generation);
  requests[1].resolve({level:100,muted:false,backend:'player'});
  await settle();
  api.bind(source,null);
  requests[2].resolve({level:100,muted:false,backend:'mixer'});
  await settle();
  time+=60;
  window.trayPlayerAction('wheel','-120');
  tick();
  assert.equal(requests.length,3);
  time+=300;
  window.trayPlayerAction('wheel','-120');
  tick();
  assert.equal(requests[3].args.backend,'mixer');
  assert.equal(requests[3].args.level,95);
});

test('wheel and mute coalesce, retaining the level without touching the master',async()=>{
  const {api,requests,wheel,tick,elements}=setup();
  api.bind({pid:123,id:'a'},null);
  requests[0].resolve({level:94,muted:false});
  await settle();
  wheel(-100);
  wheel(-100);
  elements['app-mute'].onclick();
  tick();
  assert.equal(requests.length,2);
  assert.equal(requests[1].name,'app_volume');
  assert.equal(requests[1].args.pid,123);
  assert.equal(requests[1].args.level,100);
  assert.equal(requests[1].args.muted,true);
  api.bind(null,null);
  requests[1].resolve({level:100,muted:true});
  await settle();
  wheel(100);
  tick();
  assert.equal(requests.length,2);
  assert.ok(elements['app-volume'].disabled);
});
test('switching apps discards queued writes and stale read replies',async()=>{
  const {api,requests,wheel,tick,elements}=setup();
  api.bind({pid:1},null);
  requests[0].resolve({level:20,muted:false});
  await settle();
  wheel(100);
  api.bind({pid:2},null);
  api.bind({pid:3},null);
  tick();
  assert.equal(requests.length,3);
  requests[2].resolve({level:80,muted:false});
  requests[1].resolve({level:10,muted:true});
  await settle();
  assert.equal(elements['volume-value'].textContent,'80%');
});
test('missing audio stream offers a source picker and recovers on the next scan',async()=>{
  const {api,requests,elements}=setup();
  const src={pid:10};
  api.bind(src,null);
  requests[0].resolve(Promise.reject('Нет активного аудиопотока'));
  await settle();
  assert.ok(elements['app-volume'].hidden);
  assert.equal(elements['volume-help'].hidden,false);
  assert.match(elements['volume-help'].textContent,/Выбрать источник/);
  api.bind(src,null);
  requests[1].resolve({level:50,muted:false});
  await settle();
  assert.ok(elements['volume-help'].hidden);
  assert.equal(elements['app-volume'].hidden,false);
});

test('tray volume only changes the bound app, including when muted',async()=>{
  const {api,requests,tick}=setup();
  api.step(-5);
  tick();
  assert.equal(requests.length,0);
  api.bind({pid:321,id:'player'},null);
  requests[0].resolve({level:3,muted:true});
  await settle();
  api.step(-5);
  tick();
  assert.equal(requests[1].args.pid,321);
  assert.equal(requests[1].args.level,0);
  assert.equal(requests[1].args.muted,false);
});

test('a player at 40% can be raised to its own maximum',async()=>{
  const {api,requests,elements,tick}=setup();
  api.bind({pid:13},{title:'Example'});
  assert.equal(requests[0].args.title,'Example');
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  const input=elements['app-volume'];
  assert.equal(input.value,40);
  assert.match(input.title,/плеера/);
  input.onpointerdown();
  input.valueAsNumber=100;
  input.oninput();
  tick();
  assert.equal(requests[1].args.backend,'player');
  assert.equal(requests[1].args.level,100);
});

test('an in-flight scan cannot switch a mixer drag to the player',async()=>{
  const {api,requests,elements,tick}=setup();
  api.bind({pid:13},null);
  requests[0].resolve({level:100,muted:false,backend:'mixer'});
  await settle();
  const input=elements['app-volume'];
  assert.match(input.title,/Микшер Windows/);
  api.bind({pid:13},null);
  input.onpointerdown();
  requests[1].resolve({level:40,muted:false,backend:'player'});
  await settle();
  input.valueAsNumber=90;
  input.oninput();
  tick();
  assert.equal(requests[2].args.backend,'mixer');
});

test('failed player write invalidates popup drag before mixer recovery',async()=>{
  const {api,requests,tick}=setup();
  const source={pid:18};
  api.bind(source,null);
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  const key=api.revision;
  api.step(5);
  tick();
  requests[1].resolve(Promise.reject('Регулятор плеера недоступен'));
  await settle();
  assert.notEqual(api.revision,key);
  api.bind(source,null);
  assert.equal(requests[2].args.level,undefined);
  requests[2].resolve({level:100,muted:false,backend:'mixer'});
  await settle();
  assert.equal(api.status.backend,'mixer');
});

test('a failed player readback cancels the rest of a queued drag and mute',async()=>{
  const {api,requests,elements,tick}=setup();
  api.bind({pid:18},null);
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  api.step(10);
  tick();
  api.step(10);
  elements['app-mute'].onclick();
  requests[1].resolve(Promise.reject('Регулятор плеера недоступен'));
  await settle();
  tick();
  assert.equal(api.status,null);
  assert.equal(requests.length,2);
});

test('replacing a session with an identical caption discards pending volume writes',async()=>{
  const {api,requests,tick}=setup();
  const source={pid:13};
  const track={id:'app',title:'One',transportKey:'first'};
  api.bind(source,track);
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  api.step(10);
  api.bind(source,{...track,transportKey:'second'});
  tick();
  assert.equal(requests.length,2);
  assert.equal(requests[1].args.level,undefined);
  assert.equal(api.status,null);
});

test('Windows preserves the full process creation time and invalidates writes after PID reuse',async()=>{
  const {api,requests,tick}=setup();
  const source={pid:13,id:'electron',generation:'134053510123456789'};
  api.bind(source,null);
  assert.equal(requests[0].args.generation,source.generation);
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  api.step(1);
  tick();
  assert.equal(requests[1].args.generation,source.generation);
  assert.equal(requests[1].args.level,41);
  api.step(1);
  const next={...source,generation:'134053510123456790'};
  api.bind(next,null);
  requests[1].resolve({level:41,muted:false,backend:'player'});
  await settle();
  tick();
  assert.equal(api.status,null);
  assert.equal(requests.length,3);
  assert.equal(requests[2].args.generation,next.generation);
  assert.equal(requests[2].args.level,undefined);
});

test('inertial scrolling cannot carry a player adjustment into the mixer',async()=>{
  const {api,requests,elements,tick}=setup();
  const source={pid:43};
  const scroll=(timeStamp,deltaY)=>elements.titlebar.wheel({timeStamp,deltaY,preventDefault(){}});
  api.bind(source,null);
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  scroll(10,19);
  api.bind(source,null);
  requests[1].resolve({level:100,muted:false,backend:'mixer'});
  await settle();
  scroll(50,1);
  scroll(120,100);
  tick();
  assert.equal(requests.length,2);
  scroll(500,1);
  tick();
  assert.equal(requests.length,2);
  scroll(520,19);
  tick();
  assert.equal(requests[2].args.level,99);
  assert.equal(requests[2].args.backend,'mixer');
});

test('a failed drag can recover its display without writing to a new backend',async()=>{
  const {api,requests,elements,tick}=setup();
  const source={pid:7}, slider=elements['app-volume'];
  api.bind(source,null);
  requests[0].resolve({level:40,muted:false,backend:'player'});
  await settle();
  slider.onpointerdown();
  slider.valueAsNumber=50;
  slider.oninput();
  tick();
  requests[1].resolve(Promise.reject('unavailable'));
  await settle();
  api.bind(source,null);
  requests[2].resolve({level:85,muted:false,backend:'mixer'});
  await settle();
  slider.valueAsNumber=55;
  slider.oninput();
  tick();
  assert.equal(requests.length,3);
  assert.equal(slider.value,85);
  slider.blur=()=>{};
  elements.window.pointerup();
  slider.valueAsNumber=60;
  slider.oninput();
  tick();
  assert.equal(requests[3].args.level,60);
});

test('Windows keeps the independent mixer level visible while adjusting player volume',async()=>{
  const {api,elements,requests,tick}=setup();
  const source={pid:17};
  api.bind(source,null);
  requests[0].resolve({level:40,muted:false,backend:'player',mixerMin:25,mixerMax:25});
  await settle();
  const value=elements['volume-value'];
  assert.equal(value.dataset.source,'Плеер');
  assert.equal(value.dataset.detail,'Микшер 25%');
  assert.match(elements['app-volume'].title,/Микшер 25%/);
  api.step(60);
  tick();
  assert.equal(value.textContent,'100%');
  assert.equal(value.dataset.detail,'Микшер 25%');
  assert.equal(requests[1].args.backend,'player');
  assert.equal(requests[1].args.mixerMax,undefined);
  requests[1].resolve({level:100,muted:false,backend:'player',mixerMin:25,mixerMax:80});
  await settle();
  assert.equal(value.dataset.detail,'Микшер 25–80%');
  api.bind(source,null);
  requests[2].resolve({level:80,muted:false,backend:'mixer',mixerMin:80,mixerMax:80});
  await settle();
  assert.equal(value.dataset.source,'Микшер');
  assert.equal(value.dataset.detail,'');
  api.bind(null,null);
  assert.equal(value.dataset.source,'');
  assert.equal(value.dataset.detail,'');
});

test('mute press cannot follow a different player, control or external mute change',async()=>{
  const {api,elements,requests,tick}=setup();
  const bind=async(pid,backend,muted)=>{
    api.bind({pid},null);
    requests.at(-1).resolve({backend,level:50,muted});
    await settle();
  };
  await bind(1,'player',false);
  const button=elements['app-mute'];
  button.onpointerdown();
  await bind(2,'player',false);
  button.onclick();
  tick();
  assert.equal(requests.length,2);
  button.onkeydown({key:' '});
  await bind(2,'mixer',false);
  button.onclick();
  tick();
  assert.equal(requests.length,3);
  button.onpointerdown();
  await bind(2,'mixer',true);
  button.onclick();
  tick();
  assert.equal(requests.length,4);
  button.onpointerdown();
  button.onclick();
  tick();
  assert.equal(requests[4].args.muted,false);
  assert.equal(requests[4].args.backend,'mixer');
});
