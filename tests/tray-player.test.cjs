const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=fs.readFileSync(require.resolve('../web/tray-player.js'),'utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function setup() {
  const window={},calls=[],images={},actions=[];
  const info={art:'one',title:'First',playing:true,controls:[false,true,true]};
  const appVolume={revision:1,status:{level:40,muted:false},step:n=>actions.push(n)};
  const clock={ms:0};
  const trayAudio={revision:1,player:()=>info};
  vm.runInNewContext(script,{
    performance:{now:()=>clock.ms},
    window,wallpaperView:false,queueMicrotask,appVolume,
    trayAudio,
    invoke:async(name,args)=>calls.push({name,args}),
    artworkPixels:src=>new Promise(resolve=>images[src]=resolve),
    byId:id=>({click:()=>actions.push(id)})
  });
  return {window,info,appVolume,calls,images,actions,clock,trayAudio};
}

test('tray rejects stale cover loads and clears artwork on session loss',async()=>{
  const {window,info,calls,images}=setup();
  await settle();
  info.art='two'; info.title='Second';
  window.syncTrayPlayer();
  await settle();
  images.two([2]); images.one([1]);
  await settle();
  const photos=calls.filter(c=>c.args.rgba);
  assert.equal(photos.length,1);
  assert.equal(photos[0].args.title,'Second');
  assert.equal(photos[0].args.rgba[0],2);
  info.art='';info.title='';
  window.syncTrayPlayer();
  await settle();
  assert.equal(calls.at(-1).args.rgba,null);
});
test('volume and playback updates do not reload the artwork',async()=>{
  const {window,info,appVolume,calls}=setup();
  await settle();
  calls.length=0;
  info.playing=false;
  appVolume.status.level=35;
  window.syncTrayPlayer();window.syncTrayPlayer();
  await settle();
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,'tray_player');
  assert.equal(calls[0].args.volume,35);
  assert.equal(calls[0].args.playing,false);
});
test('tray uses the transport buttons and a five point volume step',()=>{
  const {window,actions}=setup();
  for(const id of ['previous','play','next','mute','unknown']) window.trayPlayerAction('media',id);
  for(const n of [120,-120,-240,0]) window.trayPlayerAction('wheel',String(n));
  assert.deepEqual(actions,['previous-track','play-track','next-track','app-mute',5,-5,-10]);
});

test('tray ignores wheel inertia across a Windows player, mixer or app change',()=>{
  const {window,appVolume,actions,clock}=setup();
  const tick=(ms,n)=>{clock.ms=ms;window.trayPlayerAction('wheel',String(n));};
  appVolume.status.backend='player';
  tick(0,120);
  appVolume.status={backend:'mixer',level:100};
  appVolume.revision++;
  tick(50,-120);
  tick(270,-120);
  assert.deepEqual(actions,[5]);
  tick(530,-120);
  appVolume.revision++;
  tick(540,-120);
  assert.deepEqual(actions,[5,-5]);
  appVolume.status=null;
  tick(900,-120);
  appVolume.status={backend:'player',level:40};
  tick(920,-120);
  assert.deepEqual(actions,[5,-5]);
  tick(1200,120);
  assert.deepEqual(actions,[5,-5,5]);
});

test('Windows precision wheel accumulates five points per detent and clears partial ticks',()=>{
  const {window,appVolume,actions,clock}=setup();
  appVolume.status.backend='player';
  const tick=n=>window.trayPlayerAction('wheel',String(n));
  for(let i=0;i<8;i++) tick(15);
  assert.deepEqual(actions,[1,1,1,1,1]);
  actions.length=0;
  tick(23);
  tick(-1);
  tick(-23);
  tick(23);
  clock.ms=300;
  tick(1);
  tick(Infinity);
  tick('bad');
  assert.deepEqual(actions,[-1]);
  tick(23);
  tick(-240);
  assert.deepEqual(actions,[-1,1,-10]);
});

test('switching from player to mixer updates the tray even at the same percentage',async()=>{
  const {window,appVolume,calls}=setup();
  appVolume.status.backend='player';
  await settle();
  calls.length=0;
  appVolume.status.backend='mixer';
  window.syncTrayPlayer();
  await settle();
  assert.equal(calls.length,1);
  assert.equal(calls[0].args.backend,'mixer');
});

test('native tray callbacks keep the original track, volume binding and toggle direction',async()=>{
  const {window,info,appVolume,calls,actions,trayAudio}=setup();
  const target=()=>calls.filter(call=>call.name==='tray_player').at(-1).args.target;
  await settle();
  const first=target();
  assert.ok(first);
  trayAudio.revision++;
  window.trayPlayerAction('media','next',first);
  window.syncTrayPlayer();
  await settle();
  const second=target();
  assert.notEqual(second,first);
  info.playing=false;
  window.trayPlayerAction('media','play',second);
  info.playing=true;
  appVolume.status.muted=true;
  window.trayPlayerAction('media','mute',second);
  appVolume.status.muted=false;
  appVolume.revision++;
  window.trayPlayerAction('wheel','120',second);
  window.trayPlayerAction('media','up',second);
  assert.deepEqual(actions,[]);
  window.syncTrayPlayer();
  await settle();
  const latest=target();
  appVolume.status.level=43;
  window.trayPlayerAction('wheel','120',latest);
  window.trayPlayerAction('media','next',latest);
  assert.deepEqual(actions,[5,'next-track']);
});
