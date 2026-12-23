const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup() {
  let now = 0;
  const code = fs.readFileSync(path.join(__dirname, '../web/morph.js'), 'utf8');
  const morph = vm.runInNewContext(code + '\ncreateSpectrumMorph()', {
    performance: {now: () => now}
  });
  function tick(dt, kick = 0) {
    now += dt * 1000;
    morph.advance(dt, kick);
  }
  return {morph, tick};
}

const bars = [{x: 0, y: 0, u: 0, v: 100, width: 3, alpha: 1}];
const wave = Array.from({length: 32}, (_, i) =>
  ({x: i, y: 5, u: i+1, v: 7, width: 2, alpha: 1}));
const ctx = {beginPath(){}, moveTo(){}, lineTo(){}, stroke(){}};

test('a 120 BPM pulse train schedules completion on the next beat', () => {
  const {morph, tick} = setup();
  tick(0, .8);
  tick(.25);
  tick(.25, .8);
  tick(.03);
  morph.start(1, bars, wave);
  tick(.45);
  assert.ok(morph.active);
  tick(.02, .8);
  assert.equal(morph.active, null);
});

test('silence cannot stall a transition', () => {
  const {morph, tick} = setup();
  morph.start(1, bars, wave);
  tick(.33);
  assert.equal(morph.active.progress, .5);
  tick(.33);
  assert.equal(morph.active, null);
});

test('a rapid retarget starts at the visible intermediate geometry', () => {
  const {morph, tick} = setup();
  morph.start(1, bars, wave);
  tick(.28);
  morph.draw(ctx, bars, wave, .5, 1);
  const frame = morph.active.frame;
  assert.ok(frame.every(s => Object.values(s).every(Number.isFinite)));
  assert.ok(frame.some(s => s.x !== 0 && s.y > 7));
  morph.start(4, wave, bars);
  assert.equal(morph.active.frozen, frame);
  morph.draw(ctx, morph.active.frozen, bars, 0, 1);
  assert.equal(morph.active.frame.length, frame.length);
  for(let i=0; i<frame.length; i++) {
    const before=frame[morph.active.a[i].index], after=morph.active.frame[i];
    for(const key of ['x','y','u','v']) assert.ok(Math.abs(before[key]-after[key])<1e-8);
  }
});
