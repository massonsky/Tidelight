const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const read=name=>fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8');
const source=read('video');
const {exportVideo}=vm.runInNewContext(source+'\n({exportVideo})',{wallpaperView:true});

test('encoding waits for every frame and stops at the muxer result',async()=>{
  const events=[];
  let pending=false;
  async function invoke(cmd,payload) {
    assert.equal(pending,false);
    pending=true;
    await Promise.resolve();
    pending=false;
    events.push(cmd);
    assert.equal(payload.id,7);
    if(cmd==='video_begin') return {index:0,hops:[1,2]};
    assert.equal(cmd,'video_frame');
    assert.equal(payload.jpeg,['12','3'][payload.index]);
    return payload.index===0?{index:1,hops:[3]}:{file:'test.mp4'};
  }
  const file=await exportVideo(invoke,{fps:30,id:7},hops=>hops.join(''),()=>false,t=>events.push(t));
  assert.equal(file,'test.mp4');
  assert.deepEqual(events,['video_begin',0,'video_frame','video_frame']);
});

test('cancellation and rendering or encoder errors release the temporary export',async()=>{
  for(const failure of ['cancel','paint','encode']) {
    const events=[];
    const run=()=>exportVideo(async (cmd,payload)=>{
      assert.equal(payload.id,0);
      events.push(cmd);
      if(cmd==='video_frame') throw Error('encode');
      return {index:0,hops:[]};
    },{fps:60,id:0},()=>{
      if(failure==='paint') throw Error('paint');
      return 'frame';
    },()=>failure==='cancel',()=>{});
    if(failure==='cancel') assert.equal(await run(),null);
    else await assert.rejects(run,new RegExp(failure));
    assert.equal(events.at(-1),'video_cancel');
    assert.equal(events.length,failure==='encode'?3:failure==='cancel'?1:2);
  }
});

test('offline clock uses every 60 Hz hop, composites only visual layers and checks for GPU failure',()=>{
  const painted=[],steps=[];
  const webgl={isContextLost:()=>false};
  const layers={'smoke-scene':{getContext:()=>webgl},equalizer:{},'lens-layer':{getContext:()=>webgl}};
  const ctx={save(){},restore(){},drawImage(layer){painted.push(layer);}};
  const apply=()=>{};
  const sandbox={
    wallpaperView:true,innerWidth:1280,innerHeight:720,document:{createElement:()=>({
      getContext:()=>ctx,toDataURL:()=>'data:image/jpeg;base64,FRAME'
    })},byId:id=>layers[id],tuning:{},modulation:{apply},scenes:{set(){},cycle:{mix:[0,0,1,0]}},
    equalizer:{set(){},bins:new Float32Array(32)},appearance:{apply,live:{brightness:100}},
    effects:{apply,active:false},cinema:{configure(){}},coverPalette:{transitionTo(){},advance(){}},
    levels:Array(7).fill(0),advance(dt){steps.push([dt,sandbox.videoTime]);},render(){},
    performance:{now(){throw Error('No wall clock allowed');}}
  };
  vm.runInNewContext(read('rhythm')+'\n'+source,sandbox);
  const paint=sandbox.createVideoPainter({scene:0},1280,720);
  const hop=[Array(7).fill(.2),Array(32).fill(.1),[120,.2,.8,.7,.3,.1,.1,2]];
  assert.equal(paint([hop,hop]),'FRAME');
  assert.deepEqual(painted,[layers['smoke-scene'],layers.equalizer]);
  sandbox.effects.active=true;
  paint([hop]);
  assert.deepEqual(steps,[[1/60,1000/60],[1/60,2000/60],[1/60,50]]);
  assert.equal(painted.at(-1),layers['lens-layer']);
  webgl.isContextLost=()=>true;
  assert.throws(()=>paint([hop]),/WebGL/);
});

test('video renderer starts no wallpaper fetches, persistence, capture or settings sync',()=>{
  const events=[];
  const sandbox={window:{parent:{}},location:{hash:'#video'},
    document:{body:{classList:{add(){}}},addEventListener:name=>events.push(name)}};
  const result=vm.runInNewContext(read('wallpaper')+'\n'+read('wall-layout')+
    '\n({wallpaperView,wallLayout,videoView,sceneStorage})',sandbox);
  assert.ok(result.videoView && result.wallpaperView);
  assert.equal(result.wallLayout,null);
  result.sceneStorage.setItem('no','write');
  assert.equal(result.sceneStorage.getItem('no'),null);
  assert.deepEqual(events,[]);
});

test('Cancel interrupts pending frame IPC and waits for cleanup before allowing another export',async()=>{
  for(const stage of ['loading','reserving','encoding']) {
    const elements={},calls=[];
    const byId=id=>elements[id]??={value:'30',disabled:false,dispatchEvent(){}};
    let notify,acknowledge,fail,removed=false;
    const entered=new Promise(resolve=>{notify=resolve;});
    const pending=new Promise(resolve=>{acknowledge=resolve;});
    const context={
      wallpaperView:false,touchApp:false,byId,Event:class {},setTimeout,clearTimeout,
      location:{href:'tauri://localhost/'},visualSettings:()=>({tuning:{sensitivity:.5}}),
      coverPalette:{target:[]},
      document:{createElement:()=>({
        setAttribute(){},remove(){removed=true;},
        contentWindow:{createVideoPainter:()=>()=> 'jpeg'}
      }),body:{append(frame){if(stage==='loading') notify();else frame.onload();}}},
      async invoke(command,payload) {
        calls.push(command);
        if(command==='video_prepare') {
          if(stage==='reserving') {notify();await pending;}
          return 0;
        }
        assert.equal(payload.id,calls.length===1?null:0);
        if(command==='video_begin') return {index:0,hops:[]};
        if(command==='video_frame') {
          return new Promise((_,reject)=>{fail=reject;notify();});
        }
        if(command==='video_cancel' && calls.length>1) {
          fail?.(Error('pipe closed'));
          return pending;
        }
      }
    };
    vm.runInNewContext(source,context);
    const start=byId('video-start'),cancel=byId('video-cancel');
    const result=start.onclick();
    await entered;
    cancel.onclick();
    assert.equal(calls.filter(cmd=>cmd==='video_cancel').length,stage==='encoding'?2:1);
    if(stage!=='loading') {
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(start.disabled,true);
    }
    acknowledge();
    await result;
    assert.ok(removed);
    assert.equal(start.disabled,false);
    assert.equal(byId('video-status').textContent,'Экспорт отменён');
    if(stage!=='encoding') assert.ok(!calls.includes('video_begin'));
    if(stage==='reserving') assert.equal(calls.at(-1),'video_cancel');
  }
});
