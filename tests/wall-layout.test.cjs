const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../web/wall-layout.js'),'utf8');
function setup(label) {
  const ctx={desktopLabel:label,wallpaperView:true,videoView:false,androidWallpaper:false,islandsView:false,
    window:{},resume(){ctx.resumes++;},resumes:0,Date:{now:()=>10000},elapsed:0,colorTime:0,beat:0,targetBeat:0};
  vm.runInNewContext(source+'\nObject.assign(this,{wallTile,wallScreen,createWallMotion,wallLayout})',ctx);
  return ctx;
}
const monitors=[
  {x:0,y:0,w:1920,h:1080,name:'right'},
  {x:-1280,y:-320,w:1280,h:1440,name:'left'}
];
test('panorama covers negative, vertical and staggered displays with a continuous seam',()=>{
  const {wallTile}=setup();
  const right=wallTile(monitors,0,true),left=wallTile(monitors,1,true);
  assert.equal(right.width,3200);
  assert.equal(right.blurUnit,1080);
  assert.equal(left.blurUnit,right.blurUnit);
  assert.equal(right.height,1440);
  assert.equal(right.y,320);
  assert.equal(left.x+left.w,right.x);
  assert.equal(wallTile(monitors,1,false).width,1280);
  assert.equal(wallTile(monitors,42,true),null);
  assert.equal(wallTile([{x:0,y:0,w:0,h:100}],0,true),null);
  const vertical=[monitors[0],{...monitors[0],y:-1080}];
  assert.equal(wallTile(vertical,0,true).y,1080);
});
test('per-display presets follow monitor identity across different host order and DPI',()=>{
  const {wallLayout,window}=setup();
  const preset={scene:8,mode:4,pulse:125,speed:40,smooth:70,sensitivity:30};
  const scene={desktop:{layout:'individual',displays:[monitors[0],{...monitors[1],preset}]},scene:3,mode:1,paused:true};
  window.wallpaperHost({name:'left',index:0,x:-640,y:-160},false,false);
  const selected=wallLayout.receive({scene});
  assert.equal(selected.mode,4);
  assert.equal(selected.tuning.speed,.4);
  assert.equal(selected.tuning.pulse,1.25);
  assert.equal(selected.paused,true);
  assert.equal(scene.scene,3);
  assert.equal(setup('wallpaper-1').wallLayout.receive({scene}).scene,8);
  assert.equal(setup('wallpaper-0').wallLayout.receive({scene}).scene,3);
});
test('panorama shares transport and pointer coordinates across windows with different frame ages',()=>{
  const a=setup('wallpaper-0'),b=setup('wallpaper-1');
  const scene={desktop:{layout:'span',depth:100,displays:monitors}};
  for(const [index,ctx] of [a,b].entries()) {
    const lag=index*.1;
    ctx.wallLayout.receive({scene,pointer:[index?1:0,index?320/1440:0],
      clock:{at:10000-lag*1000,seconds:30-lag,speed:1,angle:17-lag*2,angular:2,color:10-lag,colorRate:1,turn:.7}});
    ctx.wallLayout.advance(.2,.5,false);
    ctx.wallLayout.sync(false);
    assert.equal(ctx.elapsed,30);
    assert.equal(ctx.wallLayout.spin,17);
    assert.equal(ctx.colorTime,10);
  }
  const one=a.wallLayout.frame(800,600),two=b.wallLayout.frame(800,600);
  assert.equal(one.dx,two.dx);
  assert.equal(one.dy,two.dy);
  assert.ok(one.dx<0);
  assert.equal(one.width,3200);
});
test('suspension follows the selected display, honors opt-out, and respects session lock',()=>{
  const {wallLayout,window}=setup();
  const scene={desktop:{suspend:true}};
  window.wallpaperHost({index:0},true,true);
  assert.equal(window.wallpaperSuspended,true);
  scene.desktop.suspend=false;
  wallLayout.receive({scene,power:{battery:true,locked:false}});
  assert.equal(window.wallpaperSuspended,false);
  assert.equal(wallLayout.covered,true);
  assert.equal(wallLayout.conserve,true);
  scene.desktop.eco=false;
  wallLayout.receive({scene,power:{battery:true,locked:true}});
  assert.equal(window.wallpaperSuspended,true);
  assert.equal(wallLayout.conserve,false);
  wallLayout.receive({scene,power:{locked:false}});
  assert.equal(window.wallpaperSuspended,false);
});
test('battery, occlusion and silence reduce the frame rate and motion recovers after silence',()=>{
  const {createWallMotion}=setup();
  const count=(covered,battery,m=createWallMotion())=>{
    let frames=0;
    for(let i=0;i<120;i++) if(m.due(i*1000/120,covered,battery,false)) frames++;
    return frames;
  };
  assert.equal(count(false,false),30);
  assert.equal(count(true,false),6);
  assert.equal(count(false,true),15);
  const m=createWallMotion();
  m.point(1,1);
  m.advance(1,0,1,false);
  assert.equal(m.idle,0);
  assert.ok(m.x>.9);
  m.advance(6,0,1,false);
  assert.ok(m.idle>.9);
  assert.equal(count(false,false,m),18);
  m.advance(1,.5,1,true);
  assert.equal(m.x,0);
  assert.ok(m.idle<.03);
});
test('monitor assignments survive restart and fall back when a preset disappears',async()=>{
  const storage=new Map();
  const code=fs.readFileSync(require.resolve('../web/wall-controls.js'),'utf8');
  async function open() {
    const elements={};
    const byId=id=>elements[id]??={
      value:'',valueAsNumber:35,dispatchEvent(){},
      replaceChildren(first){this.value=first.value;}
    };
    const ctx={byId,window:{},wallpaperView:false,touchApp:false,
      sceneStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
      invoke:async()=>monitors.map(d=>({...d,id:d.name})),Event:class {},paintRange(){},
      Option:class {constructor(label,value){this.value=value;}},
      custom:[{name:'Space',scene:4}],genres:[]};
    vm.runInNewContext(code,ctx);
    await ctx.window.wallControls.detect();
    return ctx;
  }
  const first=await open();
  first.byId('wall-layout').value='individual';
  first.byId('wall-screen').value='left';
  first.byId('wall-preset').value='Space';
  first.byId('wall-preset').onchange();
  const next=await open();
  const saved=next.window.wallControls.desktop();
  assert.equal(saved.displays[1].preset.scene,4);
  assert.equal(saved.displays[0].preset,undefined);
  next.custom=[];
  assert.equal(next.window.wallControls.desktop().displays[1].preset,undefined);
});

test('hotplug requires a stable layout, keeps assignments and ignores stale discovery',async()=>{
  const elements={},storage=new Map();
  let list=monitors.map(d=>({...d,id:d.name})),calls=0;
  const byId=id=>elements[id]??={
    value:'',valueAsNumber:35,dispatchEvent(){},
    replaceChildren(first){this.value=first.value;}
  };
  const ctx={byId,window:{},wallpaperView:false,touchApp:false,
    sceneStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    invoke:async()=>{calls++;return list;},Event:class {},paintRange(){},
    Option:class {constructor(label,value){this.value=value;}},
    custom:[{name:'Wave',scene:5}],genres:[]};
  vm.runInNewContext(fs.readFileSync('web/wall-controls.js','utf8'),ctx);
  const api=ctx.window.wallControls;
  await api.detect();
  byId('wall-layout').value='individual';
  byId('wall-screen').value='left';
  byId('wall-preset').value='Wave';
  byId('wall-preset').onchange();
  const original=list;
  list=[];
  await api.poll(0);
  assert.equal(api.desktop().displays.length,2);
  const count=calls;
  list=[original[0]];
  await api.poll(2500);
  assert.equal(calls,count);
  await api.poll(3000);
  assert.equal(api.desktop().displays.length,2);
  await api.poll(3550);
  assert.equal(api.desktop().displays.length,1);
  list=[{...original[1],scale:1.5,primary:true},original[0]];
  await api.poll(6550);
  await api.poll(7100);
  assert.equal(api.desktop().displays[0].preset.scene,5);
  assert.equal(api.desktop().displays[0].scale,1.5);
  let reject;
  list=new Promise((_,fail)=>reject=fail);
  const old=api.detect();
  list=original;
  await api.detect();
  reject(Error('old request'));
  await old;
  assert.equal(api.desktop().displays[1].preset.scene,5);
  assert.equal(byId('wall-info').textContent,'Мониторов · 2');
});

function panorama(label) {
  const ctx=setup(label);
  const read=name=>fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8');
  Object.assign(ctx,{
    innerWidth:800,innerHeight:600,Option:class {},motion:{matches:false},
    document:{getElementById:()=>({add(){}}),body:{append(){}},
      createElement:()=>({setAttribute(){},getContext(){}})},
    paused:false,sceneStorage:{setItem(){},getItem(){return null;}},
    appearance:{live:{scale:100,rotation:100}},performance:{now:()=>10000}
  });
  vm.runInNewContext(read('morph')+'\n'+read('spatial')+'\n'+read('cinematic')+'\n'+
    read('scenes').split('const scenes=')[0]+'\n'+
    'const makeMorph=createSpectrumMorph; createSpectrumMorph=()=>globalThis.morph=makeMorph();\n'+
    read('equalizer')+'\n'+
    'this.cycle=createSceneCycle(10); this.overlay=equalizer; this.cinema=createDirector(cycle,equalizer); cinema.configure(true);',ctx);
  return ctx;
}
function panoramaFrame(ctx,from,to,elapsed,delay=0,paused=false,reduced=false) {
  ctx.wallLayout.receive({scene:{desktop:{layout:'span',displays:monitors},cinematic:true},
    clock:{at:10000-delay*1000,seconds:0,speed:0,angle:7,angular:0,color:0,colorRate:0,turn:0,
      cue:{from,to,elapsed,duration:1,kick:.5,paused}}});
  ctx.wallLayout.sync(reduced);
}

test('a late panorama tile seeks into the same scene, camera and spectrum morph',()=>{
  const a=panorama('wallpaper-0'),b=panorama('wallpaper-1');
  panoramaFrame(a,2,2,1);
  a.overlay.bins.fill(.9);
  a.overlay.advance(.2,.5);
  panoramaFrame(a,2,4,0);
  for(let i=0;i<12;i++) {
    a.overlay.advance(1/30,.8);
    panoramaFrame(a,2,4,(i+1)/30);
  }
  panoramaFrame(b,2,4,.25,.15);
  assert.deepEqual(Array.from(a.cycle.mix),Array.from(b.cycle.mix));
  assert.deepEqual(Array.from(b.cycle.mix.slice(0,2)),[8,4]);
  assert.equal(a.cinema.section,4);
  assert.equal(a.cinema.zoom,b.cinema.zoom);
  assert.equal(a.cinema.opacity,b.cinema.opacity);
  assert.equal(a.cinema.light,b.cinema.light);
  assert.equal(b.morph.active.progress,.4);
  assert.equal(a.morph.active.progress,b.morph.active.progress);
  for(const side of ['a','b']) {
    const order=ctx=>Array.from(ctx.morph.active[side],line=>line.index);
    assert.deepEqual(order(a),order(b));
  }
  panoramaFrame(b,2,4,.4,.2,true);
  assert.equal(b.morph.active.progress,.4);
  panoramaFrame(b,2,4,.4,.2,false,true);
  assert.equal(b.cinema.zoom,1);
  assert.equal(b.morph.active,null);
  assert.deepEqual(Array.from(b.cycle.mix.slice(0,3)),[4,4,1]);
  b.cinema.configure(false,false);
  assert.deepEqual(Array.from(b.cycle.mix.slice(0,3)),[10,10,1]);
  assert.equal(b.overlay.style,0);
});
