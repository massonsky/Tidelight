const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('web/frame-budget.js','utf8');

function budget(android=true, wallpaper=false) {
  return vm.runInNewContext(source+'\nmobileBudget', {
    window:{tidelightAndroid:android}, androidWallpaper:wallpaper
  });
}

function simulate(renderer,hz,seconds,conserve=false,start=0) {
  let count=0;
  for(let i=0;i<hz*seconds;i++) {
    if(renderer.due(start+i*1000/hz,conserve)) count++;
  }
  return count;
}

test('desktop keeps native cadence',()=>assert.equal(budget(false),null));

test('Android keeps fractional deadlines at 60, 90 and 120 Hz',()=>{
  for (const hz of [60,90,120]) {
    assert.equal(simulate(budget(),hz,5),300);
    assert.equal(simulate(budget(false,true),hz,5),150);
  }
});

test('battery saver limits app and wallpaper independently',()=>{
  const app=budget();
  assert.equal(simulate(app,120,5,true),150);
  assert.equal(simulate(budget(false,true),120,5,true),100);
  assert.equal(simulate(app,120,1,false,5000),60);
});

test('sustained stalls reduce resolution and stable frames restore it gradually',()=>{
  const app=budget();
  simulate(app,25,5);
  assert.equal(app.scale,.68);
  simulate(app,60,5,false,5000);
  assert.equal(app.scale,.68);
  simulate(app,60,15,false,10000);
  assert.equal(app.scale,1);
});

test('resuming discards the hidden interval and paints immediately',()=>{
  const app=budget();
  simulate(app,60,1);
  app.reset();
  assert.ok(app.due(60000,false));
  assert.equal(app.scale,1);
  assert.equal(app.due(60001,false),false);
});
