const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=name=>fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8');

test('controller ignores seek and volume changes after switching sessions',()=>{
  const actions=[];
  const byId=id=>({oninput(){actions.push([id,this.value]);}});
  const context={byId,trayAudio:{revision:3},appVolume:{revision:5}};
  vm.runInNewContext(script('desktop'),context);
  const key=context.popupKey();
  context.desktopAction('scrub:40:'+key);
  context.trayAudio.revision++;
  context.desktopAction('scrub:41:'+key);
  const current=context.popupKey();
  context.appVolume.revision++;
  context.desktopAction('app-volume:80:'+current);
  context.desktopAction('app-volume:60:'+context.popupKey());
  assert.deepEqual(actions,[['scrub',40],['app-volume',60]]);
});

test('popup keeps the original seek target while dragging outside and then shows the new track',async()=>{
  const calls=[],listeners={},nodes=new Map();
  function el(id){
    if(!nodes.has(id)) nodes.set(id,{
      dataset:{},append(){},classList:{add(){},remove(){}},style:{setProperty(){}},firstElementChild:{},lastElementChild:{},
      setAttribute(){},removeAttribute(){},matches:()=>id==='scrub'||id==='app-volume',
      querySelector:selector=>el(id+selector)
    });
    return nodes.get(id);
  }
  const document={documentElement:el('html'),getElementById:el,addEventListener(){}};
  const window={__TAURI__:{core:{invoke:async(...args)=>calls.push(args)}},
    addEventListener(type,fn){const prior=listeners[type];listeners[type]=e=>{prior?.(e);fn(e);};}};
  await vm.runInNewContext(script('popup'),{window,document,clearTimeout,setTimeout:fn=>fn()});
  const state={title:'One',key:'1-1',fields:[['scrub',false,false,10,120]]};
  window.paintPopup(state);
  const scrub=el('scrub');
  scrub.onpointerdown();
  document.documentElement.onpointerleave();
  assert.equal(calls.at(-1)[1].inside,true);
  scrub.value=65;
  window.paintPopup({...state,title:'Two',key:'2-1'});
  assert.equal(el('track-chipb').textContent,'One');
  scrub.onchange();
  assert.equal(calls.at(-1)[1].action,'scrub:65:1-1');
  listeners.pointerup();
  assert.equal(calls.at(-1)[1].inside,false);
  assert.equal(el('track-chipb').textContent,'Two');
  el('play-track').onclick();
  assert.equal(calls.at(-1)[1].action,'play-track::2-1');
  el('titlebar').onwheel({deltaY:-100});
  assert.equal(calls.at(-1)[1].action,'wheel:-100:2-1');
  el('app-volume').value=54;
  el('app-volume').oninput();
  assert.equal(calls.at(-1)[1].action,'app-volume:54:2-1');
  const volume=el('app-volume');
  volume.onpointerdown();
  volume.value=70;
  volume.oninput();
  const confirmed={key:'2-1',title:'Two',volume:'69%',volumeSource:'Плеер',volumeDetail:'Микшер 40%',fields:[['app-volume',false,false,69,100]]};
  window.paintPopup(confirmed);
  assert.equal(volume.value,70);
  listeners.pointerup();
  assert.equal(volume.value,69);
  assert.equal(el('volume-value').textContent,'69%');
  assert.equal(el('volume-value').dataset.source,'Плеер');
  assert.equal(el('volume-value').dataset.detail,'Микшер 40%');
  volume.onpointerdown();
  window.paintPopup(confirmed);
  volume.value=76;
  volume.oninput();
  listeners.pointerup();
  assert.equal(volume.value,76);
  await el('pin-popup').onclick();
  assert.equal(calls.at(-1)[0],'popup_pin');
  assert.equal(calls.at(-1)[1].enabled,true);
  el('track-chip').onmousedown({button:0,preventDefault(){}});
  listeners.blur();
  assert.equal(calls.at(-1)[0],'popup_drag');
  await el('pin-popup').onclick();
  assert.equal(calls.at(-1)[1].enabled,false);
  el('close-popup').onclick();
  assert.equal(calls.pop()[0],'popup_close');
  listeners.keydown({key:'Escape'});
  assert.equal(calls.pop()[0],'popup_close');
  listeners.blur();
  assert.equal(calls.pop()[0],'popup_close');
});

test('islands reject stale and missing targets for transport, mute and wheel',()=>{
  const actions=[];
  const context={
    trayAudio:{revision:1},appVolume:{revision:2},
    byId:id=>({click(){actions.push(id);}}),
    island:{dispatchEvent(e){actions.push(e.deltaY);}},
    WheelEvent:class {constructor(type,init){this.deltaY=init.deltaY;}}
  };
  vm.runInNewContext(script('desktop'),context);
  for(const suffix of ['',':1-1',':0-2',':1-2']) {
    context.desktopAction('app-mute:'+suffix);
    context.desktopAction('next-track:'+suffix);
    context.desktopAction('wheel:-100'+suffix);
  }
  context.desktopAction('wheel:NaN:1-2');
  assert.deepEqual(actions,['app-mute','next-track',-100]);
});

test('desktop and tray snapshots preserve both levels and clear the secondary reading on fallback',()=>{
  const nodes={};
  const byId=id=>nodes[id]??={
    hidden:true,dataset:{},textContent:'',firstElementChild:{},lastElementChild:{},
    querySelector:q=>byId(id+q),getAttribute:()=>''
  };
  const context={byId,selected:'app',captureError:'',trayAudio:{revision:1},appVolume:{revision:2},
    document:{documentElement:{style:{getPropertyValue:()=>''}}}};
  vm.runInNewContext(script('desktop'),context);
  const value=byId('volume-value');
  value.textContent='100%';
  value.dataset={source:'Плеер',detail:'Микшер 25%'};
  const snapshots=()=>[context.desktopState(),context.popupSnapshot()].map(s=>JSON.parse(JSON.stringify(s)));
  for(const snapshot of snapshots()) {
    assert.equal(snapshot.volume,'100%');
    assert.equal(snapshot.volumeSource,'Плеер');
    assert.equal(snapshot.volumeDetail,'Микшер 25%');
  }
  value.textContent='25%';
  value.dataset={source:'Микшер',detail:''};
  for(const snapshot of snapshots()) {
    assert.equal(snapshot.volume,'25%');
    assert.equal(snapshot.volumeSource,'Микшер');
    assert.equal(snapshot.volumeDetail,'');
  }
});
