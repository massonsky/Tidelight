const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../web/wallpaper.js'),'utf8');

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
    byId:()=>button,mode:2,hue:0,tuning:{},paused:false,equalizer:{style:3},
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
    '\ndesktopAction',{byId:id=>controls[id],modes:['ocean','beat'],chooseMode:i=>calls.push(i)});
  dispatch('play-track');
  dispatch('color:1');
  dispatch('scrub:42');
  input.disabled=true;
  dispatch('scrub:15');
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
    byId:()=>button,mode:6,hue:0,tuning:{speed:1},paused:false,equalizer:{style:4},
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
    ['appearance','effects','glass','hue','mode','overlay','paused','tuning']);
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

test('Android wallpaper accepts live levels and palette without storage or desktop IPC',()=>{
  const events={},covers=[],window={};
  const context={
    window,location:{hash:'#android-wallpaper'},document:{
      body:{classList:{add(){}}},addEventListener:(k,fn)=>events[k]=fn},
    levels:Array(7).fill(0),equalizer:{style:0,bins:new Float32Array(32),
      set(index){this.style=index;}},
    mode:0,hue:0,tuning:{},paused:false,appearance:{apply(){}},effects:{apply(){}},
    lens:{apply(){}},coverPalette:{load:src=>covers.push(src)},
    coverActive:()=>context.mode===6,render(){},resume(){events.running=!window.wallpaperSuspended;}
  };
  vm.runInNewContext(source,context);
  events.DOMContentLoaded();
  const frame=Array.from({length:39},(_,i)=>i/64);
  window.wallpaperAudio(frame);
  window.wallpaperSettings({mode:6,overlay:8,hue:.5,tuning:{pulse:2},paused:false});
  assert.equal(context.equalizer.style,8);
  assert.equal(context.tuning.pulse,2);
  assert.deepEqual(context.levels,frame.slice(0,7));
  assert.deepEqual([...context.equalizer.bins],frame.slice(7));
  window.wallpaperCover('art');
  window.wallpaperSettings({mode:2,overlay:4,paused:false});
  window.wallpaperCover('late');
  assert.deepEqual(covers,['art','']);
  window.wallpaperAudio(null);
  assert.ok(context.levels.every(v=>v===0));
  assert.ok(context.equalizer.bins.every(v=>v===0));
  window.wallpaperVisible(false);
  assert.equal(events.running,false);
  window.wallpaperVisible(true);
  assert.equal(events.running,true);
});
