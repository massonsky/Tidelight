const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {coverStops,createCoverPalette,oceanStops}=vm.runInNewContext(
  fs.readFileSync(require.resolve('../web/cover.js'),'utf8')+
  '\n;({coverStops,createCoverPalette,oceanStops})');

test('cover extraction ignores transparent pixels and separates main and accent',()=>{
  const stops=coverStops([255,0,0,255, 170,0,0,255, 0,0,255,255, 0,255,0,0]);
  assert.ok(stops[3]>.85 && stops[4]===0 && stops[2]>.6 && stops[8]===1);
  assert.equal(coverStops([0,0,0,0]),oceanStops);
  for(const gray of [0,122,255]) {
    const mono=coverStops([gray,gray,gray,255]);
    assert.ok(mono[0]<mono[3] && mono[3]<mono[6]);
  }
});

test('late cover cannot overwrite a newer track, duplicate polls do not restart transitions',async()=>{
  let finish, count=0;
  const p=createCoverPalette(src=>{
    count++;
    if(src==='slow') return new Promise(resolve=>finish=resolve);
    if(src==='missing') throw Error();
    return coverStops([255,0,0,255]);
  });
  const slow=p.load('slow');
  await p.load('red');
  p.advance(.675,.5,0);
  assert.ok(Math.abs(p.rgb[3]-.45)<.001);
  await p.load('red');
  assert.equal(count,2);
  finish(oceanStops);
  await slow;
  p.advance(.68,.5,0);
  assert.equal(p.colors[1],'#e50000');
  await p.load('missing');
  p.advance(5,.5,0);
  assert.equal(p.colors[1],'#00d1e0');
});

test('interrupted fades continue from the visible color, including hue shift',async()=>{
  const p=createCoverPalette(()=>coverStops([255,0,0,255]));
  await p.load('a');
  p.advance(.5,1,1/3);
  const before=p.colors.join();
  await p.load('');
  p.advance(0,1,1/3);
  assert.equal(p.colors.join(),before);
  p.advance(5,1,0);
  assert.equal(p.colors[1],'#00d1e0');
});
