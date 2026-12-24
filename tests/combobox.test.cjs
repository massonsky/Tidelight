const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../web/combobox.js'),'utf8');

function mount() {
  let observer,button,focus;
  const events=[];
  class Element extends EventTarget {
    attrs=new Map();
    style={};
    dataset={};
    children=[];
    classList={add(){},remove(){}};
    setAttribute(k,v){this.attrs.set(k,String(v));}
    getAttribute(k){return this.attrs.get(k);}
    removeAttribute(k){this.attrs.delete(k);}
    append(node){this.children.push(node);}
    replaceChildren(){this.children=[];}
    closest(selector){return selector==='dialog'?dialog:null;}
    focus(){focus=this;}
    getBoundingClientRect(){return {top:100,bottom:140,left:20,width:200};}
  }
  const dialog=new Element(),menu=new Element(),select=new Element();
  Object.assign(menu,{id:'choices',scrollHeight:200,clientHeight:200,hidden:true});
  Object.assign(select,{id:'apps',labels:[],selectedIndex:0,after(node){button=node;}});
  for(const name of ['input','change']) select.addEventListener(name,()=>events.push([name,select.options[select.selectedIndex].value]));
  function list(values,notify=true) {
    select.options=values.map((value,index)=>({index,value,label:value.toUpperCase(),parentElement:select,selected:index===0}));
    select.selectedOptions=[select.options[0]];
    if(notify) observer();
  }
  list(['one','two','three'],false);
  const document=Object.assign(new Element(),{
    querySelectorAll:()=>[select],createElement:()=>new Element()
  });
  vm.runInNewContext(source,{window:new Element(),document,byId:()=>menu,
    innerHeight:600,innerWidth:800,performance,Event,transitions:new Map(),
    animateUI(){},touchApp:true,MutationObserver:class{constructor(fn){observer=fn;}observe(){}}
  });
  function key(key,extra={}) {
    let consumed=false;
    button.onkeydown({key,...extra,preventDefault(){consumed=true;},stopPropagation(){}});
    return consumed;
  }
  const active=()=>menu.children.find(row=>row.id===button.getAttribute('aria-activedescendant'))?.dataset.value;
  return {document,menu,button,select,list,key,active,events,focus:()=>focus,notify:observer};
}

test('live reordering follows the highlighted application by identity and restores focus on commit',()=>{
  const {key,active,list,events,button,menu,focus}=mount();
  key('Enter');
  key('ArrowDown');
  assert.equal(active(),'two');
  list(['three','one','two']);
  assert.equal(active(),'two');
  assert.equal(button.getAttribute('aria-expanded'),'true');
  key('Enter');
  assert.deepEqual(events,[['input','two'],['change','two']]);
  assert.equal(focus(),button);
  assert.ok(menu.hidden);
  assert.equal(button.getAttribute('aria-activedescendant'),undefined);
});

test('a vanished application never redirects Enter to another process, even before the observer runs',()=>{
  for(const notify of [false,true]) {
    const {key,list,active,events,menu}=mount();
    key('Enter');
    key('ArrowDown');
    list(['one','three'],notify);
    key('Enter');
    assert.deepEqual(events,[]);
    assert.equal(active(),undefined);
    assert.equal(menu.hidden,false);
    key('End');
    key(' ');
    assert.deepEqual(events,[['input','three'],['change','three']]);
  }
});

test('Escape, Tab, Alt+arrows, IME and asynchronous disabling leave no orphaned list',()=>{
  const {key,menu,select,notify,events,active}=mount();
  assert.equal(key('s',{code:'KeyS'}),false);
  assert.equal(key('Enter',{isComposing:true}),false);
  assert.ok(menu.hidden);
  key('ArrowDown',{altKey:true});
  assert.equal(active(),'one');
  assert.equal(key('Escape'),true);
  assert.equal(key('Escape'),false);
  key('t');
  assert.equal(active(),'two');
  assert.equal(key('Tab'),false);
  assert.ok(menu.hidden);
  key('Enter');
  key('ArrowUp',{altKey:true});
  assert.ok(menu.hidden);
  key('Enter');
  select.disabled=true;
  notify();
  assert.ok(menu.hidden);
  assert.deepEqual(events,[]);
});

test('only scrolling a container of the anchor dismisses the menu',()=>{
  const {document,key,button,menu}=mount();
  key('Enter');
  document.contains=()=>false;
  document.dispatchEvent(new Event('scroll'));
  assert.equal(menu.hidden,false);
  document.contains=node=>node===button;
  document.dispatchEvent(new Event('scroll'));
  assert.ok(menu.hidden);
});
