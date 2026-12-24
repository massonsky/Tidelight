const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const api=vm.runInNewContext(fs.readFileSync(require.resolve('../web/sessions.js'),'utf8')+
  '\n({chooseSession, publicTrackLink})',{URL});
const sources=[{id:'a',name:'chrome',pid:4},{id:'b',name:'Spotify.exe',pid:5}];
const music={app:'SpotifyAB.SpotifyMusic',id:'album',playing:true,artist:'Artist'};
const tab={app:'google-chrome',id:'tab',playing:true};
test('active playback beats a paused priority and sessions follow manual capture',()=>{
  const sessions=[{...music,playing:false},tab];
  assert.equal(api.chooseSession(sessions,sources,'auto','album',music.app).capture,'a');
  assert.equal(api.chooseSession(sessions,sources,'b').session.id,'album');
  assert.equal(api.chooseSession([tab],sources,'b').session,null);
  assert.equal(api.chooseSession([tab,music],sources,'auto','tab',music.app).capture,'b');
  assert.equal(api.chooseSession([tab,music],sources,'system').capture,'system');
});
test('duplicate application names require a matching process or system fallback',()=>{
  const apps=[...sources,{id:'c',pid:8,name:'chrome'}];
  assert.equal(api.chooseSession([tab],apps,'auto').capture,'system');
  assert.equal(api.chooseSession([{...tab,pid:8}],apps,'auto').capture,'c');
  assert.equal(api.chooseSession([],apps,'auto').capture,'system');
});
test('track links are exact and use web schemes only',()=>{
  assert.equal(api.publicTrackLink('spotify:track:q45'),'https://open.spotify.com/track/q45');
  for(const s of ['javascript:alert(1)','file:///private/music.mp3','https://user:password@example.org']) assert.equal(api.publicTrackLink(s),'');
});
test('a paused manual source keeps its controls even when its audio stream disappears',()=>{
  const paused={...music,playing:false};
  assert.equal(api.chooseSession([tab,paused],[sources[0]],'b','album').session,paused);
  assert.equal(api.chooseSession([tab],[sources[0]],'b','album').session,null);
});
test('system capture exposes only an unambiguous volume target',()=>{
  assert.equal(api.chooseSession([tab],sources,'system').source.pid,4);
  assert.equal(api.chooseSession([tab],[...sources,{id:'c',name:'chrome',pid:8}],'system').source,null);
  assert.equal(api.chooseSession([],sources,'b').source.pid,5);
});
test('localized Yandex Music audio matches its Windows media session',()=>{
  const session={app:'ru.yandex.music',playing:true};
  const stream={id:'music',name:'Яндекс Музыка.exe',pid:80};
  assert.equal(api.chooseSession([session],[...sources,stream],'auto').source,stream);
});
test('selecting a paused player changes controls and volume without changing manual capture',()=>{
  const list=[tab,{...music,playing:false}];
  const result=api.chooseSession(list,sources,'a','tab',null,'album');
  assert.equal(result.session.id,'album');
  assert.equal(result.capture,'a');
  assert.equal(result.source.pid,5);
  assert.equal(api.chooseSession(list,sources,'auto','tab',null,'album').capture,'b');
  assert.equal(api.chooseSession([tab],sources,'auto',null,null,'album').session.id,'tab');
});

test('Mac Music exposes heart only for a readable flag and checks the track before toggling',()=>{
  const source=fs.readFileSync(require.resolve('../src-tauri/src/media/players.js'),'utf8');
  let flag=false;
  const track={id:()=>12,name:()=>'Track',get loved(){return ()=>flag;},set loved(v){flag=v;}};
  const run=vm.runInNewContext(source+'\nrun',{Application:name=>({
    running:()=>name==='Music',playerState:()=>'playing',currentTrack:track,playerPosition:()=>0
  })});
  const [row]=JSON.parse(run([]));
  assert.equal(row.controls.favorite,true);
  assert.equal(row.favorite,false);
  assert.throws(()=>run(['Music','favorite','0','13']));
  assert.equal(flag,false);
  run(['Music','favorite','0','12']);
  assert.equal(flag,true);
  delete track.loved;
  assert.equal(JSON.parse(run([]))[0].controls.favorite,false);
});
