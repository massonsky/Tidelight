const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../web/studio-model.js'),'utf8');
const api=vm.runInNewContext(source+'\n({createModulation,parseSceneFile,randomScene,uniqueSceneName,matchingRule,studioTargets})',
  {TextEncoder,sceneStorage:{getItem(){}}});
function scene() {
  return {name:'Лёд',mode:6,hue:.02,scene:11,overlay:10,speed:100,pulse:100,sensitivity:55,smooth:60,
    appearance:{ink:'custom',colors:['#001122','#11aacc','#ffffff'],brightness:100,opacity:65,scale:100,rotation:0},
    effects:{enabled:true,liquid:20,bloom:10,grain:3,soften:2,vignette:7,prism:2},
    glass:{mode:'adaptive',clarity:80,frost:4,bend:75,response:100},
    routes:{liquid:{source:'bass',amount:-35}}};
}
const serialize=p=>JSON.stringify({format:'tidelight',version:1,preset:p});
test('complete scenes round trip, generated presets respect slider ranges and steps',()=>{
  const p=scene();
  assert.equal(serialize(api.parseSceneFile(serialize(p))),serialize(p));
  for(let i=0;i<100;i++) api.parseSceneFile(serialize(api.randomScene(p)));
  assert.equal(serialize(p),serialize(scene()));
});
test('rejects oversized, malformed and non-visual payloads before import',()=>{
  for(const raw of ['','null','{}','🤔'.repeat(20000),serialize(scene()).replace('"version":1','"version":2'),
    serialize(scene()).replace('"liquid":{','"__proto__":{')]) assert.throws(()=>api.parseSceneFile(raw));
  for(const change of [p=>p.scene=12,p=>p.speed=123,p=>p.hue=-2,p=>p.name='\n',p=>p.track='private',
    p=>p.appearance.colors[0]='url(a)',p=>p.glass.mode='other',p=>p.effects.enabled=1,p=>p.effects.soften=25,
    p=>p.routes.liquid.amount=-110,p=>p.routes.liquid.source='constructor',p=>p.routes.unknown={source:'mid',amount:1}]) {
    const p=scene();
    change(p);
    assert.throws(()=>api.parseSceneFile(serialize(p)));
  }
});
test('duplicate imports get a unique bounded name, preserving originals',()=>{
  const name='x'.repeat(40);
  assert.equal(api.uniqueSceneName(name,[{name:name.toUpperCase()},{name:'x'.repeat(36)+' (2)'}]),'x'.repeat(36)+' (3)');
});
test('live routing clamps, wraps hue, releases to base and survives restart without signal state',()=>{
  let stored;
  const storage={setItem:(_,v)=>stored=v,getItem:()=>stored};
  const mod=api.createModulation(storage);
  mod.apply({scale:{source:'bass',amount:100},hue:{source:'voice',amount:-50},grain:{source:'beat',amount:-40}});
  const bands=[0,1,0,0,0,0,1];
  mod.advance(2,bands,{voice:1},false);
  assert.equal(mod.value('scale',100),150);
  assert.equal(mod.value('grain',10),0);
  assert.ok(Math.abs(mod.value('hue',.2)-.7)<.001);
  assert.equal(mod.value('brightness',80),80);
  const restored=api.createModulation(storage);
  assert.equal(restored.routes.scale.source,'bass');
  assert.equal(restored.value('scale',100),100);
  mod.advance(3,[],{},false);
  assert.equal(mod.value('scale',100),100);
  mod.advance(2,bands,{voice:1},true);
  assert.equal(mod.value('scale',100),100);
});
test('every routed slider matches the actual UI range',()=>{
  const html=fs.readFileSync(require.resolve('../web/index.html'),'utf8');
  for(const [id,[min,max]] of Object.entries(api.studioTargets)) {
    if(id==='hue') continue;
    const input=html.match(new RegExp('<input [^>]*id="'+id+'"[^>]*>'))[0];
    assert.ok(input.includes('min="'+min+'"')&&input.includes('max="'+max+'"'),id);
  }
});
test('metadata rules prefer exact album, then artist, then available platform genres',()=>{
  const rules=[{field:'genre',value:'jazz',name:'a'},{field:'artist',value:'Tom',name:'b'},{field:'album',value:'Дождь',name:'c'}];
  for(const metadata of [{'xesam:genre':['rock','Jazz']},{genres:['Jazz']},{'Жанр':'Jazz'},{genre:'jazz'}]) {
    const song={metadata,artist:'Tommy'};
    assert.equal(api.matchingRule(song,null,rules)?.name,'a');
    song.artist=['Ann',' tom '];
    assert.equal(api.matchingRule(song,null,rules)?.name,'b');
    assert.equal(api.matchingRule(song,{album:'ДОЖДЬ'},rules)?.name,'c');
  }
  assert.equal(api.matchingRule({artist:'Tommy'},null,rules),undefined);
});

test('studio imports from the picker, exports the snapshot, and only upgrades to a more specific rule per track',async()=>{
  const elements=new Map(),storage=new Map(),selections=[];
  const element=()=>({
    append(item){this.children.push(item);},focus(){},options:[],children:[],style:{},value:'',open:false,
    add(option){this.options.push(option);if(this.options.length===1)this.value=option.value;},
    replaceChildren(...items){this.children=items;},querySelectorAll(){return [];},
    dispatchEvent(){},setAttribute(){},addEventListener(){}
  });
  const byId=id=>{
    if(!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  };
  byId('rule-type').add({text:'Жанр',value:'genre'});
  const context={
    render(){},refreshPreset(){context.window.presetStudio.sync();},confirm:()=>true,byId,TextEncoder,TextDecoder,settings:element(),wallpaperView:false,window:{},motion:{matches:false},
    Event:class {},Option:class {constructor(text,value){Object.assign(this,{text,value});}},
    IntersectionObserver:class {disconnect(){}},document:{...element(),createElement:element},
    paintRange(){},sceneStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    genres:[],custom:[scene()],activeName:'Лёд',appearance:{current:{}},effects:{options:{}},
    selectPreset:name=>selections.push(name),persist(items,name){context.custom=items;context.activeName=name;return true;},
    snapshot:name=>({...scene(),name}),
    async invoke(name,{data}){assert.equal(name,'export_preset');context.exported=data;return {name:'test.tidelight'};}
  };
  vm.runInNewContext(source+'\n'+fs.readFileSync(require.resolve('../web/studio.js'),'utf8'),context);
  const picker=byId('route-preset');
  const choose=name=>{picker.value=name;picker.onchange();};
  const routes=()=>JSON.parse(storage.get('tidelight.routes.v1'));
  choose('Цвет в ритме');
  assert.deepEqual(routes().hue,{source:'beat',amount:25});
  assert.equal(Object.keys(routes()).length,4);
  byId('route-depth').valueAsNumber=-22;
  byId('route-depth').oninput();
  assert.equal(picker.value,'');
  byId('route-save').onclick();
  byId('route-name').value='Ночь';
  byId('route-add').onclick();
  assert.equal(picker.value,'Ночь');
  assert.equal(JSON.parse(storage.get('tidelight.reactions.v1'))[0].routes.speed.amount,-22);
  choose('Без привязок');
  assert.deepEqual(routes(),{});
  byId('route-undo').onclick();
  assert.equal(picker.value,'Ночь');
  assert.equal(routes().speed.amount,-22);
  byId('route-delete').onclick();
  assert.equal(storage.get('tidelight.reactions.v1'),'[]');
  assert.equal(routes().speed.amount,-22);
  choose('Цвет в ритме');
  assert.equal(routes().speed.amount,25);
  assert.deepEqual(selections,[]);
  const file=byId('scene-file');
  file.files=[{size:1024,arrayBuffer:async()=>Buffer.from(serialize(scene()))}];
  await file.onchange();
  assert.equal(context.custom.length,2);
  assert.equal(context.activeName,'Лёд (2)');
  await byId('scene-export').onclick();
  assert.equal(api.parseSceneFile(context.exported).name,context.activeName);
  file.files=[{size:65537}];
  await file.onchange();
  assert.equal(context.custom.length,2);
  file.files=[{size:2,arrayBuffer:async()=>Buffer.from([0xc3,0x28])}];
  await file.onchange();
  assert.equal(context.custom.length,2);
  context.window.tidelightAndroid=true;
  const load=byId('scene-import');
  let complete;
  context.invoke=command=>{
    assert.equal(command,'import_preset');
    return new Promise(resolve=>{complete=resolve;});
  };
  const cancelled=load.onclick();
  assert.equal(load.disabled,true);
  complete(null);
  await cancelled;
  assert.equal(context.custom.length,2);
  assert.equal(load.disabled,false);
  const invalid=load.onclick();
  complete(serialize({...scene(),mode:100}));
  await invalid;
  assert.equal(context.custom.length,2);
  const loaded=load.onclick();
  let received=context.exported;
  const root=process.env.TIDELIGHT_SCENE_TEST;
  if(root) {
    if(fs.existsSync(root+'/read.json')) received=fs.readFileSync(root+'/read.json','utf8');
    else fs.writeFileSync(root+'/input.json',context.exported,{flag:'wx'});
  }
  complete(received);
  await loaded;
  assert.equal(context.custom.length,3);
  assert.deepEqual({...JSON.parse(JSON.stringify(context.custom[2])),name:'Лёд'},scene());
  byId('rule-text').value='Jazz';
  byId('rule-preset').value='Лёд';
  byId('rule-add').onclick();
  const {track}=context.window.presetStudio;
  track({},null,'1');
  track({},{genre:'Jazz'},'1');
  track({},{genre:'Jazz'},'1');
  track({genre:'Jazz'},null,'2');
  assert.deepEqual(selections,['Лёд','Лёд']);
  context.settings.open=true;
  track({genre:'Jazz'},null,'3');
  assert.equal(selections.length,2);
  context.settings.open=false;
  byId('rule-type').add({text:'Альбом',value:'album'});
  byId('rule-type').value='album';
  byId('rule-text').value='Day';
  byId('rule-preset').value='Лёд (2)';
  byId('rule-add').onclick();
  track({genre:'Jazz'},null,'3');
  track({genre:'Jazz'}, {album:'Day'},'3');
  track({genre:'Jazz'},null,'3');
  track({album:'Day'},null,'3');
  assert.deepEqual(selections.slice(2),['Лёд','Лёд (2)']);
});

const {songIdentity,createTrackMemory,createRecall}=vm.runInNewContext(source+
  '\n'+fs.readFileSync(require.resolve('../web/track-memory.js'),'utf8')+
  '\n({songIdentity,createTrackMemory,createRecall})',{TextEncoder,sceneStorage:{getItem(){}},setTimeout,clearTimeout});
const song={title:'Blue',artist:['RIVER'],album:'Day',url:'https://private',id:'temporary'};
test('song keys are stable across players, exclude links and require artist and title',()=>{
  const key=songIdentity(song);
  assert.equal(songIdentity({artist:' river ',title:'BLUE',album:'Day'}),key);
  assert.doesNotMatch(key,/private|temporary/);
  assert.notEqual(songIdentity({...song,album:'Night'}),key);
  assert.equal(songIdentity({title:'Blue'}),'');
  assert.equal(songIdentity({...song,title:song.url}),'');
});
test('song memory survives restart, evicts oldest, rejects damaged data and handles storage failure',()=>{
  let data;
  const storage={getItem:()=>data,setItem:(_,next)=>data=next};
  const memory=createTrackMemory(storage);
  const value={preset:scene(),cinematic:true};
  for(let i=0;i<129;i++) memory.put(String(i),value);
  assert.equal(memory.size,128);
  assert.equal(memory.get('0'),undefined);
  const entries=JSON.parse(data);
  entries[0][1].preset.mode=9;
  data=JSON.stringify(entries);
  const loaded=createTrackMemory(storage);
  assert.equal(loaded.size,127);
  assert.equal(loaded.get('128').cinematic,true);
  storage.setItem=()=>{throw Error('quota');};
  assert.throws(()=>loaded.clear());
  assert.equal(loaded.size,127);
});
test('recall is opt-in, defers for settings, takes priority over rules and handles synchronous reentry',()=>{
  const memory=createTrackMemory({getItem(){},setItem(){}});
  let active={cinematic:false,preset:scene()},restored=0,rules=0;
  const recall=createRecall(memory,()=>active,value=>{
    restored++;
    active=JSON.parse(JSON.stringify(value));
    recall.track(song,null,'covermode');
    recall.edit();
  },()=>rules++,()=>{});
  recall.track(song,null,'a');
  recall.edit(true);
  assert.equal(memory.size,0);
  recall.enable(true);
  recall.edit();
  recall.flush();
  assert.equal(memory.size,0);
  active.cinematic=true;
  recall.edit();
  recall.track({...song,title:'Green'},null,'b');
  assert.equal(memory.size,1);
  active.cinematic=false;
  recall.track(song,null,'c',true);
  assert.equal(restored,0);
  recall.track(song,null,'c');
  recall.track(song,null,'new-session');
  assert.equal(restored,1);
  assert.equal(active.cinematic,true);
  assert.equal(rules,2);
  recall.forget();
  assert.equal(memory.size,0);
  recall.track(song,null,'c');
  assert.equal(restored,1);
});

test('native recording IDs stay local, survive missing tags and outrank corrected track numbers',()=>{
  const createTracker=vm.runInNewContext(fs.readFileSync(require.resolve('../web/track-memory.js'),'utf8')+'\ncreatePlaybackTracker');
  for(const [field,a,b] of [
    ['persistentID','9007199254740992','9007199254740993'],['id',177,178],
    ['mpris:trackid','/list/1','/list/2'],['contentItemIdentifier','item-1','item-2'],
    ['trackNumber',1,2],['xesam:trackNumber',4,5],['discNumber',1,2]
  ]) {
    const observe=createTracker();
    const row={...song,id:'player',metadata:{[field]:a}};
    const first=observe(row);
    assert.equal(first.changed,false);
    const same={...row,album:'Late',transportKey:'updated',metadata:{}};
    assert.equal(observe(same).key,first.key);
    assert.equal(observe({...row,position:0}).changed,false);
    const next={...row,metadata:{[field]:b}};
    assert.equal(observe(next).changed,true,field);
    assert.equal(observe(next).changed,false);
    assert.equal(songIdentity(row),songIdentity(next));
    assert.equal(observe({...row,id:'other'}).changed,false);
  }
  const observe=createTracker();
  observe({...song,metadata:{'mpris:trackid':'/org/mpris/MediaPlayer2/TrackList/NoTrack'}});
  assert.equal(observe({...song,metadata:{'mpris:trackid':'/one',trackNumber:1}}).changed,false);
  assert.equal(observe({...song,metadata:{'mpris:trackid':'/one',trackNumber:2}}).changed,false);
});

test('late album promotes pending and committed edits without leaving duplicate provisional entries',()=>{
  for(const immediate of [true,false]) {
    let stored;
    const storage={getItem:()=>stored,setItem:(_,value)=>{stored=value;}};
    const memory=createTrackMemory(storage);
    const active={preset:scene(),cinematic:true};
    const recall=createRecall(memory,()=>active,()=>assert.fail('manual edit overwritten'),()=>{},()=>{});
    const partial={...song,album:''};
    recall.enable(true);
    recall.track(partial,null,'1');
    active.preset.speed=185;
    recall.edit(immediate);
    recall.track(song,null,'1');
    recall.track(partial,null,'1');
    recall.flush();
    assert.equal(recall.key,songIdentity(song));
    const saved=createTrackMemory(storage);
    assert.equal(saved.size,1);
    assert.equal(saved.get(songIdentity(song)).preset.speed,185);
    assert.equal(saved.get(songIdentity(partial)),undefined);
    assert.doesNotMatch(stored,/temporary|private/);
  }
});

test('manual choices block late automation without enabling song memory',()=>{
  const memory=createTrackMemory({getItem(){},setItem(){assert.fail('unexpected write');}});
  const active={preset:scene(),cinematic:false};
  const applied=[];
  const recall=createRecall(memory,()=>active,()=>{},(track,extra)=>{if(extra) applied.push(extra.genre);},()=>{});
  recall.track({...song,album:''},null,'1');
  active.cinematic=true;
  recall.edit();
  recall.track(song,{genre:'Jazz'},'1');
  assert.deepEqual(applied,[]);
  recall.track(song,{genre:'Rock'},'2');
  assert.deepEqual(applied,['Rock']);
  assert.equal(memory.size,0);
});

test('a late exact match wins until editing starts, and forgetting prevents resurrection',()=>{
  const memory=createTrackMemory({getItem(){},setItem(){}});
  const saved={preset:scene(),cinematic:true};
  memory.put(songIdentity(song),saved);
  const partial={...song,album:null};
  let restores=0;
  const recall=createRecall(memory,()=>saved,()=>restores++,()=>{},()=>{});
  recall.enable(true);
  recall.track(partial,null,'1');
  recall.track(song,null,'1',true);
  assert.equal(restores,0);
  recall.track(song,null,'1');
  recall.track(partial,null,'1');
  recall.track(song,null,'1');
  assert.equal(restores,1);
  recall.forget();
  recall.track(partial,null,'1');
  recall.track(song,null,'1');
  assert.equal(memory.size,0);
});

test('quota failure during album promotion keeps the original entry and reports failure',()=>{
  let quota=false,error='';
  const memory=createTrackMemory({getItem(){},setItem(){if(quota) throw Error('quota');}});
  const active={preset:scene(),cinematic:false};
  const recall=createRecall(memory,()=>active,()=>{},()=>{},message=>{error=message;});
  const partial={...song,album:''};
  recall.enable(true);
  recall.track(partial,null,'one');
  recall.edit(true);
  quota=true;
  recall.track(song,null,'one');
  assert.match(error,/Не удалось/);
  assert.equal(memory.size,1);
  assert.equal(memory.get(songIdentity(partial)).preset.name,'Лёд');
  assert.equal(memory.get(songIdentity(song)),undefined);
});

test('a previously saved albumless scene is retained when an album is learned',()=>{
  const memory=createTrackMemory({getItem(){},setItem(){}});
  const partial={...song,album:''};
  const active={preset:scene(),cinematic:false};
  memory.put(songIdentity(partial),active);
  const recall=createRecall(memory,()=>active,()=>{},()=>{},()=>{});
  recall.enable(true);
  recall.track(partial,null,'one');
  active.preset.speed=155;
  recall.edit();
  recall.track(song,null,'one');
  assert.equal(memory.size,2);
  assert.equal(memory.get(songIdentity(partial)).preset.speed,100);
  assert.equal(memory.get(songIdentity(song)).preset.speed,155);
});
