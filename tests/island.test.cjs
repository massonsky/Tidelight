const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function setup() {
  const handlers={},storage=new Map(),pending={};
  const nodes=new Map();
  const byId=id=>{
    if(!nodes.has(id)) {
      const classes=new Set();
      nodes.set(id,{
        dataset:{},classList:{add:key=>classes.add(key),remove:key=>classes.delete(key),
          contains:key=>classes.has(key),toggle(key){if(classes.delete(key))return false;classes.add(key);return true;}},
        style:{setProperty(key,v){this[key]=v;},removeProperty(key){delete this[key];}},
        addEventListener:(name,fn)=>handlers[name]=fn,
        getBoundingClientRect:()=>({left:10,width:200}),offsetLeft:20,max:'180'
      });
    }
    return nodes.get(id);
  };
  const window=byId('window'),island=byId('titlebar');
  const env={window,document:{body:byId('body')},island,wallpaperView:false,byId,
    sceneStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    settings:{},panel:{},setTimeout(fn){return fn;},clearTimeout(){},animateUI(){},
    readCover:src=>new Promise(resolve=>pending[src]=resolve),concealHud(){},revealHud(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../web/island.js'),'utf8'),env);
  return {ui:window.islandUI,island,handlers,byId,pending,storage};
}

test('hover preview leaves playback alone, U hides and restores the HUD',()=>{
  const {handlers,byId}=setup();
  handlers.pointermove({clientX:110});
  assert.equal(byId('seek-preview').textContent,'1:30');
  assert.equal(byId('scrub').value,undefined);
  handlers.pointerleave();
  assert.equal(byId('seek-preview').hidden,true);
  handlers.keydown({code:'KeyU'});
  assert.ok(byId('body').classList.contains('hud-hidden'));
  handlers.keydown({code:'KeyU'});
  assert.ok(!byId('body').classList.contains('hud-hidden'));
});

test('late cover colors never overwrite the new track glow',async()=>{
  const {ui,island,pending}=setup();
  const first=ui.art({src:'a'}),second=ui.art({src:'b'});
  pending.b([0,0,0,1,0,0]);
  await second;
  pending.a([0,0,0,0,0,1]);
  await first;
  assert.equal(island.style['--glow'],'rgba(255,0,0,.58)');
  ui.track({},'a');
  assert.ok(!island.classList.contains('track-alert'));
  ui.track({},'b');
  assert.ok(island.classList.contains('track-alert'));
  ui.track(null,'');
  assert.ok(!island.classList.contains('track-alert'));
});
