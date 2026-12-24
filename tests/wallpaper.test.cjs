const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../web/wallpaper.js'),'utf8')+'\n'+fs.readFileSync(require.resolve('../web/studio-model.js'),'utf8')+'\n'+fs.readFileSync(require.resolve('../web/wall-layout.js'),'utf8');

async function setup(fail=false,login=false) {
  const calls=[], events={}, button={
    dataset:{}, setAttribute(k,v){this[k]=v;}, click(){return this.onclick();}
  };
  const on=(name,fn)=>events[name]=fn;
  const context={
    setupStartup(restore){if(login) return restore();},
    restoreAudioSource(){calls.push('audio');},
    togglePause(){context.paused=!context.paused;},
    lens:{options:{clarity:70}},desktopAction(){},desktopState:()=>({}),
    location:{hash:''},localStorage:{setItem(){},getItem:()=>login?'1':null},
    window:{addEventListener:on},document:{addEventListener:on},
    scenes:{cycle:{choice:3}},byId:()=>button,mode:2,hue:0,tuning:{},paused:false,equalizer:{style:3},
    appearance:{current:{}},effects:{options:{}},coverPalette:{target:[]},
    settings:{},panel:{},fullscreen:false,closePalette(){},hideHelp(){},
    setInterval:fn=>events.update=fn,announce:msg=>calls.push(msg),
    appWindow:{minimize:()=>calls.push('minimize')},
    async invoke(name,args){
      if(name==='wallpaper_active') return false;
      calls.push([name,args.scene]);
      if(fail) throw 'unavailable';
    }
  };
  vm.runInNewContext(source,context);
  await events.DOMContentLoaded();
  return {calls,events,button,context};
}

test('wallpaper minimizes only after activation, syncs changes and restores',async()=>{
  const {calls,events,button,context}=await setup();
  await button.click();
  assert.equal(calls[0][0],'wallpaper_mode');
  assert.equal(calls[0][1].overlay,3);
  assert.equal(calls[1],'minimize');
  assert.equal(button['aria-pressed'],'true');
  await events.update();
  assert.equal(calls.length,2);
  context.hue=80;
  await events.update();
  assert.equal(calls[2][0],'wallpaper_update');
  assert.equal(calls[2][1].hue,80);
  await button.click();
  assert.deepEqual(calls[3],['wallpaper_mode',null]);
  assert.equal(button['aria-pressed'],'false');
  context.hue=120;
  await events.update();
  assert.equal(calls.length,5);
});

test('unsupported desktop keeps the controller visible and allows retry',async()=>{
  const {calls,button,events,context}=await setup(true);
  context.settings.open=true;
  events.keydown({code:'KeyB'});
  assert.equal(calls.length,0);
  await button.click();
  assert.equal(calls[1],'unavailable');
  assert.equal(button.disabled,false);
  assert.equal(button['aria-pressed'],'false');
});

test('desktop islands use controller actions and respect unavailable controls',()=>{
  const calls=[];
  const input={oninput(){calls.push(this.value);},onchange(){calls.push('seek');}};
  const controls={scrub:input,'play-track':{click:()=>calls.push('play')},quit:{click:()=>calls.push('quit')}};
  const dispatch=vm.runInNewContext(fs.readFileSync(require.resolve('../web/desktop.js'),'utf8')+
    '\ndesktopAction',{byId:id=>controls[id],trayAudio:{revision:1},appVolume:{revision:2},modes:['ocean','beat'],chooseMode:i=>calls.push(i)});
  dispatch('play-track::1-2');
  dispatch('color:1');
  dispatch('scrub:42:1-2');
  input.disabled=true;
  dispatch('scrub:15:1-2');
  dispatch('color:30');
  dispatch('quit');
  assert.deepEqual(calls,['play',1,42,'seek']);
});

test('login restores audio, glass and pause without showing or minimizing a window',async()=>{
  const {calls,button}=await setup(false,true);
  assert.equal(calls.length,2);
  assert.equal(calls[0],'audio');
  assert.equal(calls[1][0],'wallpaper_mode');
  assert.equal(calls[1][1].glass.clarity,70);
  assert.equal(calls[1][1].paused,true);
  assert.equal(button['aria-pressed'],'true');
});

test('switching wallpaper from the tray keeps a hidden window hidden',async()=>{
  const {calls,button,context}=await setup();
  context.document.hidden=true;
  await button.click();
  await button.click();
  assert.equal(calls[0][0],'wallpaper_mode');
  assert.deepEqual(calls[1],['wallpaper_mode',null]);
  assert.ok(!calls.includes('minimize'));
});

test('Android saves only visual settings, and only a tap requests system preview',async()=>{
  const calls=[],events={};
  const button={setAttribute(){},removeAttribute(){}};
  const ctx={
    window:{tidelightAndroid:true},document:{addEventListener:(k,fn)=>events[k]=fn},
    localStorage:{},location:{hash:''},desktopAction(){},
    scenes:{cycle:{choice:3}},byId:()=>button,mode:6,hue:0,tuning:{speed:1},paused:false,equalizer:{style:4},
    appearance:{current:{ink:'sync'}},effects:{options:{enabled:true}},lens:{options:{}},
    coverPalette:{target:['private']},closePalette(){},hideHelp(){},
    setInterval:fn=>events.tick=fn,
    invoke:async(name,args)=>calls.push({name,...args})
  };
  vm.runInNewContext(source,ctx);
  await events.DOMContentLoaded();
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,'wallpaper_scene');
  assert.equal(calls[0].preview,false);
  assert.deepEqual(Object.keys(calls[0].scene).sort(),
    ['appearance','effects','glass','hue','mode','overlay','paused','routes','scene','tuning']);
  events.tick();
  assert.equal(calls.length,1);
  ctx.hue=.35;
  await button.onclick();
  assert.equal(calls.at(-1).scene.hue,.35);
  assert.equal(calls.at(-1).preview,true);
  ctx.paused=true;
  ctx.document.hidden=true;
  events.visibilitychange();
  assert.equal(calls.at(-1).scene.paused,true);
  assert.equal(calls.at(-1).preview,false);
});

function rendererFixture(native,hidden=false) {
  const events={},requests=[],timers=new Map(),renders=[],covers=[];
  const clock={now:0};
  const window=native?{__TAURI__:{
    window:{getCurrentWindow:()=>({label:'wallpaper-1'})},
    core:{invoke:name=>new Promise(resolve=>{
      assert.equal(name,'wallpaper_frame');
      requests.push(resolve);
    })}
  }}:{};
  const context={
    window,location:{hash:'#wallpaper'},document:{hidden,body:{classList:{add(){}}},
      addEventListener:(name,cb)=>events[name]=cb},
    performance:{now:()=>clock.now},desktopControls:()=>()=>{},
    setTimeout(fn,delay){timers.set(fn,delay);return fn;},
    clearTimeout(fn){timers.delete(fn);},
    XMLHttpRequest:class {
      open(method,path){assert.match(path,/^state\.json/);}
      send(){requests.push(response=>{this.response=response;this.onload();this.onloadend();});}
    },
    rhythm:{receive(){}},levels:Array(7).fill(0),equalizer:{style:0,bins:new Float32Array(32)},
    scenes:{cycle:{choice:0},cover(src){covers.push(src);}},mode:0,hue:0,tuning:{},paused:false,
    appearance:{apply(){}},effects:{apply(){}},lens:{apply(){}},coverPalette:{transitionTo(){}},
    motion:{matches:false},render(){renders.push(context.hue);},resume(){}
  };
  vm.runInNewContext(source,context);
  events.DOMContentLoaded();
  return {
    renders,requests,timers,window,covers,clock,
    hide(value){context.document.hidden=value;events.visibilitychange();},
    advance(delay) {
      assert.equal(timers.size,1);
      const [[fn,ms]]=timers;
      assert.equal(ms,delay);
      clock.now+=delay;
      timers.delete(fn);
      fn();
    },
    async deliver(hue,power={},paused=true) {
      assert.equal(requests.length,1);
      requests.shift()({scene:{mode:1,hue,overlay:0,paused,hud:{art:hue}},levels:Array(7).fill(0),bins:[],power});
      await new Promise(resolve=>setImmediate(resolve));
    }
  };
}
for(const native of [true,false]) {
  test((native?'Native':'Plasma')+' keeps one timer across repeated sleep, unlock and battery changes',async()=>{
    const r=rendererFixture(native);
    for(let n=0;n<100;n++) {
      r.clock.now+=11;
      await r.deliver(n,{battery:true},false);
      r.advance(55);
      r.clock.now+=7;
      await r.deliver(n,{covered:true},false);
      r.advance(143);
      await r.deliver(n,{locked:true},false);
      r.advance(450);
      await r.deliver(n,{},false);
      r.advance(33);
      r.hide(true);
      r.clock.now+=60000;
      await r.deliver(-1,{},false);
      assert.equal(r.timers.size,0);
      r.hide(false);
      assert.equal(r.requests.length,1);
    }
    await r.deliver(100,{},false);
    assert.equal(r.timers.size,1);
    assert.deepEqual(r.renders,Array.from({length:101},(_,i)=>i));
  });
  test((native?'Native':'Plasma')+' wallpaper stops polling while hidden and rejects stale replies',async()=>{
    const r=rendererFixture(native,true);
    assert.equal(r.requests.length,0);
    assert.equal(r.timers.size,0);
    r.hide(false);
    await r.deliver(1);
    assert.deepEqual(r.renders,[1]);
    r.advance(120);
    r.hide(true);
    r.hide(false);
    await r.deliver(2);
    assert.deepEqual(r.renders,[1]);
    await r.deliver(1);
    assert.deepEqual(r.renders,[1,1]);
    r.hide(true);
    assert.equal(r.timers.size,0);
    r.hide(false);
    await r.deliver(3,{},false);
    r.advance(33);
    r.hide(true);
    await r.deliver(4);
    assert.equal(r.timers.size,0);
    assert.deepEqual(r.renders,[1,1,3]);
  });
}
test('lock defers a paused scene edit until unlock and restores one still frame',async()=>{
  const r=rendererFixture(true);
  await r.deliver(1,{locked:true});
  r.advance(450);
  await r.deliver(2,{locked:true});
  assert.deepEqual(r.renders,[]);
  assert.deepEqual(r.covers,[]);
  r.advance(450);
  await r.deliver(2,{locked:false});
  assert.deepEqual(r.covers,[2]);
  r.advance(120);
  await r.deliver(2);
  assert.deepEqual(r.renders,[2]);
});
test('Plasma fullscreen release restores a paused frame without a scene change',async()=>{
  const r=rendererFixture(false);
  r.window.wallpaperHost({index:0},true,true);
  await r.deliver(4);
  assert.deepEqual(r.renders,[]);
  r.window.wallpaperHost({index:0},false,false);
  r.advance(450);
  await r.deliver(4);
  assert.deepEqual(r.renders,[4]);
});

test('Android wallpaper accepts live levels and palette without storage or desktop IPC',()=>{
  const events={},covers=[],window={};
  const context={
    window,location:{hash:'#android-wallpaper'},document:{
      body:{classList:{add(){}}},addEventListener:(k,fn)=>events[k]=fn},
    rhythm:{receive(data){events.features=data;}},levels:Array(7).fill(0),equalizer:{style:0,bins:new Float32Array(32),
      set(index){this.style=index;}},
    scenes:{cycle:{choice:0},cover(src){events.src=src;},set(id){this.cycle.choice=id;}},mode:0,hue:0,tuning:{},paused:false,appearance:{apply(){}},effects:{apply(){}},
    lens:{apply(){}},coverPalette:{load:src=>covers.push(src)},
    coverActive:()=>context.mode===6,render(){events.drawn=context.hue;},resume(){events.running=!window.wallpaperSuspended;}
  };
  vm.runInNewContext(source,context);
  events.DOMContentLoaded();
  const frame=Array.from({length:39},(_,i)=>i/64);
  window.wallpaperAudio(frame);
  window.wallpaperSettings({mode:6,scene:10,overlay:8,hue:.5,tuning:{pulse:2},paused:false});
  assert.equal(context.scenes.cycle.choice,10);
  assert.equal(context.equalizer.style,8);
  assert.equal(context.tuning.pulse,2);
  assert.deepEqual(context.levels,frame.slice(0,7));
  assert.deepEqual([...context.equalizer.bins],frame.slice(7));
  const features=[120,.5,1,.7,.1,.3,.4,2];
  window.wallpaperAudio([...frame,...features]);
  assert.deepEqual(events.features,features);
  assert.deepEqual([...context.equalizer.bins],frame.slice(7));
  window.wallpaperCover('art');
  assert.equal(events.src,'art');
  window.wallpaperSettings({mode:2,overlay:4,paused:false});
  window.wallpaperCover('late');
  assert.deepEqual(covers,['art','']);
  window.wallpaperAudio(null);
  assert.equal(events.features,null);
  assert.ok(context.levels.every(v=>v===0));
  assert.ok(context.equalizer.bins.every(v=>v===0));
  window.wallpaperVisible(false);
  assert.equal(events.running,false);
  window.wallpaperSettings({mode:2,overlay:4,hue:.8,paused:true});
  assert.notEqual(events.drawn,.8);
  window.wallpaperVisible(true);
  assert.equal(events.running,true);
  assert.equal(events.drawn,.8);
});

test('stopping wallpaper cancels a pending layout refresh before it can publish',async()=>{
  const {calls,events,button,context}=await setup();
  await button.click();
  let release;
  context.window.wallControls={poll:()=>new Promise(resolve=>release=resolve),desktop:()=>({})};
  const update=events.update();
  await button.click();
  release();
  await update;
  assert.ok(!calls.some(row=>row[0]==='wallpaper_update'));
  assert.equal(button['aria-pressed'],'false');
});

test('failed layout update backs off and republishes the current scene',async()=>{
  const {events,button,context}=await setup();
  await button.click();
  let now=1000;
  context.Date={now:()=>now};
  const updates=[];
  context.invoke=async(name,args)=>{
    assert.equal(name,'wallpaper_update');
    updates.push(args.scene.hue);
    if(updates.length===1) throw Error('screen unavailable');
  };
  context.hue=1;
  await events.update();
  context.hue=2;
  now=3500;
  await events.update();
  assert.deepEqual(updates,[1]);
  now=4200;
  await events.update();
  await events.update();
  assert.deepEqual(updates,[1,2]);
});

test('native wallpaper keeps the original volume target across a source change',()=>{
  const calls=[],nodes={},listeners={};
  const byId=id=>nodes[id]??={
    dataset:{},classList:{toggle(){}},setAttribute(){},
    style:{},firstElementChild:{},lastElementChild:{},matches(){return false;},querySelector:byId
  };
  const window={
    __TAURI__:{core:{invoke:(name,args)=>calls.push(args.action)}},
    addEventListener(name,fn){const prior=listeners[name];listeners[name]=e=>{prior?.(e);fn(e);};}
  };
  const context={window,byId,paintRange(){},setInterval(){},setTimeout:fn=>fn(),mode:0,modes:[['One','#fff']],
    paused:false,palette:{children:[]},island:{addEventListener(name,fn){const prior=listeners[name];listeners[name]=e=>{prior?.(e);fn(e);};}},
    updateWave(){}};
  const render=vm.runInNewContext(fs.readFileSync(require.resolve('../web/desktop.js'),'utf8')+
    '\ndesktopControls()',context);
  const snapshot={fields:Array.from({length:13},()=>[false,false,40,100,''])};
  render({...snapshot,key:'1-1'});
  const slider=byId('app-volume');
  slider.onpointerdown();
  render({...snapshot,key:'2-2'});
  slider.value=85;
  slider.oninput();
  listeners.pointerup();
  listeners.wheel({deltaY:-1});
  byId('app-mute').onclick();
  assert.deepEqual(calls,['app-volume:85:1-1','wheel:-100:2-2','app-mute::2-2']);
});

test('Android preserves the final cinematic settings on hide while a save or preview is pending',async()=>{
  const calls=[],events={},button={setAttribute(){},removeAttribute(){}};
  const ctx={
    window:{tidelightAndroid:true},document:{addEventListener:(k,fn)=>events[k]=fn},
    localStorage:{},location:{hash:''},desktopAction(){},byId:()=>button,
    scenes:{cycle:{choice:3}},mode:6,hue:0,tuning:{speed:1},paused:false,equalizer:{style:4},
    cinema:{enabled:false},appearance:{current:{}},effects:{options:{}},lens:{options:{}},
    closePalette(){},setInterval:fn=>events.tick=fn,
    invoke:(name,args)=>new Promise(resolve=>calls.push({name,...args,resolve}))
  };
  vm.runInNewContext(source,ctx);
  await events.DOMContentLoaded();
  ctx.tuning.speed=2;
  events.tick();
  const preview=button.onclick();
  ctx.cinema.enabled=true;
  ctx.tuning.speed=3;
  ctx.document.hidden=true;
  events.visibilitychange();
  assert.equal(calls.length,1);
  assert.equal(calls[0].scene.tuning.speed,1);
  calls[0].resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,2);
  assert.equal(calls[1].scene.cinematic,true);
  assert.equal(calls[1].scene.tuning.speed,3);
  assert.equal(calls[1].preview,true);
  ctx.paused=true;
  events.visibilitychange();
  calls[1].resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,3);
  assert.equal(calls[2].scene.paused,true);
  assert.equal(calls[2].preview,false);
  calls[2].resolve();
  await preview;
  assert.equal(button.disabled,false);
  ctx.document.hidden=false;
  events.tick();
  assert.equal(calls.length,3);
});
