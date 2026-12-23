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
      append(){},classList:{add(){},remove(){}},style:{setProperty(){}},firstElementChild:{},lastElementChild:{},
      setAttribute(){},removeAttribute(){},matches:()=>id==='scrub'||id==='app-volume',
      querySelector:selector=>el(id+selector)
    });
    return nodes.get(id);
  }
  const document={documentElement:el('html'),getElementById:el,addEventListener(){}};
  const window={__TAURI__:{core:{invoke:async(...args)=>calls.push(args)}},
    addEventListener:(type,fn)=>listeners[type]=fn};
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
  assert.equal(calls.at(-1)[1].action,'play-track');
  el('app-volume').value=54;
  el('app-volume').oninput();
  assert.equal(calls.at(-1)[1].action,'app-volume:54:2-1');
  el('close-popup').onclick();
  assert.equal(calls.pop()[0],'popup_close');
  listeners.keydown({key:'Escape'});
  assert.equal(calls.pop()[0],'popup_close');
  listeners.blur();
  assert.equal(calls.pop()[0],'popup_close');
});
