const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=name=>fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8');
const {createDirector,createSceneCycle}=vm.runInNewContext(source('cinematic')+
  source('scenes').split('const scenes=')[0]+'\n({createDirector,createSceneCycle})');

function setup() {
  const cycle=createSceneCycle(11),shows=[];
  const director=createDirector(cycle,{direct:(...args)=>shows.push(args)});
  director.configure(true);
  const audio={section:1,bpm:120,phase:0,confidence:1};
  function run(section,frames,reduced=false) {
    audio.section=section;
    for(let i=0;i<frames;i++) {
      audio.phase=((Math.round(audio.phase*10)+1)%10)/10;
      director.advance(.05,audio,.5,reduced);
      cycle.advance(.05,audio,reduced,1);
    }
  }
  return {director,cycle,shows,run};
}
test('all six cues direct the camera and spectrum without rewriting the scene',()=>{
  const {director,cycle,shows,run}=setup();
  director.options({camera:true,interval:8});
  for(const [section,id] of [[1,0],[2,8],[3,7],[4,4],[5,3],[6,0]]) {
    run(section,240);
    assert.equal(cycle.mix[1],id);
    assert.equal(cycle.choice,11);
    if(section===4) assert.ok(director.zoom>1.25);
  }
  assert.deepEqual(shows.map(s=>s[0]),[0,3,7,8,6,0]);
  assert.ok(director.light<.35 && director.opacity<.1);
  director.configure(false);
  run(6,30);
  assert.equal(cycle.mix[1],1);
  assert.equal(shows.at(-1)[0],null);
  assert.equal(director.light,1);
});
test('Cinema holds each cue for at least 16 seconds, ignores brief drops and waits for the beat',()=>{
  const {director,run,cycle}=setup();
  run(2,240);run(4,32);run(3,47);
  assert.equal(director.section,2);
  run(3,11);
  assert.equal(director.section,3);
  run(3,18);
  assert.ok(cycle.mix[2]>0 && cycle.mix[2]<1);
  run(3,270);run(4,19);run(3,30);
  assert.equal(director.section,3);
  run(4,40);
  assert.equal(director.section,4);
  assert.equal(director.zoom,1);
  run(0,50);
  assert.equal(director.section,4);
  run(0,290);
  assert.equal(director.section,0);
});
test('silence allows sustained music back after the fade and restores the selected hold',()=>{
  const {director,run}=setup();
  director.options({interval:32});
  run(2,10);
  run(0,660);
  assert.equal(director.section,0);
  run(4,30);
  assert.equal(director.section,0);
  run(0,60);
  run(3,20);
  assert.equal(director.section,0);
  run(3,15);
  assert.equal(director.section,3);
  run(4,300);
  assert.equal(director.section,3);
});
test('cadence changes preserve the active cue and fixed camera disables travel immediately',()=>{
  const {director,run}=setup();
  director.options({camera:true,interval:32});
  run(4,90);run(2,380);
  assert.equal(director.section,4);
  assert.ok(director.zoom>1.2);
  director.options({camera:false,interval:8});
  assert.equal(director.zoom,1);
  run(2,15);
  assert.equal(director.section,2);
  director.options({interval:0,camera:1});
  assert.equal(director.settings.interval,16);
  assert.equal(director.camera,false);
});
test('reduced motion skips travel, and a new preset takes effect on exit',()=>{
  const {director,cycle,shows,run}=setup();
  run(4,50,true);
  assert.equal(director.zoom,1);
  assert.equal(shows[0][1],false);
  cycle.set(10,false);
  assert.equal(cycle.mix[1],4);
  director.configure(false,false);
  assert.equal(cycle.mix[1],10);
});

test('Cinema controls describe the live cue, remember cadence and stop without changing camera preference',()=>{
  const store=new Map();
  function mount() {
    const nodes=new Map();
    const byId=id=>{
      if(!nodes.has(id)) nodes.set(id,{append(){},setAttribute(){},removeAttribute(){},addEventListener(){}});
      return nodes.get(id);
    };
    const env={byId,wallpaperView:false,paused:false,motion:{matches:false},render(){},
      scenes:{cycle:createSceneCycle(5)},equalizer:{styles:['Выкл.','','','Орбита'],direct(){}},
      sceneStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},
      document:{createElement:()=>byId(Symbol()),addEventListener(){}},settings:byId('settings'),window:{addEventListener(){}},
      createTrackMemory:()=>({}),createRecall:()=>({enable(){},edit(){}})};
    vm.runInNewContext(source('cinematic')+source('scenes').split('const scenes=')[0]+'\n'+source('cinema-controls'),env);
    return env;
  }
  const {byId,cinema}=mount();
  assert.equal(byId('camera-motion').checked,false);
  assert.equal(byId('cinema-interval').value,'16');
  byId('cinematic').checked=true;
  byId('cinematic').onchange();
  cinema.advance(.05,{section:0},0,false);
  assert.match(byId('cinema-now').textContent,/Ожидание/);
  cinema.advance(.05,{section:2},0,false);
  assert.match(byId('cinema-now').textContent,/Куплет → Silk/);
  assert.match(byId('cinema-status').textContent,/Орбита .*16 с/);
  byId('cinema-interval').value='32';
  byId('camera-motion').checked=true;
  byId('camera-motion').onchange();
  assert.equal(mount().cinema.settings.interval,32);
  assert.equal(mount().cinema.camera,true);
  byId('cinema-stop').onclick();
  assert.equal(byId('cinema-live').hidden,true);
  assert.equal(mount().cinema.enabled,false);
  assert.equal(mount().cinema.camera,true);
});

test('a new song starts its own hold on the main and mirrored directors without repeating on a settings update',()=>{
  const main=setup(),mirror=setup();
  for(const view of [main,mirror]) view.run(5,45);
  main.director.restart();
  mirror.director.options(main.director.settings);
  for(const view of [main,mirror]) {
    view.run(0,12);
    assert.equal(view.director.section,-1);
    view.run(1,2);
    assert.equal(view.director.section,1);
    view.director.options(main.director.settings);
    view.run(4,55);
    assert.equal(view.director.section,1);
  }
});
