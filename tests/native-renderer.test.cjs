const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync('web/native-renderer.js','utf8');
const budget=mobile=>vm.runInNewContext(code+'\ncreateNativeBudget('+mobile+')',{wallpaperView:true});
test('native quality backs off after a slow window and recovers only after three fast windows',()=>{
  const b=budget(false);
  const width=()=>b.size(1920,1080,false)[0];
  assert.equal(width(),576);
  for(let i=0;i<20;i++) b.sample(40);
  assert.equal(width(),448);
  for(let i=0;i<59;i++) b.sample(8);
  assert.equal(width(),448);
  b.sample(8);
  assert.equal(width(),576);
  assert.equal(b.size(1920,1080,true)[0],448);
  assert.deepEqual([...budget(true).size(1080,1920,false)],[288,512]);
  assert.deepEqual([...b.size(0,0,false)],[1,1]);
});

function renderer(cache={}){
  const elements={},frames=[],calls=[],data=new Map(),timers=new Map();
  let count=0,painted=0,fail=false;
  const element=()=>({style:{},options:[{}],dispatchEvent(){},remove(){this.isConnected=false;},
    getContext:type=>type==='webgl'?{getParameter:()=> 'Test adapter'}:{putImageData(){painted++;}}});
  const byId=id=>elements[id]??=element();
  const ctx={
    window:{},document:{createElement:element,body:{append(el){el.isConnected=true;}}},
    byId,wallpaperView:false,touchApp:false,Event:class {},ImageData:class {},btoa,
    sceneStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
    setTimeout(fn){timers.set(++count,fn);return count;},clearTimeout(id){timers.delete(id);},
    performance:{now:()=>10},paused:false,innerWidth:80,innerHeight:30,
    motion:{matches:false},sceneNames:['Дым'],scenes:{cycle:{choice:0,mix:[0,0,1,0]}},
    coverPalette:{rgb:new Float32Array(9)},colorState:()=>[2,.5],colorTime:4,
    rhythm:{uniforms:()=>[1,2,3,4]},modulation:{factor:(_,v)=>v},tuning:{pulse:1},
    equalizer:{paint(){}},lens:{paint(){}},
    render(){return ctx.window.nativeRenderer.frame(5,[0,1,2,3,4,5,6]);},
    async invoke(name,args) {
      calls.push(name);
      if(name==='renderer_start') {
        if(fail) throw Error('no device');
        return {api:'Vulkan',name:'test',device:'CPU',...cache};
      }
      if(name==='renderer_frame') return new Promise(resolve=>frames.push({args,resolve}));
    }
  };
  vm.runInNewContext(code,ctx);
  const choose=value=>{byId('render-api').value=value;return byId('render-api').onchange();};
  return {ctx,choose,calls,data,byId,frames,timers,painted:()=>painted,fail(){fail=true;}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('native packets use the Rust uniform layout and reuse the cover until it changes',async()=>{
  const r=renderer();
  const image=new Uint8Array(256*256*4);
  r.ctx.scenes.texture=()=>image;
  r.ctx.scenes.cycle.mix=[10,10,1,0];
  await r.choose('native');
  const {uniforms,cover}=r.frames[0].args;
  assert.equal(uniforms.length,40);
  assert.deepEqual([...uniforms.slice(0,8)],[80,30,5,0,2,.5,4,1]);
  assert.deepEqual([...uniforms.slice(8,20)],[0,1,2,3,1,2,3,4,4,5,6,0]);
  assert.deepEqual([...uniforms.slice(24,28)],[10,10,1,0]);
  assert.equal(Buffer.from(cover,'base64').length,image.length);
  for(let i=0;i<10;i++) r.ctx.render();
  assert.equal(r.frames.length,1);
  r.frames[0].resolve(new ArrayBuffer(80*30*4));
  await flush();
  assert.equal(r.painted(),1);
  assert.equal(r.data.get('tidelight.backend.v1'),'native');
  r.ctx.render();
  assert.equal(r.frames[1].args.cover,null);
  await r.choose('web');
  r.frames[1].resolve(new ArrayBuffer(80*30*4));
  await flush();
  assert.equal(r.painted(),1);
  assert.equal(r.timers.size,0);
  assert.equal(r.byId('smoke-scene').hidden,false);
});
test('unavailable GPU, timeout and malformed native response restore the previous renderer',async()=>{
  for(const reason of ['startup','timeout','short']){
    const r=renderer();
    if(reason==='startup') r.fail();
    await r.choose('native');
    if(reason==='timeout') [...r.timers.values()][0]();
    if(reason==='short') r.frames[0].resolve(new ArrayBuffer(24));
    await flush();
    assert.equal(r.ctx.render(),false);
    assert.equal(r.byId('render-api').disabled,false);
    assert.equal(r.byId('render-api').value,'web');
    assert.ok(r.byId('render-error').textContent);
    assert.equal(r.calls.at(-1),'renderer_stop');
  }
});

test('Studio opts into wgpu and returns to the built-in scene without restarting the device',async()=>{
  const r=renderer();
  const invoke=r.ctx.invoke;
  const bodies=[];
  r.ctx.invoke=async(name,args)=>{
    if(name!=='renderer_shader') return invoke(name,args);
    bodies.push(args.body);
    if(args.body==='invalid') throw Error('compiler message');
  };
  const api=r.ctx.window.nativeRenderer;
  await api.shader('return tint;');
  assert.equal(r.byId('render-api').value,'native');
  await assert.rejects(api.shader('invalid'),/compiler message/);
  assert.equal(r.byId('render-api').disabled,false);
  await api.shader(null);
  assert.deepEqual(bodies,['return tint;','invalid',null]);
  assert.equal(r.calls.filter(s=>s==='renderer_start').length,1);
});

test('Studio drafts are local, never run on load, and editor keys stay in the editor',async()=>{
  const elements={},saved=new Map(),bodies=[];
  const byId=id=>elements[id]??={value:'',focus(){},setRangeText(s){this.value=s;},click(){this.onclick();}};
  const sandbox={wallpaperView:false,byId,window:{nativeRenderer:{async shader(body){
    bodies.push(body);
    if(body==='bad') throw Error('invalid expression');
  }}},sceneStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}};
  const source=fs.readFileSync('web/shader-studio.js','utf8');
  vm.runInNewContext(source,sandbox);
  assert.equal(bodies.length,0);
  const body=byId('shader-body');
  body.value='return tint;';
  body.oninput();
  let blocked=false;
  body.onkeydown({key:'m',stopPropagation(){blocked=true;}});
  assert.ok(blocked);
  await byId('shader-apply').onclick();
  assert.equal(byId('shader-off').disabled,false);
  body.value='bad';
  await byId('shader-apply').onclick();
  assert.match(byId('shader-status').textContent,/invalid expression/);
  assert.equal(byId('shader-off').disabled,false);
  await byId('shader-off').onclick();
  assert.deepEqual(bodies,['return tint;','bad',null]);
  assert.equal(saved.get('tidelight.shader.draft.v1'),'return tint;');
});

test('native diagnostics distinguish device reuse, cache load, save and memory-only adapters',async()=>{
  for (const [pipelineCache,cached,label] of [
    ['Loaded',false,'кэш загружен'],['Saved',false,'кэш сохранён'],
    ['Memory',false,'кэш в памяти'],['Loaded',true,'повторное использование']
  ]) {
    const r=renderer({pipelineCache,cached});
    await r.choose('native');
    assert.equal(r.byId('render-device').textContent,'Vulkan · test · CPU · '+label);
    await r.choose('web');
    assert.ok(!r.byId('render-device').textContent.includes(label));
  }
});

test('Studio releases the editor after a stalled device start and ignores its late response',async()=>{
  const r=renderer();
  const original=r.ctx.invoke;
  let reply;
  r.ctx.invoke=(name,args)=>name==='renderer_start'
    ? new Promise(resolve=>{reply=resolve;}) : original(name,args);
  const pending=r.ctx.window.nativeRenderer.shader('return tint;');
  const rejected=assert.rejects(pending,/Истекло время запуска/);
  [...r.timers.values()][0]();
  await rejected;
  assert.equal(r.byId('render-api').disabled,false);
  assert.equal(r.byId('render-api').value,'web');
  assert.equal(r.timers.size,0);
  r.ctx.invoke=original;
  await r.choose('native');
  reply({api:'late'});
  await flush();
  assert.match(r.byId('render-device').textContent,/Vulkan/);
  assert.equal(r.frames.length,1);
});

test('a stalled compiler falls back, keeps the draft and cannot replace the recovered renderer',async()=>{
  const r=renderer();
  const original=r.ctx.invoke;
  let reply;
  r.ctx.invoke=(name,args)=>name==='renderer_shader'
    ? new Promise(resolve=>{reply=resolve;}) : original(name,args);
  await r.choose('native');
  r.frames[0].resolve(new ArrayBuffer(80*30*4));
  await flush();
  const editor=r.byId('shader-body');
  vm.runInNewContext(fs.readFileSync('web/shader-studio.js','utf8'),r.ctx);
  editor.value='return tint;';
  editor.oninput();
  const pending=r.byId('shader-apply').onclick();
  assert.equal(editor.disabled,true);
  assert.equal(r.timers.size,1);
  [...r.timers.values()][0]();
  await pending;
  assert.equal(editor.disabled,false);
  assert.equal(r.byId('shader-off').disabled,true);
  assert.equal(r.byId('shader-status').textContent,'Истекло время компиляции шейдера');
  assert.equal(r.data.get('tidelight.shader.draft.v1'),editor.value);
  assert.equal(r.data.get('tidelight.backend.v1'),'web');
  assert.equal(r.ctx.render(),false);
  r.ctx.invoke=original;
  await r.choose('native');
  reply(true);
  await flush();
  assert.equal(r.byId('render-api').value,'native');
  assert.equal(r.byId('shader-off').disabled,true);
  await r.byId('shader-apply').onclick();
  assert.equal(r.byId('shader-off').disabled,false);
});

test('frame timeout also settles concurrent compilation and clears both deadlines',async()=>{
  const r=renderer();
  await r.choose('native');
  const original=r.ctx.invoke;
  r.ctx.invoke=(name,args)=>name==='renderer_shader'?new Promise(()=>{}):original(name,args);
  const pending=r.ctx.window.nativeRenderer.shader('return tint;');
  assert.equal(r.timers.size,2);
  const rejected=assert.rejects(pending,/Нет ответа/);
  [...r.timers.values()][0]();
  await rejected;
  assert.equal(r.timers.size,0);
  assert.equal(r.calls.filter(name=>name==='renderer_stop').length,1);
  r.frames[0].resolve(new ArrayBuffer(80*30*4));
  await flush();
  assert.equal(r.painted(),0);
});

test('native diagnostics separate the host, IPC and WebView costs only while visible',async()=>{
  const r=renderer();
  let now=10;
  r.ctx.performance.now=()=>now;
  r.ctx.lens.paint=()=>{now+=3;};
  r.byId('render-options').open=r.byId('settings').open=true;
  await r.choose('native');
  const length=80*30*4;
  const buffer=new ArrayBuffer(length+12);
  const footer=new DataView(buffer,length);
  footer.setUint32(0,0x544c4631);
  footer.setUint32(4,1000,true);
  footer.setUint32(8,5000,true);
  for(let i=0;i<=50;i++){
    if(i) r.ctx.render();
    assert.equal(r.frames[i].args.profile,true);
    now+=9;
    r.frames[i].resolve(buffer);
    await flush();
    now+=8;
  }
  const stats=r.byId('render-stats').textContent;
  assert.match(stats,/50 FPS · 12.0 мс · Подготовка 1.0 мс · wgpu и чтение 5.0 мс · IPC ≈ 3.0 мс · Слои 3.0 мс · RGBA 0.5 МиБ/);
  r.byId('settings').open=false;
  r.ctx.render();
  assert.equal(r.frames.at(-1).args.profile,false);
  r.frames.at(-1).resolve(new ArrayBuffer(length));
  await flush();
  assert.equal(r.painted(),52);
});

test('native byte views preserve offsets and reject partial or unknown timing trailers',()=>{
  const unpack=vm.runInNewContext(code+'\nunpackNativeFrame',{wallpaperView:true});
  const data=new Uint8Array(64).subarray(17,33);
  data.set([1,2,3,255,84,76,70,49,232,3,0,0,208,7,0,0]);
  const frame=unpack(data,1,1,true);
  assert.equal(frame.pixels.buffer,data.buffer);
  assert.deepEqual([...frame.pixels],[1,2,3,255]);
  assert.equal(frame.prepare,1);
  assert.equal(frame.render,2);
  assert.throws(()=>unpack(data.subarray(0,15),1,1,true),/размер/);
  data[7]=50;
  assert.throws(()=>unpack(data,1,1,true),/версия/);
});

if(process.env.TIDELIGHT_FRAME_FIXTURES) test('read timed Vulkan frames with and without row padding',()=>{
  const unpack=vm.runInNewContext(code+'\nunpackNativeFrame',{wallpaperView:true});
  for(const width of [575,576]){
    const raw=fs.readFileSync(process.env.TIDELIGHT_FRAME_FIXTURES+'/'+width+'.bin');
    const frame=unpack(raw,width,324,true);
    assert.equal(frame.pixels.length,width*324*4);
    assert.equal(frame.pixels.buffer,raw.buffer);
    assert.ok(frame.render>0);
    assert.ok(frame.pixels.every((byte,i)=>i%4!==3 || byte===255));
    assert.ok(frame.pixels.some((byte,i)=>i%4===0 && byte!==frame.pixels[0]));
  }
});
