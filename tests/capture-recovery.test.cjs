const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

function mount(saved) {
  const nodes=new Map(),storage=new Map(),captures=[],volume=[];
  function byId(id) {
    if(!nodes.has(id)) nodes.set(id,{
      setAttribute(){},removeAttribute(){},replaceChildren(){},dispatchEvent(){},
      classList:{toggle(){}},querySelector:child=>byId(id+child)
    });
    return nodes.get(id);
  }
  if(saved) storage.set('tidelight.audio-source',JSON.stringify(saved));
  let sources=[],time=100000;
  const env=vm.createContext({
    byId,window:{addEventListener(){}},document:{addEventListener(){}},
    sceneStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    ambient:byId('ambient'),system:byId('system'),apps:byId('apps'),message:byId('message'),
    appVolume:{bind:source=>volume.push(source?.id)},togglePanel(){},wallpaperView:false,
    selected:'',captureError:'',captureEpoch:0,levels:[],bars:[],equalizer:{clear(){}},
    rhythm:{receive(){}},updateWave(){},scenes:{cover(){}},coverActive:()=>false,
    Event,Option:function(label,value){Object.assign(this,{label,value});},
    performance,Date:{now:()=>time},setInterval(){},clearTimeout(){},
    async invoke(name,args) {
      if(name==='applications') {
        if(sources instanceof Error) throw sources;
        return sources;
      }
      if(name==='media_sessions') return [];
      if(name==='select_source') captures.push(args.source);
    }
  });
  for(const name of ['sessions','lrc','track-memory','now-playing'])
    vm.runInContext(fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8'),env);
  const {refresh,trayAudio,restoreAudioSource}=vm.runInContext('({refresh,trayAudio,restoreAudioSource})',env);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  return {env,captures,volume,byId,storage,current:trayAudio.current,
    async scan(list,dt=1500){sources=list;time+=dt;await refresh();},
    async choose(id){trayAudio.choose(id);await settle();},
    async restore(list){sources=list;restoreAudioSource();await settle();}
  };
}
const original={name:'Player',app:'org.example.music',pid:30,id:'application:30:123'};
const other={...original,app:'another.player',id:'application:30:124'};
const restarted={...original,name:'New title',pid:41,id:'application:41:301'};
const second={...original,pid:50,id:'application:50:800'};

test('manual capture survives discovery errors, releases a missing stream and follows only a unique restart',async()=>{
  const m=mount();
  await m.scan([original]);
  await m.choose(original.id);
  await m.scan(new Error('temporary discovery failure'));
  await m.scan([second,original]);
  assert.deepEqual(m.captures,[original.id]);
  await m.scan([other]);
  assert.equal(m.current(),'pending');
  assert.equal(m.volume.at(-1),undefined);
  await m.scan([other,second,restarted]);
  assert.match(m.byId('source-hint').textContent,/Выберите процесс/);
  assert.deepEqual(m.captures,[original.id,'']);
  await m.scan([other,restarted]);
  assert.equal(m.current(),restarted.id);
  assert.equal(m.volume.at(-1),restarted.id);
  assert.deepEqual(m.captures,[original.id,'',restarted.id]);
  assert.deepEqual(JSON.parse(m.storage.get('tidelight.audio-source')),{app:original.app,name:original.name});
});

test('wallpaper startup never selects the first duplicate and an explicit stop cancels recovery',async()=>{
  const m=mount(original);
  await m.restore([original,second]);
  assert.deepEqual(m.captures,[]);
  await m.scan([second]);
  await m.scan([]);
  await m.choose('');
  await m.scan([restarted]);
  assert.deepEqual(m.captures,[second.id,'']);
  assert.equal(m.current(),'');
});

test('name-only restoration rejects placeholders and duplicates, and retries stalled capture with a cooldown',async()=>{
  const unnamed=mount({name:'Приложение'});
  await unnamed.restore([{id:'anonymous',name:'Приложение'}]);
  assert.deepEqual(unnamed.captures,[]);
  const m=mount({name:'Player'});
  await m.restore([original,second]);
  assert.deepEqual(m.captures,[]);
  await m.scan([original]);
  m.env.captureError='stopped';
  await m.scan([original]);
  m.env.captureError='stopped';
  await m.scan([original]);
  assert.deepEqual(m.captures,[original.id,original.id]);
  await m.scan([original],10000);
  assert.equal(m.captures.length,3);
});

test('a shared Linux cgroup alone cannot authorise capture of an unrelated process',async()=>{
  const m=mount(original);
  const neighbour={...second,matchName:true,name:'Other'};
  await m.restore([neighbour]);
  assert.deepEqual(m.captures,[]);
  await m.scan([neighbour,{...restarted,name:original.name,matchName:true}]);
  assert.deepEqual(m.captures,[restarted.id]);
});

if(process.env.TIDELIGHT_TEST_CATALOG) test('private PipeWire restart selects the verified replacement stream',async()=>{
  const env=process.env;
  const before=JSON.parse(fs.readFileSync(env.XDG_RUNTIME_DIR+'/first.json'));
  const after=JSON.parse(fs.readFileSync(env.TIDELIGHT_TEST_CATALOG));
  const old=before.find(s=>s.pid===Number(env.TIDELIGHT_OLD_PID));
  const replacement=after.find(s=>s.pid===Number(env.TIDELIGHT_TEST_PID));
  assert.ok(old && replacement);
  assert.notEqual(old.id,replacement.id);
  assert.ok(after.some(s=>s.pid===Number(env.TIDELIGHT_CONTROL_PID)));
  const m=mount();
  await m.scan(before);
  await m.choose(old.id);
  await m.scan(after.filter(s=>s.id!==replacement.id));
  assert.equal(m.current(),'pending');
  await m.scan(after);
  assert.deepEqual(m.captures,[old.id,'',replacement.id]);
  assert.equal(m.volume.at(-1),replacement.id);
});
