const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../web/lighting.js'),'utf8');
const {stripColors}=vm.runInNewContext(source+'\n({stripColors})',{wallpaperView:true});

test('perimeter follows strip origin, physical direction, brightness and smoothing',()=>{
  const data=[];
  for(let y=0;y<20;y++) for(let x=0;x<20;x++) {
    data.push(y<4?200:0,x>15?180:0,y>15?120:0,255);
  }
  const read=(corner,reverse,gain,previous=null)=>Array.from(stripColors(data,20,20,4,'edges',corner,reverse,gain,previous,.5),Math.round);
  const forward=read(0,false,1);
  assert.deepEqual(forward,[200,0,0,0,180,0,0,0,120,0,0,0]);
  assert.deepEqual(read(1,false,1),[...forward.slice(3),...forward.slice(0,3)]);
  assert.deepEqual(read(0,true,.5),[0,0,0,0,0,60,0,90,0,100,0,0]);
  assert.deepEqual(read(0,false,0,forward),forward.map(()=>0));
});
test('whole scene average repeats exactly once per LED within the WLED limit',()=>{
  const pixels=[0,0,255,255,255,0,0,255];
  const rgb=stripColors(pixels,2,1,490,'wash',2,true,1,null,1).map(Math.round);
  assert.equal(rgb.length,1470);
  assert.deepEqual([...rgb.slice(-3)],[128,0,128]);
});
test('saved settings do not trigger transmission, and pause or hidden windows skip readback',async()=>{
  let now=100,session=0;
  const events=[],els={};
  const byId=id=>els[id]??={value:'0',valueAsNumber:50,checked:false,addEventListener(){},dispatchEvent(){}};
  const window={};
  Object.assign(byId('smoke-scene'),{width:1030,height:515,
    getBoundingClientRect:()=>({left:-19.2,top:-10.8,width:1318.4,height:741.6})});
  const post={};
  const ctx={
    drawImage(o,...args){
      if(o===byId('smoke-scene')) assert.deepEqual(args.map(Math.round),[15,8,1000,500,0,0,64,36]);
      if(o===byId('equalizer')) assert.equal(this.filter,'brightness(150%)');
      if(o===post) assert.deepEqual(args,[0,0,64,36]);
      events.push(o);
    },
    getImageData(){return {data:new Uint8ClampedArray(64*36*4).fill(events.at(-1)===post?180:100)};}
  };
  const document={hidden:false,createElement:()=>({getContext:()=>ctx})};
  const sandbox={window,document,byId,appearance:{live:{brightness:150}},wallpaperView:false,touchApp:false,
    sceneStorage:{getItem:()=>JSON.stringify({ip:'192.168.4.7',count:'60',gain:'50',mode:'edges',corner:'0'}),setItem(){}},
    innerWidth:1280,innerHeight:720,paintRange(){},Event:function(){},performance:{now:()=>now},
    paused:false,motion:{matches:false},async invoke(name,payload){events.push([name,payload]);if(name==='lighting_connect') return ++session;}};
  vm.runInNewContext(source,sandbox);
  await window.sampleLighting();
  assert.deepEqual(events,[]);
  await byId('light-toggle').onclick();
  assert.equal(events[0][1].address,'192.168.4.7');
  await window.sampleLighting();
  assert.equal(events[1],byId('smoke-scene'));
  assert.equal(events[2],byId('equalizer'));
  assert.equal(ctx.filter,'none');
  assert.equal(events[3][0],'lighting_frame');
  assert.equal(events[3][1].rgb.length,180);
  assert.equal(events[3][1].id,1);
  now+=10;
  await window.sampleLighting();
  now+=100;
  sandbox.paused=true;
  await window.sampleLighting();
  sandbox.paused=false;
  document.hidden=true;
  await window.sampleLighting();
  assert.equal(events.length,4);
  await byId('light-toggle').onclick();
  assert.equal(events[4][1].address,null);
  document.hidden=false;
  await byId('light-toggle').onclick();
  const invoke=sandbox.invoke;
  let fail;
  sandbox.invoke=(name,payload)=>name==='lighting_frame'
    ?new Promise((_,reject)=>{fail=reject;}):invoke(name,payload);
  const old=window.sampleLighting();
  await byId('light-toggle').onclick();
  await byId('light-toggle').onclick();
  sandbox.invoke=invoke;
  await window.sampleLighting();
  assert.equal(events.at(-1)[1].id,5);
  fail(Error('late'));
  await old;
  assert.equal(events.at(-1)[0],'lighting_frame');
  for(let i=0;i<14;i++) {
    now+=70;
    await window.sampleLighting();
  }
  assert.match(byId('light-stats').textContent,/мс.кадр/);
  assert.equal(events.at(-1)[1].id,5);
  const before=events.length;
  now+=2000;
  await window.sampleLighting(post);
  assert.equal(events[before],post);
  assert.equal(events.at(-1)[0],'lighting_frame');
  assert.ok(events.at(-1)[1].rgb.every(value=>value===90));
  await window.sampleLighting(post);
  now+=100;
  sandbox.paused=true;
  await window.sampleLighting(post);
  assert.equal(events.length,before+2);
});

test('portrait strips follow the viewport ratio even when the sample texture is capped',()=>{
  const data=[];
  for(let y=0;y<96;y++) for(let x=0;x<64;x++) {
    data.push(y<5?255:0,x>58?255:0,y>=91?255:0,255);
  }
  const strip=stripColors(data,64,96,40,'edges',0,false,1,null,1,360,1080);
  const at=i=>Array.from(strip.slice(i*3,i*3+3));
  assert.equal(at(4)[0],255);
  assert.equal(at(5)[1],255);
  assert.deepEqual(at(22),[0,0,255]);
  assert.deepEqual(at(34),[0,0,0]);
});

test('smoothing reaches black without quantization stalls and zero brightness is immediate',()=>{
  const black=[0,0,0,255];
  let previous=[255,80,1];
  for(let i=0;i<20;i++) previous=stripColors(black,1,1,1,'wash',0,false,1,previous,.4);
  assert.deepEqual(Array.from(previous,Math.round),[0,0,0]);
  assert.deepEqual(Array.from(stripColors(black,1,1,1,'wash',0,false,0,[255,255,255],.1)),[0,0,0]);
});

if(process.env.TIDELIGHT_STRIP_FRAMES) test('sample the offscreen landscape and portrait atlas for UDP loopback',()=>{
  const atlas=fs.readFileSync(process.env.TIDELIGHT_SCENE_ATLAS);
  const bytes=400*200*4,frames=[];
  assert.equal(atlas.length,24*bytes);
  for(let i=0;i<24;i++) {
    const pixels=atlas.subarray(i*bytes,(i+1)*bytes);
    const [w,h]=i%2?[200,400]:[400,200];
    const rgb=stripColors(pixels,w,h,490,'edges',i%4,i%2===1,.65,null,1);
    assert.ok(rgb.every(n=>Number.isFinite(n)&&n>=0&&n<=166));
    const frame=Buffer.from(rgb.map(Math.round));
    assert.ok(frame.some(n=>n>0));
    assert.ok(!frames.some(other=>other.equals(frame)));
    frames.push(frame);
  }
  fs.writeFileSync(process.env.TIDELIGHT_STRIP_FRAMES,Buffer.concat(frames));
});

test('lens shares one fresh scene after effects and before HUD glass',()=>{
  let pass,visible=true;
  const events=[];
  const gl=new Proxy({
    getShaderParameter:()=>true,getProgramParameter:()=>true,getUniformLocation:(_,key)=>key,
    uniform1i(name,value){if(name==='passKind') pass=value;},
    drawArrays(){events.push('pass'+pass);}
  },{get:(target,key)=>target[key]??(()=>{})});
  const layer={setAttribute(){},addEventListener(){},getContext:()=>gl};
  const surface={id:'notice',getBoundingClientRect:()=>({left:0,top:0,x:0,y:0,width:20,height:20,right:20,bottom:20})};
  const document={
    body:{dataset:{},classList:{toggle(){},contains:()=>false,remove(){}},append(){}},
    documentElement:{style:{setProperty(){}}},getElementById:()=>({}),
    createElement:()=>layer,querySelectorAll:q=>q.includes('#hud')?[surface]:[],addEventListener(){}
  };
  const effects={active:true,available(){},uniforms(){}};
  const window={addEventListener(){},lyricOverlay:{contrast(frame){events.push(['lyrics',frame]);}},
    sampleLighting(frame){events.push(['lights',frame]);}};
  const env={document,window,effects,sceneEffectsGLSL:'',MutationObserver:class{observe(){}},sceneStorage:{getItem:()=>null,setItem(){}},
    getComputedStyle:()=>({display:visible?'block':'none',opacity:'1',visibility:'visible',borderTopLeftRadius:'5px'}),
    performance:{now:()=>100},matchMedia:()=>({matches:false}),appearance:{live:{brightness:100}},
    mobileBudget:null,devicePixelRatio:1,innerWidth:800,innerHeight:450,modulation:{value:()=>1},paused:false};
  const lens=vm.runInNewContext(fs.readFileSync(require.resolve('../web/lens.js'),'utf8')+'\nlens',env);
  const read=frame=>[['lyrics',frame],['lights',frame]];
  lens.paint(true);
  assert.deepEqual(events.splice(0),['pass1',...read(layer),'pass2']);
  env.paused=true;
  lens.paint();
  assert.deepEqual(events.splice(0),['pass1','pass2']);
  env.paused=false;
  visible=false;
  lens.paint(true);
  assert.deepEqual(events.splice(0),['pass1',...read(layer)]);
  effects.active=false;
  lens.paint(true);
  assert.deepEqual(events.splice(0),read(null));
  visible=true;
  lens.paint(true);
  assert.deepEqual(events.splice(0),['pass0',...read(null)]);
});
