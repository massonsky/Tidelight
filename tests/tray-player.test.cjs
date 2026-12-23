const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=fs.readFileSync(require.resolve('../web/tray-player.js'),'utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function setup() {
  const window={},calls=[],images={},actions=[];
  const info={art:'one',title:'First',playing:true,controls:[false,true,true]};
  const appVolume={status:{level:40,muted:false},step:n=>actions.push(n)};
  vm.runInNewContext(script,{
    window,wallpaperView:false,queueMicrotask,appVolume,
    trayAudio:{player:()=>info},
    invoke:async(name,args)=>calls.push({name,args}),
    artworkPixels:src=>new Promise(resolve=>images[src]=resolve),
    byId:id=>({click:()=>actions.push(id)})
  });
  return {window,info,appVolume,calls,images,actions};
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
