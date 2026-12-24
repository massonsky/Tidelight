const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../web/obs.js'),'utf8');

test('OBS stays off until requested, sends only visual options and stops polling',async()=>{
  const elements={},calls=[];
  let poll,cleared;
  const byId=id=>elements[id]??={hidden:true,value:''};
  const current={mode:6,hue:0,overlay:5,paused:false,hud:{title:'Private'},desktop:{},art:'private',
    tuning:{},routes:{},appearance:{}};
  vm.runInNewContext(source,{wallpaperView:false,touchApp:false,byId,visualSettings:()=>current,
    coverPalette:{target:[1,0,0]},cinema:{enabled:true},
    setInterval(fn){poll=fn;return 2;},clearInterval(id){cleared=id;},
    async invoke(command,args){calls.push([command,args.scene]);return args.scene?'http://127.0.0.1:1234/a/#obs':'';}});
  assert.equal(calls.length,0);
  await byId('obs-toggle').onclick();
  assert.equal(calls[0][0],'obs_output');
  assert.deepEqual(Object.keys(calls[0][1]).sort(),
    ['appearance','cinematic','cover','hue','mode','overlay','paused','routes','tuning']);
  assert.match(byId('obs-link').value,/#obs$/);
  await poll();
  assert.equal(calls.length,1);
  current.overlay=8;
  await poll();
  assert.equal(calls[1][1].overlay,8);
  await byId('obs-toggle').onclick();
  assert.equal(calls[2][1],null);
  assert.equal(cleared,2);
  assert.equal(byId('obs-link').hidden,true);
});
