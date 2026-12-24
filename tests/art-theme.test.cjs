const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function windowTheme(saved,secondary=false,reduced=false){
  const props=new Map(),picker={},body={dataset:{},style:{
    setProperty:(k,v)=>props.set(k,v),removeProperty:k=>props.delete(k)
  }};
  const ctx={document:{body,getElementById:()=>picker,dispatchEvent:e=>assert.equal(e.type,'covermode')},
    Event,matchMedia:q=>({matches:reduced&&q.includes('motion'),addEventListener(){}}),
    sceneStorage:{getItem:()=>saved,setItem:(k,v)=>ctx.saved=v},
    performance:{now:()=>0},cancelAnimationFrame:()=>ctx.pending=null,
    requestAnimationFrame:fn=>ctx.pending=fn};
  if(!secondary) ctx.wallpaperView=false;
  vm.runInNewContext(['cover','art-theme'].map(name=>fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8')).join('\n')+
    '\n;globalThis.make=createCoverPalette',ctx);
  return Object.assign(ctx,{props,picker,body});
}
test('interface theme is opt-in, persisted separately and resets both lens and CSS',()=>{
  const c=windowTheme('invalid');
  assert.equal(c.picker.value,'classic');
  assert.equal(c.props.size,0);
  c.picker.value='rich';
  c.picker.onchange();
  assert.equal(c.saved,'rich');
  assert.ok(c.uiTheme.tint[3]>.7);
  assert.ok(c.props.has('--art-accent'));
  c.picker.value='classic';
  c.picker.onchange();
  assert.equal(c.props.size,0);
  assert.ok(c.uiTheme.tint.every(v=>!v));
  assert.equal(c.uiTheme.snapshot,null);
});
test('cover race and mid-transition retargeting keep the latest tint, secondary windows use only colors',async()=>{
  const c=windowTheme('soft'),popup=windowTheme(null,true,true);
  let finish;
  const p=c.make(src=>src==='old'?new Promise(r=>finish=r):Array(9).fill(1));
  const old=p.load('old');
  await p.load('now');
  const goal=c.uiTheme.snapshot;
  finish(Array(9).fill(0));
  await old;
  assert.equal(c.uiTheme.snapshot,goal);
  c.pending(300);
  const halfway=c.props.get('--art-glass');
  c.uiTheme.cover(Array(9).fill(0));
  assert.equal(c.props.get('--art-glass'),halfway);
  c.pending(600);
  popup.uiTheme.receive(goal);
  popup.uiTheme.receive(c.uiTheme.snapshot);
  assert.deepEqual(popup.props,c.props);
  assert.equal(popup.pending,null);
  assert.ok(c.uiTheme.snapshot.slice(3,6).every(v=>v>=.58));
  popup.uiTheme.receive(Array(7).fill(NaN));
  assert.equal(popup.props.size,0);
});
