const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const source=['scene-shaders','shader'].map(file=>fs.readFileSync(require.resolve('../web/'+file+'.js'),'utf8')).join('\n');
const fragment=vm.runInNewContext(source+'\nfragment');
function compileShader(t,input) {
  const path=require('node:path');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tidelight-shader-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'smoke.frag');
  fs.writeFileSync(file,input);
  const check=spawnSync('glslangValidator',[file],{encoding:'utf8',timeout:10000});
  if(check.error?.code==='ENOENT' && !process.env.REQUIRE_GLSLANG) return t.skip('install glslang-tools');
  assert.equal(check.status,0,check.error?.message||check.stdout+check.stderr);
}
for(const mobile of [false,true]) {
  test('compile '+(mobile?'mobile':'desktop')+' scene shader without a GPU', t=>{
    const input='#version 100\n'+(mobile?'#define MOBILE\n':'')+fragment;
    compileShader(t,input);
  });
}

test('renderer updates the vinyl texture only on cover changes and keeps smoke blur independent',()=>{
  const uploads=[],uniforms=new Map();
  const gl=new Proxy({
    getShaderParameter:()=>true,getProgramParameter:()=>true,
    getUniformLocation:(_,name)=>name,
    texImage2D(...args){uploads.push(args.at(-1));},
    uniform1f(name,x){uniforms.set(name,x);},
    uniform4fv(name,x){uniforms.set(name,x);}
  },{get:(o,k)=>o[k]??(()=>{})});
  const canvas={getContext:()=>gl,style:{},addEventListener(){}};
  let sleeve=new Uint8Array(256*256*4);
  const cycle={mix:[0,0,1,0]};
  const draw=vm.runInNewContext(source+'\ncreateRenderer()',{
    document:{createElement:()=>canvas,body:{append(){}}},mobileBudget:null,wallLayout:null,
    innerWidth:1000,innerHeight:500,scenes:{cycle,texture:()=>sleeve},
    rhythm:{uniforms:()=>[0,0,0,0]},colorState:()=>[0,0],colorTime:0,coverActive:()=>false,
    modulation:{factor:(_,v)=>v},motion:{matches:false},tuning:{pulse:1}
  });
  const paint=()=>draw(0,Array(7).fill(0));
  paint();
  assert.equal(canvas.style.filter,'blur(0.48vmin)');
  assert.deepEqual(uploads,[null]);
  cycle.mix=[0,10,.5,1];
  paint();
  assert.equal(canvas.style.filter,'blur(0.24vmin)');
  assert.equal(uploads[1],sleeve);
  cycle.mix=[10,10,1,2];
  paint();
  assert.equal(uniforms.get('sceneMix'),cycle.mix);
  assert.equal(uniforms.get('hasSleeve'),1);
  assert.equal(canvas.style.filter,'none');
  assert.equal(uploads.length,2);
  sleeve=null;
  paint();
  assert.equal(uniforms.get('hasSleeve'),0);
});

test('compile the WebGL 2 post-processing and glass pass including desktop tiles',t=>{
  const read=name=>fs.readFileSync(require.resolve('../web/'+name+'.js'),'utf8');
  const effects=read('effects').split('const sceneEffectsGLSL=`')[1].split('`')[0];
  const shader=read('lens').split('const fragment = `')[1].split('`')[0].replace('${sceneEffectsGLSL}',effects);
  compileShader(t,shader);
});

test('panorama projects opposite edges onto the same world point without a desktop-sized texture',()=>{
  const uniforms=new Map();
  const gl=new Proxy({
    getShaderParameter:()=>true,getProgramParameter:()=>true,getUniformLocation:(_,name)=>name,
    uniform4f(name,...v){uniforms.set(name,v);}
  },{get:(o,k)=>o[k]??(()=>{})});
  const canvas={getContext:()=>gl,style:{},addEventListener(){}};
  const tile={x:0,y:0,w:1920,h:1080,width:3840,height:1080,dx:20,dy:-5};
  const draw=vm.runInNewContext(source+'\ncreateRenderer()',{
    document:{createElement:()=>canvas,body:{append(){}}},mobileBudget:null,
    wallLayout:{frame:()=>tile,idle:0},innerWidth:1920,innerHeight:1080,scenes:{cycle:{mix:[3,3,1,0]}},
    rhythm:{uniforms:()=>[0,0,0,0]},colorState:()=>[0,0],colorTime:0,coverActive:()=>false,
    modulation:{factor:(_,v)=>v},motion:{matches:false},tuning:{pulse:1}
  });
  draw(0,Array(7).fill(0));
  const left=uniforms.get('tile');
  tile.x=1920;
  draw(0,Array(7).fill(0));
  const right=uniforms.get('tile');
  assert.ok(Math.abs(left[0]+left[2]/1.03-(right[0]-right[2]/1.03))<1e-9);
  assert.equal(left[1],right[1]);
  assert.equal(canvas.width,850);
  assert.equal(canvas.height,478);
  // Physical monitor width doubles at 200% scale. The same CSS viewport
  // must then use half the blur radius, even when no scene transition ran.
  const smoke=vm.runInNewContext(source+'\ncreateRenderer()',{
    document:{createElement:()=>canvas,body:{append(){}}},mobileBudget:null,
    wallLayout:{frame:()=>tile,idle:0},innerWidth:1920,innerHeight:1080,scenes:{cycle:{mix:[0,0,1,0]}},
    rhythm:{uniforms:()=>[0,0,0,0]},colorState:()=>[0,0],colorTime:0,coverActive:()=>false,
    modulation:{factor:(_,v)=>v},motion:{matches:false},tuning:{pulse:1}
  });
  tile.blurUnit=1080;
  smoke(0,Array(7).fill(0));
  const radius=()=>parseFloat(canvas.style.filter.slice(5));
  assert.ok(Math.abs(radius()-5.184)<1e-8);
  tile.w*=2;
  tile.h*=2;
  smoke(0,Array(7).fill(0));
  assert.ok(Math.abs(radius()-2.592)<1e-8);
});
