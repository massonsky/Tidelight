const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function setup() {
  return vm.runInNewContext(fs.readFileSync(require.resolve('../web/rhythm.js'),'utf8')+'\nrhythm');
}
test('confidence gates the predicted attack and measured beats win',()=>{
  const r=setup();
  r.receive([120,.9,1,.7,.1,.3,.4,2],0);
  assert.equal(r.label(),'Куплет · 120 BPM');
  assert.ok(r.pulse(0,0)>.75);
  assert.equal(r.pulse(.95,0),.95);
  assert.equal(r.pulse(0,120),0);
  for(const f of [[120,.9,.5,.7,.1,.3,.4,2],[120,.9,1,0,0,0,0,0],null,[NaN]]) {
    r.receive(f,0);
    assert.equal(r.pulse(.12,0),.12);
  }
});
test('stale features cannot keep pulsing after an IPC stall',()=>{
  const r=setup();
  r.receive([120,.9,1,.7,.1,.3,.4,4],10);
  r.advance(.016,211);
  assert.equal(r.bpm,0);
  assert.equal(r.voice,0);
  assert.equal(r.pulse(0,211),0);
});

test('percussion emits a single expanding wave and respects reduced motion',()=>{
  const r=setup();
  const frame=[120,.1,1,.8,.1,.3,.9,4];
  r.receive(frame,0);
  r.advance(.1,100);
  const [voice,light,radius,drop]=r.uniforms(false,1);
  assert.ok(light>0 && radius>0 && drop>0 && voice===.3);
  r.receive(frame,100);
  r.advance(.1,200);
  assert.ok(r.uniforms(false,1)[2]>radius);
  assert.deepEqual([...r.uniforms(true,1)],[0,0,0,0]);
  r.receive(null,200);
  assert.equal(r.uniforms(false,1)[1],0);
});

test('only sustained, connected silence dims the scene and recovery is smooth',()=>{
  const r=setup();
  let now=0;
  function step(n,frame) {
    for(let i=0;i<n;i++) {
      now+=50;
      r.receive(frame,now);
      r.advance(.05,now);
    }
  }
  const silence=Array(8).fill(0);
  step(80,null);
  step(25,silence);
  assert.equal(r.quiet,0);
  step(80,silence);
  assert.ok(r.quiet>.95);
  const signal=[120,.5,.8,.7,.3,.1,.2,2];
  step(1,signal);
  assert.ok(r.quiet>.6&&r.quiet<.9);
  step(25,signal);
  assert.ok(r.quiet<.01);
  step(100,silence);
  step(25,null);
  assert.ok(r.quiet<.01);
});
