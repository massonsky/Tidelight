const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync('web/saver.js','utf8');
function setup(mobile=false) {
  const elements={},calls=[],window={},data=new Map();
  const byId=id=>elements[id]??={dispatchEvent(){},closest:()=>byId('row')};
  const sandbox={byId,window,Event:class {},wallpaperView:false,saverView:false,touchApp:mobile,
    setInterval(fn){sandbox.tick=fn;},sceneStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
    visualSettings:()=>({scene:7,overlay:3,paused:true}),coverPalette:{target:[1,0,0]},
    async invoke(cmd,config){calls.push([cmd,config]);return false;}};
  vm.runInNewContext(code,sandbox);
  return {byId,calls,window,data,sandbox};
}

test('desktop saver defaults off, ignores pause, supports preview and releases an unavailable idle monitor',async()=>{
  const {byId,calls,window,data,sandbox}=setup();
  await window.saverStartup;
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].minutes,0);
  assert.equal(calls[0][1].scene.paused,false);
  assert.equal(calls[0][1].scene.scene,7);
  assert.equal(calls[0][1].scene.hud,undefined);
  sandbox.tick();
  await byId('saver-preview').onclick();
  assert.equal(calls.length,2);
  assert.equal(calls[1][1].preview,true);
  const delay=byId('saver-delay');
  delay.value='5';
  delay.onchange();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(data.get('tidelight.saver.delay'),'5');
  window.saverUnavailable();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(data.get('tidelight.saver.delay'),'0');
});

test('Android opens system selection only on request, without starting capture',async()=>{
  const {byId,calls}=setup(true);
  assert.equal(calls.length,0);
  await byId('saver-preview').onclick();
  assert.deepEqual(calls.map(c=>c[0]),['wallpaper_scene','dream_settings']);
  assert.equal(calls[0][1].preview,false);
});

test('saver ignores initial cursor jitter and closes once on real input or focus loss',()=>{
  for(const type of ['keydown','wheel','pointerdown','blur','pointermove']){
    let time=0;
    const events={},calls=[];
    const window={addEventListener:(name,fn)=>events[name]=fn,__TAURI__:{core:{invoke:async cmd=>calls.push(cmd)}}};
    const fire=(type,x)=>events[type]({type,clientX:x,clientY:2,stopImmediatePropagation(){}});
    vm.runInNewContext(code,{saverView:true,wallpaperView:true,performance:{now:()=>time},window});
    fire('pointermove',10);
    time=500;
    fire('pointermove',11);
    assert.equal(calls.length,0);
    fire(type,30);
    fire('keydown',0);
    assert.deepEqual(calls,['saver_close']);
  }
});

test('Control Panel thumbnail reads only visual settings and starts no controllers or IPC',()=>{
  const events={},classes=[],reads=[],calls=[];
  const context={
    window:{__TAURI__:{window:{getCurrentWindow:()=>({label:'saver-preview'})},
      core:{invoke:name=>calls.push(name)}}},
    document:{body:{classList:{add:(...names)=>classes.push(...names)}},
      addEventListener:(type,action)=>events[type]=action},
    localStorage:{getItem:key=>{reads.push(key);return '4';}},
    location:{hash:''},resume:()=>calls.push('render')
  };
  vm.runInNewContext(fs.readFileSync('web/wallpaper.js','utf8')+'\n'+code,context);
  events.DOMContentLoaded();
  const read=key=>vm.runInNewContext('sceneStorage.getItem('+JSON.stringify(key)+')',context);
  assert.equal(read('tidelight.scene.v1'),'4');
  assert.equal(read('tidelight.overlay'),'4');
  assert.equal(read('tidelight.references.v1'),null);
  assert.equal(read('tidelight.saver.delay'),null);
  vm.runInNewContext("sceneStorage.setItem('mode','5')",context);
  assert.deepEqual(reads,['tidelight.scene.v1','tidelight.overlay']);
  assert.deepEqual(calls,['render']);
  assert.ok(classes.includes('saver-view'));
  assert.ok(classes.includes('wallpaper'));
  context.localStorage.getItem=()=>{throw Error('storage denied');};
  assert.equal(read('mode'),null);
});
