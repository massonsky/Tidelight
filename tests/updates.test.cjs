const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const setup=vm.runInNewContext(fs.readFileSync(require.resolve('../web/updates.js'),'utf8')+
  '\n;setupUpdates',{wallpaperView:true});
test('unsigned build skips checks, opted-in startup only checks, installation requires the displayed version',async()=>{
  const elements={},calls=[];
  const get=id=>elements[id]??={hidden:true};
  let enabled=false;
  async function invoke(name,args){
    if(name==='update_enabled') return enabled;
    calls.push(args.install);
    if(args.install) throw Error('signature');
    return '0.2.0';
  }
  const store={getItem:()=>'1'};
  await setup(invoke,store,get);
  assert.equal(calls.length,0);
  enabled=true;
  await setup(invoke,store,get);
  assert.deepEqual(calls,[null]);
  assert.equal(get('update-install').hidden,false);
  await get('update-install').onclick();
  assert.deepEqual(calls,[null,'0.2.0']);
  assert.match(get('update-status').textContent,/signature/);
  assert.equal(get('update-check').disabled,false);
});

test('a failed refresh withdraws the previous installation offer until a new check succeeds',async()=>{
  const elements={},calls=[];
  const get=id=>elements[id]??={hidden:true};
  let online=true;
  async function invoke(name,args) {
    if(name==='update_enabled') return true;
    calls.push(args.install);
    if(!online) throw Error('offline');
    return '0.2.0';
  }
  await setup(invoke,{getItem:()=>'1'},get);
  const install=get('update-install'),check=get('update-check');
  assert.equal(install.hidden,false);
  online=false;
  const refresh=check.onclick();
  assert.equal(install.hidden,true);
  await refresh;
  await install.onclick();
  assert.deepEqual(calls,[null,null]);
  assert.equal(install.hidden,true);
  assert.match(get('update-status').textContent,/offline/);
  online=true;
  await check.onclick();
  assert.equal(install.hidden,false);
});
