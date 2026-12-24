const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../web/tray.js'),'utf8');

function setup(){
  const requests=[],actions=[],window={};
  const options=names=>names.map((text,i)=>({text,value:String(i)}));
  const overlay={options:options(['Выкл.','Волна']),onchange(){ctx.equalizer.style=Number(this.value);}};
  const name='Jazz: "A & B"';
  const ctx={
    window,wallpaperView:false,queueMicrotask,
    invoke:async(_,data)=>requests.push(data),byId:()=>overlay,paused:false,
    activeName:'',picker:{options:[{value:'',text:'Свои настройки'},{value:name,text:name}]},
    custom:[{name}],genres:[],selectPreset:n=>ctx.activeName=n,
    modes:[['Океан'],['В такт']],mode:0,chooseMode:n=>ctx.mode=n,
    equalizer:{style:0},togglePause:()=>ctx.paused=!ctx.paused,
    trayAudio:{choices:()=>[['','Без звука']],current:()=>'',choose:id=>actions.push(id)},
    refresh:()=>actions.push('refresh'),refreshPreset(){}
  };
  vm.runInNewContext(source,ctx);
  return {window,requests,actions,ctx,name};
}

test('tray forwards exact names and IDs and syncs the selected settings',async()=>{
  const {window,requests,actions,name}=setup();
  await Promise.resolve();
  assert.equal(requests[0].groups[0][1].length,1);
  for(const id of ['preset:'+name,'source:app:23','overlay:1','color:1','pause:','source:','refresh:'])
    window.trayAction(id);
  await Promise.resolve();
  assert.deepEqual(actions,['refresh','app:23','','refresh']);
  assert.equal(requests.at(-1).paused,true);
  assert.deepEqual(Array.from(requests.at(-1).groups,g=>g[2]),[name,'','1','1']);
});

test('tray coalesces changes and rechecks an already selected menu item',async()=>{
  const {window,requests,ctx}=setup();
  await Promise.resolve();
  window.syncTray();
  await Promise.resolve();
  assert.equal(requests.length,1);
  ctx.mode=1;
  window.syncTray();window.syncTray();
  await Promise.resolve();
  assert.equal(requests.length,2);
  window.trayAction('color:1');
  await Promise.resolve();
  assert.equal(requests.length,3);
  assert.equal(requests.at(-1).groups[3][2],'1');
});

test('native tray routing preserves the original media target through dispatch',()=>{
  const {window}=setup();
  const received=[];
  window.trayPlayerAction=(...args)=>received.push(args);
  window.trayAction('media:next','42-4-1-0');
  window.trayAction('wheel:-120','43-5-0-1');
  window.trayAction('media:play');
  assert.deepEqual(received,[
    ['media','next','42-4-1-0'],['wheel','-120','43-5-0-1'],['media','play',undefined]
  ]);
});
