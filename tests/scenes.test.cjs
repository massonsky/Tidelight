const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

function setup(initial) {
  const picker={options:[],add(o){this.options.push(o);}};
  const storage=new Map([['tidelight.scene.v1',initial]]);
  const pending=new Map();
  const src=fs.readFileSync(require.resolve('../web/scenes.js'),'utf8');
  const audio={section:2,confidence:1,phase:0,bpm:120};
  const scenes=vm.runInNewContext(src+'\nscenes',{
    document:{getElementById:()=>picker},sceneStorage:{
      getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)
    },motion:{matches:false},rhythm:audio,paused:false,
    Option:function(label,value){this.label=label;this.value=value;},
    artworkPixels:src=>new Promise(resolve=>pending.set(src,resolve)),
    refreshPreset(){},render(){}
  });
  const advance=(seconds,reduced=false)=>scenes.cycle.advance(seconds,audio,reduced,1);
  const beat=()=>{
    for(const phase of [.3,.55,.86,.04]) {
      audio.phase=phase;
      advance(.125);
    }
  };
  const blend=()=>[...scenes.cycle.mix].slice(0,3);
  return {scenes,storage,picker,pending,audio,advance,beat,blend};
}

test('smoke remains the default and every scene survives a restart',()=>{
  const {picker,storage,advance,blend}=setup('not an id');
  assert.deepEqual(blend(),[0,0,1]);
  assert.equal(picker.options.length,12);
  for(let i=1;i<=11;i++){
    picker.value=String(i);
    picker.onchange();
    advance(2);
    assert.deepEqual(blend(),setup(storage.get('tidelight.scene.v1')).blend());
  }
});
test('a reverse keeps the same weights and rapid selection ends on the last scene',()=>{
  const {scenes,advance,blend}=setup('2');
  scenes.set(5);
  advance(.25);
  const progress=blend()[2];
  assert.ok(progress>0 && progress<.5);
  scenes.set(2);
  assert.deepEqual(blend(),[5,2,1-progress]);
  scenes.set(7);
  scenes.set(9);
  advance(.3);
  advance(2);
  assert.deepEqual(blend(),[9,9,1]);
});
test('automatic mode follows 32 beats, a drop and a chorus, never silence',()=>{
  const {advance,beat,blend,audio}=setup('11');
  for(let i=0;i<31;i++) beat();
  assert.deepEqual(blend(),[1,1,1]);
  beat();
  assert.deepEqual(blend(),[1,2,0]);
  advance(3);
  audio.section=4;
  advance(.016);
  assert.deepEqual(blend(),[2,3,0]);
  for(let i=0;i<8;i++) beat();
  audio.section=5;
  advance(.016);
  assert.deepEqual(blend(),[3,4,0]);
  audio.section=0;
  advance(40);
  assert.deepEqual(blend(),[4,4,1]);
  audio.section=2;
  audio.confidence=0;
  advance(20,true);
  assert.deepEqual(blend(),[4,4,1]);
  advance(20);
  assert.deepEqual(blend(),[4,5,0]);
});
test('vinyl rejects late artwork and clears its texture when playback ends',async()=>{
  const {pending,scenes}=setup('10');
  scenes.cover('older');
  assert.equal(scenes.texture(),null);
  scenes.cover('latest');
  assert.equal(scenes.texture(),null);
  pending.get('latest')(Uint8Array.of(22));
  await new Promise(resolve=>setImmediate(resolve));
  pending.get('older')(Uint8Array.of(33));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(scenes.texture()[0],22);
  scenes.cover('');
  assert.equal(scenes.texture(),null);
});
