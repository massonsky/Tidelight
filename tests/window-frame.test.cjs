const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function setup() {
  function node() {
    const classes=new Set();
    const events={};
    return {
      style:{},dataset:{},children:[],firstChild:{style:{}},
      classList:{contains:k=>classes.has(k),toggle(k,on){if(on) classes.add(k);else classes.delete(k);},
        add:k=>classes.add(k),remove:k=>classes.delete(k)},
      setAttribute(k,v){this[k]=v;},
      addEventListener(k,fn){(events[k]??=[]).push(fn);},
      emit(k,data){return Promise.all((events[k]||[]).map(fn=>fn(data)));},
      append(n){this.children.push(n);}
    };
  }
  const nodes=new Map();
  const get=id=>{if(!nodes.has(id)) nodes.set(id,node());return nodes.get(id);};
  const document=Object.assign(node(),{body:node(),documentElement:node(),getElementById:get,createElement:node});
  const controller={full:false,max:false,changes:[],
    async isFullscreen(){return this.full;},
    async setFullscreen(next){this.changes.push(next);this.full=next;},
    async toggleMaximize(){this.max=!this.max;}
  };
  const env={window:node(),document,appWindow:controller,settings:node(),panel:node(),touchApp:false,
    sceneStorage:{getItem(){},setItem(){}},coverPalette:{colors:[]},COVER_MODE:6,
    resume(){},render(){},togglePanel(){},setTimeout(){},clearTimeout(){},
    invoke:async name=>{
      assert.equal(name,'frame_state');
      return [controller.full,controller.max];
    }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../web/chrome.js'),'utf8'),env);
  return {controller,get,env,body:document.body.classList};
}

test('maximize and fullscreen restore chrome without any resize events',async()=>{
  const {get,body}=setup();
  await get('max').onclick();
  assert.ok(body.contains('maximized'));
  assert.equal(get('max')['aria-label'],'Восстановить окно');
  await get('full').onclick();
  assert.ok(body.contains('full'));
  assert.equal(get('full')['aria-label'],'Выйти из полного экрана');
  await get('full').onclick();
  assert.ok(!body.contains('full') && body.contains('maximized'));
  await get('max').onclick();
  assert.ok(!body.contains('maximized'));
  assert.equal(get('max')['aria-label'],'Развернуть окно');
});

test('a delayed resize response cannot restore rounded corners over fullscreen',async()=>{
  const {get,body,env}=setup();
  const current=env.invoke;
  let complete;
  env.invoke=()=>new Promise(resolve=>{complete=resolve;});
  const previous=env.window.emit('resize');
  env.invoke=current;
  await get('full').onclick();
  complete([false,false]);
  await previous;
  assert.ok(body.contains('full'));
  await env.document.emit('fullscreenchange');
  assert.ok(body.contains('full'));
});

test('two quick fullscreen toggles run in order and a failed request leaves controls usable',async()=>{
  const {controller,get,body}=setup();
  const toggle=get('full').onclick;
  await Promise.all([toggle(),toggle()]);
  assert.deepEqual(controller.changes,[true,false]);
  assert.ok(!body.contains('full'));
  const set=controller.setFullscreen;
  controller.setFullscreen=async()=>{throw Error('denied');};
  await toggle();
  assert.ok(!body.contains('full'));
  assert.match(get('notice').textContent,/режим окна/);
  controller.setFullscreen=set;
  await toggle();
  assert.ok(body.contains('full'));
});

test('tray restoration and returning to a visible window recheck the native mode',async()=>{
  const {controller,body,env}=setup();
  controller.max=true;
  await env.window.emit('focus');
  assert.ok(body.contains('maximized'));
  controller.max=false;
  env.document.hidden=true;
  await env.document.emit('visibilitychange');
  assert.ok(body.contains('maximized'));
  env.document.hidden=false;
  await env.document.emit('visibilitychange');
  assert.ok(!body.contains('maximized'));
});

test('F11 in a text field suppresses browser fullscreen and ignores key repeat',async()=>{
  const {controller,body,env}=setup();
  let prevented=0;
  const key={key:'F11',target:{matches:()=>true},preventDefault(){prevented++;}};
  await env.window.emit('keydown',key);
  await env.window.emit('keydown',{...key,repeat:true});
  assert.equal(prevented,2);
  assert.ok(body.contains('full'));
  assert.deepEqual(controller.changes,[true]);
});
