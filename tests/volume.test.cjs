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
