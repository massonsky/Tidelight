const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../web/lrc.js'),'utf8');
const {parseLrc,cueIndex,lyricTime}=vm.runInNewContext(source+'\n({parseLrc,cueIndex,lyricTime})');

test('LRC expands repeats, applies global offsets, sorts and retains instrumental gaps',()=>{
  const lines=parseLrc('\uFEFF[ar:metadata]\r\n[00:09.1][01:11.201]B\n[00:02.03]A\n[00:04]\n[offset:+30]');
  assert.deepEqual(Array.from(lines,x=>x.at),[2000,3970,9070,71171]);
  assert.equal(cueIndex(lines,1999),-1);
  assert.equal(cueIndex(lines,9070),2);
  assert.equal(lines[cueIndex(lines,4500)].words.length,0);
  assert.equal(cueIndex(lines,2010),0);
  assert.equal(parseLrc('[offset:-120]\n[00:00]x')[0].at,120);
});
test('enhanced timestamps retain punctuation, whitespace and end markers',()=>{
  const lines=parseLrc('[00:01][00:09]<00:01.25>A, <00:02.00>B<00:02.90>');
  assert.equal(lines[0].words.map(w=>w.text).join(''),'A, B');
  assert.deepEqual(Array.from(lines[1].words,w=>w.at),[9250,10000,10900]);
  assert.equal(cueIndex(lines[1].words,10002),1);
  assert.equal(cueIndex(lines[1].words,9200),-1);
});
test('malformed or excessive input cannot create unbounded DOM nodes',()=>{
  for(const data of ['[ar:ABC]','[00:98]A','[00:01]','[00:00]'.repeat(10001)+'X','[00:01]'+'X'.repeat(4097)])
    assert.throws(()=>parseLrc(data));
});
test('interpolate session samples at playback rate and respect pause, seek, stale position and end',()=>{
  const track={position:16,duration:20,playing:true,rate:1.5};
  assert.equal(lyricTime(track,1000,1200),16300);
  track.playing=false;
  assert.equal(lyricTime(track,1000,2000),16000);
  track.position=5;
  assert.equal(lyricTime(track,2000,2000),5000);
  track.playing=true;
  assert.equal(lyricTime(track,2000,16000),9500);
  track.position=20;
  assert.equal(lyricTime(track,2000,2000),null);
  assert.equal(lyricTime(null,0,0),null);
});

function setupOverlay(invoke){
  const nodes=new Map();
  const values={'lyric-mode':'karaoke','lyric-place':'bottom','lyric-font':'system','lyric-offset':'0','lyric-size':'100'};
  const make=id=>{
    const active=new Set();
    return {id,children:[],value:values[id],dataset:{},style:{setProperty(){}},
      classList:{toggle(key,flag){if(flag) active.add(key);else active.delete(key);},contains:key=>active.has(key)},
      previousElementSibling:{},get valueAsNumber(){return Number(this.value);},
      replaceChildren(){this.children=[];},append(el){this.children.push(el);}};
  };
  const byId=id=>{
    if(!nodes.has(id)) nodes.set(id,make(id));
    return nodes.get(id);
  };
  const window={tidelightAndroid:!!invoke},clock={now:0,timer:null};
  const env={window,invoke,TextDecoder,wallpaperView:false,byId,motion:{matches:true},document:{addEventListener(){},createElement:make},
    setTimeout(fn,delay){return clock.timer={fn,delay};},clearTimeout(id){if(clock.timer===id) clock.timer=null;},
    paintRange(){},performance:{now:()=>clock.now},sceneStorage:{getItem:()=>null,setItem(){}}};
  vm.runInNewContext(source+'\n'+fs.readFileSync(require.resolve('../web/lyrics.js'),'utf8'),env);
  const file=byId('lyric-file');
  file.click=()=>{};
  const load=text=>{
    byId('lyric-load').onclick();
    file.files=[{name:'local.lrc',size:100,arrayBuffer:async()=>new TextEncoder().encode(await text())}];
    return file.onchange();
  };
  return {byId,load,...window.lyricOverlay,clock,env};
}
function contrastFixture() {
  const app=setupOverlay(),{env,byId}=app;
  const root=byId('lyrics'),calls=[];
  root.getBoundingClientRect=()=>({left:100,top:50,width:300,height:100});
  const layers=['smoke-scene','equalizer','lens-layer'].map(id=>{
    const canvas=byId(id);
    canvas.width=1200;
    canvas.height=600;
    canvas.getBoundingClientRect=()=>({left:0,top:0,width:600,height:300});
    return canvas;
  });
  layers[0].getBoundingClientRect=()=>({left:-100,top:-50,width:800,height:400});
  layers[1].hidden=true;
  env.appearance={live:{brightness:150}};
  const ctx={
    filter:'none',light:0,
    drawImage(canvas,...rect) {calls.push([canvas.id,this.filter,...rect]);},
    getImageData(x,y,w,h) {
      const data=new Uint8ClampedArray(w*h*4);
      data.fill(255,0,this.light*4);
      return {data};
    }
  };
  const create=env.document.createElement;
  env.document.createElement=tag=>tag==='canvas'?{getContext:()=>ctx}:create(tag);
  return {...app,root,calls,layers,ctx};
}
test('lyrics sample the displayed crop, include the equalizer and use only the final layer with effects',async()=>{
  const {sync,load,contrast,clock,env,calls,layers,root,ctx}=contrastFixture();
  sync({id:'P',position:1});
  contrast();
  assert.equal(calls.length,0);
  await load(async()=>'[00:00]A');
  layers[1].hidden=false;
  contrast();
  assert.deepEqual(calls,[
    ['smoke-scene','none',300,150,450,150,0,0,48,12],
    ['equalizer','brightness(150%)',200,100,600,200,0,0,48,12]
  ]);
  assert.equal(ctx.filter,'none');
  assert.ok(!root.classList.contains('shield'));
  clock.now=599;
  contrast();
  assert.equal(calls.length,2);
  clock.now=600;
  ctx.light=576;
  contrast(layers[2]);
  assert.deepEqual(calls.slice(2),[['lens-layer','none',200,100,600,200,0,0,48,12]]);
  assert.ok(root.classList.contains('bright'));
  assert.ok(!root.classList.contains('shield'));
  env.document.hidden=true;
  clock.now=1200;
  contrast();
  assert.equal(calls.length,3);
});
test('mixed backgrounds preserve polarity, protect edge text and recover after failed readback',async()=>{
  const {sync,load,contrast,clock,ctx,root}=contrastFixture();
  sync({id:'A',position:1});
  await load(async()=>'[00:00]A');
  const sample=(pixels,bright,shield)=>{
    clock.now+=601;
    ctx.light=pixels;
    contrast();
    assert.equal(root.classList.contains('bright'),bright);
    assert.equal(root.classList.contains('shield'),shield);
  };
  sample(1,false,true);
  sample(288,false,true);
  sample(575,true,true);
  sample(288,true,true);
  sample(0,false,false);
  const read=ctx.getImageData;
  ctx.getImageData=()=>{throw Error('Lost context');};
  sample(0,false,true);
  ctx.getImageData=read;
  sample(576,true,false);
});
test('desktop rejects a stale picker, oversized files and invalid UTF-8 before replacing lyrics',async()=>{
  const {byId,sync,load}=setupOverlay();
  const button=byId('lyric-load'),file=byId('lyric-file');
  const choose=(size,arrayBuffer)=>{file.files=[{size,arrayBuffer}];return file.onchange();};
  sync({id:'A',position:1});
  await button.onclick();
  sync({id:'B',position:1});
  let reads=0;
  await choose(10,()=>{reads++;});
  await load(async()=>'[00:00]B');
  await button.onclick();
  await choose(524289,()=>{reads++;});
  assert.equal(reads,0);
  assert.match(byId('lyric-status').textContent,/512/);
  await button.onclick();
  await choose(10,()=>Uint8Array.from([...Buffer.from('[00:00]'),255]));
  assert.match(byId('lyric-status').textContent,/UTF-8/);
  assert.equal(byId('lyric-line').children[0].textContent,'B');
});
if(process.env.TIDELIGHT_SCENE_ATLAS) {
  test('scene atlas keeps karaoke ink legible across both orientations and all three placements',async()=>{
    const atlas=fs.readFileSync(process.env.TIDELIGHT_SCENE_ATLAS);
    assert.equal(atlas.length,24*400*200*4);
    // Keep the color model tied to the default stylesheet.
    const css=fs.readFileSync(require.resolve('../web/lyrics.css'),'utf8').split('@media')[0];
    assert.match(css,/#lyrics \{[^}]*color:white;[^}]*--highlight:#a3ffe5;--shade:#000c/);
    assert.match(css,/#lyrics\.bright \{color:#071e25;--highlight:#00465a;--shade:#fffd/);
    assert.match(css,/#lyrics\.shield::before \{[^}]*background:var\(--shade\);\s*opacity:\.8;/);
    assert.match(css,/span:not\(\.sung,\.singing\) \{opacity:\.55\}/);
    assert.match(css,/#lyrics\.shield[^}]+span:not\(\.sung,\.singing\) \{opacity:\.84\}/);
    const {ctx,root,clock,contrast,sync,load}=contrastFixture();
    sync({id:'test',position:1});
    await load(async()=>'[00:00]A<00:02>B\n[00:03]C');
    const linear=Array.from({length:256},(_,n)=>n<=10?n/3294.6:((n/255+.055)/1.055)**2.4);
    const light=([r,g,b])=>.05+.2126*linear[r]+.7152*linear[g]+.0722*linear[b];
    const blend=(a,b,t)=>a.map((v,i)=>Math.round(v*(1-t)+b[i]*t));
    let worst=Infinity,shields=0,regions=0;
    for(let frame=0;frame<24;frame++) {
      const [w,h]=frame%2?[200,400]:[400,200];
      for(const y of [.26,.5,.74]) {
        // Simulate a nearest-sampled crop, then score every original pixel
        // under two centered lines. Ignore the shadow and radial gradient.
        const width=w*.6,height=h*.2;
        const pixel=(i,j)=>{
          const p=(frame*w*h+(h*y-height/2+j)*w+w*.2+i)*4;
          return [atlas[p],atlas[p+1],atlas[p+2]];
        };
        ctx.getImageData=(x,y,cols,rows)=>{
          const data=new Uint8ClampedArray(cols*rows*4);
          for(let j=0;j<rows;j++) for(let i=0;i<cols;i++)
            data.set(pixel(Math.floor((i+.5)*width/cols),Math.floor((j+.5)*height/rows)),(j*cols+i)*4);
          return {data};
        };
        clock.now+=650;
        contrast();
        const bright=root.classList.contains('bright'),shield=root.classList.contains('shield');
        const ink=bright?[7,30,37]:[255,255,255],accent=bright?[0,70,90]:[163,255,229];
        let low=0;
        for(let j=0;j<height;j++) for(let i=0;i<width;i++) {
          let bg=pixel(i,j);
          if(shield) bg=blend(bg,bright?[255,255,255]:[0,0,0],(bright?13/15:12/15)*.8);
          const dim=blend(bg,ink,shield ? .84 : .55);
          const base=light(bg);
          const ratio=fg=>Math.max(base/light(fg),light(fg)/base);
          if(Math.min(ratio(dim),ratio(accent),ratio(ink))<3) low++;
        }
        worst=Math.min(worst,1-low/(width*height));
        shields+=Number(shield);
        regions++;
      }
    }
    console.log({regions,shields,worst});
    assert.ok(worst>=.99);
  });
}
if(process.env.TIDELIGHT_LRC_DOCUMENT) {
  test('Android LRC stream retains Unicode and timestamps across short reads',async()=>{
    const text=fs.readFileSync(process.env.TIDELIGHT_LRC_DOCUMENT,'utf8');
    assert.ok(text.startsWith('[00:00]'));
    const {byId,sync}=setupOverlay(async()=>text);
    sync({id:'test',position:1});
    await byId('lyric-load').onclick();
    const words=byId('lyric-line').children;
    assert.equal(words[0].textContent,'Тест ');
    assert.equal(words[1].textContent,'🎧');
    assert.ok(words[1].classList.contains('singing'));
    assert.equal(byId('lyric-next').textContent,'B');
  });
}
test('Android native LRC picker preserves loaded lyrics on cancellation and rejects late results',async()=>{
  let complete;
  const calls=[];
  const {byId,sync}=setupOverlay(name=>{
    calls.push(name);
    return new Promise(resolve=>{complete=resolve;});
  });
  const button=byId('lyric-load');
  await button.onclick();
  assert.equal(calls.length,0);
  sync({id:'A',position:1});
  const loading=button.onclick();
  assert.equal(button.disabled,true);
  complete('[00:00]A<00:01>B');
  await loading;
  assert.equal(button.disabled,false);
  assert.ok(byId('lyric-line').children[1].classList.contains('singing'));
  const cancelled=button.onclick();
  complete(null);
  await cancelled;
  assert.equal(byId('lyric-line').children.length,2);
  const stale=button.onclick();
  sync({id:'B',position:1});
  complete('[00:00]Old');
  await stale;
  assert.equal(byId('lyric-line').children.length,0);
  assert.equal(button.disabled,false);
  assert.deepEqual(calls,Array(3).fill('import_lyrics'));
});
test('overlay displays only text, follows a backwards seek and clears on a track change',async()=>{
  const {byId,load,sync}=setupOverlay();
  const track={id:'a',title:'1',position:2};
  sync(track);
  await load(async()=>'[00:01]<00:01>A<00:02><b>B</b>\n[00:03]C');
  const words=byId('lyric-line').children;
  assert.equal(words[1].textContent,'<b>B</b>');
  assert.ok(words[1].classList.contains('singing'));
  assert.equal(byId('lyric-next').textContent,'C');
  sync({...track,position:1.3});
  assert.ok(words[0].classList.contains('singing'));
  sync({...track,title:'2'});
  assert.ok(byId('lyrics').hidden);
  assert.equal(byId('lyric-line').children.length,0);
  assert.equal(byId('lyric-status').textContent,'');
});
test('a file read completing after a player switch cannot replace the current lyrics',async()=>{
  const {byId,load,sync}=setupOverlay();
  sync({id:'a',position:1});
  let done;
  const old=load(()=>new Promise(resolve=>{done=resolve;}));
  sync({id:'b',position:1});
  await load(async()=>'[00:01]B');
  done('[00:01]A');
  await old;
  assert.equal(byId('lyric-line').children[0].textContent,'B');
});

test('karaoke accounts for time spent fetching artwork and waiting for audio discovery',async()=>{
  const {byId,load,sync}=setupOverlay();
  const track={id:'player',position:1,positionAgeMs:120,playing:true,rate:1.5};
  sync(track,-100);
  await load(async()=>'[00:01]A<00:01.300>B<00:01.400>C');
  const active=()=>byId('lyric-line').children.find(word=>word.classList.contains('singing'))?.textContent;
  assert.equal(active(),'B');
  sync({...track,playing:false},-100);
  assert.equal(active(),'A');
  sync({...track,positionAgeMs:-400},-100);
  assert.equal(active(),'A');
  sync({...track,positionAgeMs:NaN},-100);
  assert.equal(active(),'A');
});

const playbackTracker=vm.runInNewContext(fs.readFileSync(require.resolve('../web/track-memory.js'),'utf8')+'\ncreatePlaybackTracker');
test('late album metadata preserves loaded lyrics while a new recording clears them',async()=>{
  const {byId,load,sync}=setupOverlay();
  const observe=playbackTracker();
  const track={id:'app',artist:'A',title:'B',position:1,transportKey:'first'};
  sync(track,0,observe(track).key);
  await load(async()=>'[00:00]A');
  const complete={...track,album:'C',recordingId:'one',transportKey:'updated'};
  sync(complete,0,observe(complete).key);
  assert.equal(byId('lyrics').hidden,false);
  const other={...complete,recordingId:'two'};
  sync(other,0,observe(other).key);
  assert.equal(byId('lyrics').hidden,true);
});

if(process.env.TIDELIGHT_MPRIS_SNAPSHOTS) {
  test('VLC seek, resume, next and previous drive karaoke from recorded MPRIS snapshots',async()=>{
    const [sought,playing,second,previous]=JSON.parse(fs.readFileSync(process.env.TIDELIGHT_MPRIS_SNAPSHOTS,'utf8'));
    const {byId,load,sync}=setupOverlay();
    const active=()=>byId('lyric-line').children.find(word=>word.classList.contains('singing'))?.textContent;
    assert.equal(sought.playing,false);
    assert.ok(Number.isFinite(playing.positionAgeMs));
    const observe=playbackTracker();
    const frame=(item,expected,when)=>{
      const state=observe(item);
      assert.equal(state.changed,expected);
      sync(item,when,state.key);
    };
    assert.equal(playing.title,second.title);
    assert.notEqual(playing.metadata['mpris:trackid'],second.metadata['mpris:trackid']);
    frame(sought,false,-500);
    await load(async()=>'[00:00]A\n[00:17]B<00:17.500>C');
    assert.equal(active(),'B');
    frame(playing,false,-200);
    assert.equal(active(),'C');
    frame(second,true);
    assert.ok(byId('lyrics').hidden);
    await load(async()=>'[00:00]D');
    assert.equal(active(),'D');
    frame(previous,true);
    assert.ok(byId('lyrics').hidden);
  });
}

test('karaoke wakes on word boundaries, stops on stale data and rejoins after seek',async()=>{
  const {byId,load,sync,clock}=setupOverlay();
  const track={id:'a',position:10,rate:2,positionAgeMs:100,playing:true};
  const active=()=>byId('lyric-line').children.find(w=>w.classList.contains('singing'))?.textContent;
  sync(track);
  await load(async()=>'[00:10]A<00:11.500>B\n[00:13]C\n[00:24]D');
  assert.equal(active(),'A');
  assert.equal(clock.timer.delay,650);
  clock.now=650;
  clock.timer.fn();
  assert.equal(active(),'B');
  assert.equal(clock.timer.delay,750);
  clock.now=1400;
  clock.timer.fn();
  assert.equal(active(),'C');
  assert.equal(clock.timer.delay,1500);
  clock.now=2900;
  clock.timer.fn();
  assert.ok(byId('lyrics').hidden);
  assert.equal(clock.timer,null);
  sync({...track,playing:false,position:11.6});
  assert.equal(active(),'B');
  assert.equal(clock.timer,null);
  sync({...track,position:10});
  assert.equal(active(),'A');
  assert.equal(clock.timer.delay,650);
});

test('macOS scripting measures each playback position before the next player query',()=>{
  let now=10;
  const Application=name=>({
    running:()=>true,playerState:()=>'playing',playerPosition:()=>name==='Music'?5:14,
    currentTrack:{name(){now+=20;return name;},artist:()=>'',album:()=>'',duration:()=>150,
      id(){now+=200;return name;}}
  });
  const file=fs.readFileSync(require.resolve('../src-tauri/src/media/players.js'),'utf8');
  const [first,second]=JSON.parse(vm.runInNewContext(file+'\nrun([])',{Application,Date:{now:()=>now}}));
  assert.equal(first.positionAgeMs,240);
  assert.equal(second.positionAgeMs,20);
  assert.equal(first.position,5);
  assert.equal(second.position,14);
  assert.equal(first.sampled,undefined);
});

test('irregular scan and timer delays do not accumulate across karaoke words',async()=>{
  for(const rate of [.5,1,1.5,2]) {
    const {byId,load,sync,clock}=setupOverlay();
    const track={id:'rate',playing:true,rate,position:0};
    sync(track);
    const stamp=ms=>String(Math.floor(ms/1000)).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
    await load(async()=>'[00:00]'+Array.from({length:80},(_,i)=>'<00:'+stamp(i*250)+'>'+i).join(''));
    let previous=0,nextScan=1100,step=0;
    while(clock.now<9500) {
      const {delay,fn}=clock.timer;
      const wake=clock.now+delay+[4,11,17,2][step++%4];
      if(wake>=nextScan) {
        clock.now=nextScan;
        const age=step%2?180:370;
        sync({...track,positionAgeMs:age,position:(clock.now-age)*rate/1000});
        nextScan+=step%2?1100:1500;
      } else {
        clock.now=wake;
        fn();
      }
      const current=Number(byId('lyric-line').children.find(w=>w.classList.contains('singing'))?.textContent);
      assert.equal(current,Math.floor(clock.now*rate/250));
      if(current!==previous) {
        assert.equal(current,previous+1);
        assert.ok(clock.now-current*250/rate<=25);
        previous=current;
      }
    }
  }
});
