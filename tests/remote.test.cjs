const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');

test('phone requests confirmation, keeps token out of URLs and offers only playback and visual controls',async()=>{
  const html=read('src-tauri/src/remote.html');
  const script=html.split('<script>')[1].split('</script>')[0];
  const controls={},calls=[];
  const get=id=>controls[id]??={options:[],add(item){this.options.push(item);}};
  const buttons=[...html.matchAll(/data-act="([^"]+)"/g)].map(m=>({dataset:{act:m[1]}}));
  let poll,revision=4;
  const sandbox={AbortController,document:{getElementById:get,querySelectorAll:()=>buttons},
    crypto:{getRandomValues:b=>b.fill(180)},Option:function(text,value){this.text=text;this.value=String(value);},
    setTimeout(fn){poll=fn;return 1;},clearTimeout(){},
    fetch:async (path,options)=>{
      calls.push({path,options});
      return {json:async()=>path==='/pair'?{status:'pending',code:'005321'}:{status:path==='/stop'?'closed':path.endsWith('@4')&&revision!==4?'stale':'ready',target:revision}};
    }
  };
  vm.runInNewContext(script,sandbox);
  assert.equal(calls.length,0);
  get('pair').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(get('code').textContent,'005321');
  assert.ok(get('controls').hidden);
  await poll();
  assert.equal(get('controls').hidden,false);
  assert.equal(get('scene').options.length,13);
  assert.equal(get('overlay').options.length,12);
  assert.equal(get('color').options.length,8);
  get('color').value='0';
  get('color').onchange();
  await buttons[1].onclick();
  buttons[2].onpointerdown();
  revision=5;
  await poll();
  await buttons[2].onclick({detail:1});
  assert.match(get('status').textContent,/изменился/);
  assert.equal(get('controls').hidden,false);
  await buttons[2].onclick({detail:1});
  await get('stop').onclick();
  assert.deepEqual(calls.map(r=>r.path),['/pair','/status','/control/color:0','/control/media:play@4','/status','/control/media:next@4','/control/media:next@5','/stop']);
  assert.ok(calls.every(r=>r.options.method==='POST' && r.options.headers['X-Tidelight']==='b4'.repeat(32)));
  assert.equal(get('controls').hidden,true);
});

function phoneFixture() {
  const script=read('src-tauri/src/remote.html').split('<script>')[1].split('</script>')[0];
  const calls=[],timers=new Map(),controls={};
  const get=id=>controls[id]??={add(){}};
  const play={dataset:{act:'media:play'}};
  const sandbox={
    AbortController,document:{getElementById:get,querySelectorAll:()=>[play]},
    crypto:{getRandomValues:b=>b.fill(1)},Option:function(){},
    setTimeout(fn,delay){timers.set(fn,delay);return fn;},clearTimeout(fn){timers.delete(fn);},
    fetch:(path,{signal})=>new Promise((resolve,reject)=>{
      calls.push({path,reply:data=>resolve({json:async()=>data}),reject});
      signal.addEventListener('abort',()=>reject(Error('timeout')));
    })
  };
  vm.runInNewContext(script,sandbox);
  function advance(ms){
    const timer=[...timers].find(([,delay])=>delay===ms);
    assert.ok(timer,'No timer for '+ms);
    timers.delete(timer[0]);
    return timer[0]();
  }
  async function connect() {
    const open=get('pair').onclick();
    calls.at(-1).reply({status:'pending',code:'005321'});
    await open;
    const poll=advance(900);
    calls.at(-1).reply({status:'ready',target:4});
    await poll;
  }
  return {get,play,calls,timers,advance,connect};
}

test('a timed out command only retries status and adopts the new target',async()=>{
  const {get,play,calls,timers,advance,connect}=phoneFixture();
  await connect();
  const action=play.onclick();
  advance(5000);
  await action;
  assert.ok(get('controls').hidden);
  await play.onclick();
  assert.equal(calls.length,3);
  const retry=advance(1000);
  calls.at(-1).reply({status:'ready',target:9});
  await retry;
  assert.equal(get('controls').hidden,false);
  assert.deepEqual([...timers.values()],[2000]);
  const next=play.onclick();
  calls.at(-1).reply({status:'ready',target:9});
  await next;
  assert.deepEqual(calls.map(c=>c.path),['/pair','/status','/control/media:play@4','/status','/control/media:play@9']);
});

test('outage retries are bounded and a manual reconnect never starts another pairing',async()=>{
  const {get,calls,timers,advance,connect}=phoneFixture();
  await connect();
  for(const delay of [2000,1000,2000,4000,8000]) {
    const poll=advance(delay);
    calls.at(-1).reject(Error('offline'));
    await poll;
  }
  assert.equal(timers.size,0);
  assert.equal(get('pair').hidden,false);
  const retry=get('pair').onclick();
  assert.equal(calls.at(-1).path,'/status');
  calls.at(-1).reply({status:'closed'});
  await retry;
  assert.equal(timers.size,0);
  assert.equal(get('controls').hidden,true);
});

test('disconnect on phone cancels recovery and stale replies cannot reenable controls',async()=>{
  const {get,play,calls,timers,advance,connect}=phoneFixture();
  await connect();
  const poll=advance(2000);
  const old=calls.at(-1);
  const stop=get('stop').onclick();
  assert.equal(get('controls').hidden,true);
  calls.at(-1).reject(Error('offline'));
  await stop;
  old.reply({status:'ready',target:5});
  await poll;
  await play.onclick();
  assert.equal(calls.at(-1).path,'/stop');
  assert.equal(timers.size,0);
  assert.equal(get('stop').disabled,false);
  const retry=get('stop').onclick();
  calls.at(-1).reply({status:'closed'});
  await retry;
  assert.equal(get('stop').hidden,true);
});

test('desktop shows an address only on demand, confirms the displayed code and stops dispatch after disconnect',async()=>{
  const elements={},events={},calls=[],actions=[];
  const byId=id=>elements[id]??={value:'',dispatchEvent(){},addEventListener(k,fn){events[k]=fn;},
    replaceChildren(first){this.value=first.value;},onchange(){actions.push(this.value);}};
  let key='1-1';
  const window={trayAction:a=>actions.push(a)};
  const invoke=async(cmd,{operation,value})=>{
    assert.equal(cmd,'remote_control');
    calls.push([operation,value]);
    if(operation==='list') return ['192.168.1.2'];
    if(operation==='stop') return null;
    return {url:'http://192.168.1.2:1234/',phone:'192.168.1.3',code:operation==='start'?'039421':null,expires:59};
  };
  vm.runInNewContext(read('web/remote.js'),{byId,window,wallpaperView:false,touchApp:false,invoke,popupKey:()=>key,
    Event:function(){},Option:function(_,v){this.value=v;},setTimeout(){},clearTimeout(){}});
  assert.deepEqual(calls,[['stop','']]);
  byId('remote-options').open=true;
  await events.toggle();
  await byId('remote-toggle').onclick();
  assert.match(byId('remote-status').textContent,/039421/);
  await byId('remote-allow').onclick();
  assert.ok(byId('remote-allow').hidden);
  window.remoteAction('scene:6');
  window.remoteAction('media:mute@1');
  window.remoteAction('media:mute');
  window.remoteAction('media:next@0');
  key='2-1';
  window.remoteAction('media:next@1');
  await window.syncRemoteTarget();
  window.remoteAction('media:next@1');
  window.remoteAction('media:next@2');
  await byId('remote-toggle').onclick();
  window.remoteAction('media:next');
  assert.deepEqual(actions,['6','media:mute','media:next']);
  assert.deepEqual(calls.slice(-4),[['start','192.168.1.2'],['allow','039421'],['status',''],['stop','192.168.1.2']]);
});

test('desktop approval and stop preempt pending polls and ignore late results',async()=>{
  const elements={},events={},actions=[],timers=new Set(),calls=[];
  const byId=id=>elements[id]??={value:'',dispatchEvent(){},addEventListener(k,fn){events[k]=fn;},
    replaceChildren(first){this.value=first.value;}};
  const window={trayAction:a=>actions.push(a)};
  const waiting={url:'http://192.168.1.4:1234/',phone:'192.168.1.3',code:'012345',expires:57};
  const ready={...waiting,code:null};
  const invoke=(_,{operation,value})=>{
    if(operation==='list') return Promise.resolve(['192.168.1.4']);
    if(operation==='stop'&&!value) return Promise.resolve(null);
    return new Promise((resolve,reject)=>calls.push({operation,value,resolve,reject}));
  };
  const poll=()=>{
    assert.equal(timers.size,1);
    const [run]=timers;
    timers.delete(run);
    return run();
  };
  vm.runInNewContext(read('web/remote.js'),{byId,window,wallpaperView:false,touchApp:false,invoke,popupKey:()=>1,
    Event:function(){},Option:function(_,v){this.value=v;},setTimeout(fn){timers.add(fn);return fn;},clearTimeout(id){timers.delete(id);}});
  byId('remote-options').open=true;
  await events.toggle();
  const toggle=byId('remote-toggle'),allow=byId('remote-allow');
  const start=toggle.onclick();
  calls[0].resolve(waiting);
  await start;
  const first=poll();
  const approve=allow.onclick();
  assert.equal(calls.at(-1).operation,'allow');
  assert.equal(calls.at(-1).value,waiting.code);
  calls.at(-1).resolve(ready);
  await approve;
  calls[1].resolve(waiting);
  await first;
  assert.equal(allow.hidden,true);
  window.remoteAction('media:mute@1');
  const old=poll();
  const stop=toggle.onclick();
  assert.equal(calls.at(-1).operation,'stop');
  window.remoteAction('media:mute@1');
  calls.at(-1).reject(Error('unavailable'));
  await stop;
  assert.equal(toggle.disabled,false);
  window.remoteAction('pause:');
  const retry=toggle.onclick();
  calls.at(-1).resolve(null);
  await retry;
  calls[3].resolve(ready);
  await old;
  assert.equal(byId('remote-url').textContent,'');
  assert.equal(timers.size,0);
  assert.deepEqual(actions,['media:mute']);
});
