const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../web/startup.js'),'utf8');

function session() {
  const data=new Map(), writes=[];
  let enabled=false,restores=0;
  async function launch(login=false,fail=false) {
    const elements={};
    const byId=id=>elements[id]??={
      hidden:true,open:false,showModal(){this.open=true;},close(){this.open=false;}
    };
    const start=vm.runInNewContext(source+'\nsetupStartup',{
      window:{addEventListener(){}},byId,animateUI(){},
      sceneStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
      async invoke(cmd,args){
        assert.equal(cmd,'startup');
        if(args.enabled!==null) {
          if(fail) throw Error('registration failed');
          writes.push(args.enabled);
          enabled=args.enabled;
        }
        return [enabled,login];
      }
    });
    await start(()=>restores++);
    return elements;
  }
  return {data,writes,launch,get restores(){return restores;}};
}

test('first run is opt-in and declining never modifies login items',async()=>{
  const app=session(),ui=await app.launch();
  assert.equal(ui.welcome.open,true);
  assert.equal(ui['login-first'].checked,false);
  await ui['login-continue'].onclick();
  assert.equal(ui.welcome.open,false);
  assert.equal((await app.launch()).welcome.open,false);
  assert.deepEqual(app.writes,[]);
});
test('login restores only a previously active wallpaper, and disabling stops it',async()=>{
  const app=session(),ui=await app.launch();
  ui['login-first'].checked=true;
  await ui['login-continue'].onclick();
  assert.equal(ui['login-enabled'].checked,true);
  await app.launch(true);
  app.data.set('tidelight.wallpaper','1');
  await app.launch();
  assert.equal(app.restores,0);
  const login=await app.launch(true);
  assert.equal(app.restores,1);
  assert.equal(login.welcome.open,false);
  login['login-enabled'].checked=false;
  await login['login-enabled'].onchange();
  await app.launch(true);
  assert.equal(app.restores,1);
  assert.deepEqual(app.writes,[true,false]);
});
test('registration failure leaves the checkbox off and the error visible',async()=>{
  const ui=await session().launch(false,true);
  ui['login-enabled'].checked=true;
  await ui['login-enabled'].onchange();
  assert.equal(ui['login-enabled'].checked,false);
  assert.equal(ui['login-error'].hidden,false);
  assert.equal(ui['login-enabled'].disabled,false);
});
