// Stable IDs are persisted by presets and shared with wallpaper renderers.
const sceneNames=['Дым','Nebula','Liquid Metal','Aurora','Singularity','Ocean',
  'Plasma','Particles','Silk','Fractal','Vinyl','Авто · по фразам'];
const sceneAuto=sceneNames.length-1;

function createSceneCycle(initial=0) {
  const valid=id=>Number.isInteger(id) && id>=0 && id<=sceneAuto ? id : 0;
  let choice=valid(initial),from=choice===sceneAuto?1:choice,to=from;
  let progress=1,duration=1,queued=null,beats=0,previous=null,section=0;
  let elapsed=0,rotation=0,directed=null,resumeAuto=1;
  function transition(id,animate,bpm=0,fade=0) {
    if(!animate) {
      from=to=id;
      progress=1;
      queued=null;
    } else if(progress<1) {
      // Reverse without a jump. Never sample three expensive scenes per pixel.
      if(id===from) {
        [from,to]=[to,from];
        progress=1-progress;
        if(progress===1) from=to;
        queued=null;
      } else queued=id===to?null:id;
    } else if(id!==to) {
      from=to;
      to=id;
      progress=0;
      duration=fade || (bpm>0?Math.min(1.8,120/bpm):1.15);
    }
  }
  function reset() {
    beats=elapsed=section=0;
    previous=null;
  }
  function set(id,animate=true,bpm=0) {
    id=valid(id);
    if(choice===id && animate) return;
    choice=id;
    reset();
    resumeAuto=1;
    if(directed===null) transition(id===sceneAuto?1:id,animate,bpm);
  }
  function direct(id,animate,bpm=0,fade=0) {
    if(directed===null && choice===sceneAuto) resumeAuto=to;
    directed=id;
    reset();
    transition(id??(choice===sceneAuto?resumeAuto:choice),animate,bpm,fade);
  }
  function follow(start,end,t,seconds) {
    if(directed===null && choice===sceneAuto) resumeAuto=to;
    from=t<1?start:end;
    to=directed=end;
    progress=t;
    duration=seconds;
    queued=null;
    reset();
  }
  function advance(dt,audio,reduced,speed) {
    rotation=(rotation+dt*speed*(reduced ? .15 : 1)*Math.PI*10/9)%(2*Math.PI);
    if(progress<1) {
      progress=reduced?1:Math.min(1,progress+dt/duration);
      if(progress===1) {
        from=to;
        if(queued!==null) {
          const id=queued;
          queued=null;
          transition(id,!reduced,audio.bpm);
        }
      }
    }
    if(directed!==null || choice!==sceneAuto || reduced) return;
    if(!audio.section) {reset();return;}
    elapsed+=dt;
    const locked=audio.confidence>=.6 && audio.bpm>0;
    const now=locked?audio.phase:null;
    if(previous!==null && now!==null && previous-now>.5) beats++;
    previous=now;
    // Estimate an eight-bar phrase on a four-beat grid. Drops take priority.
    const drop=audio.section===4 && section!==4;
    const hook=audio.section===5 && section!==5 && beats>=8;
    section=audio.section;
    if((drop && elapsed>2) || hook || beats>=32 || (!locked && elapsed>=18)) {
      transition(to%10+1,true,locked?audio.bpm:0);
      elapsed=beats=0;
    }
  }
  return {set,direct,follow,reset,advance,get choice(){return choice;},
    get mix(){return [from,to,progress*progress*(3-2*progress),rotation];}};
}

const scenes=(()=>{
  const key='tidelight.scene.v1';
  const cycle=createSceneCycle(Number(sceneStorage.getItem(key)));
  const picker=document.getElementById('scene');
  sceneNames.forEach((name,id)=>picker.add(new Option(name,String(id))));
  picker.value=String(cycle.choice);
  let artwork='',loaded='',pixels=null,revision=0;
  function cover(src) {
    if(src===artwork) return;
    artwork=src||'';
    revision++;
    loaded='';
    pixels=null;
  }
  function texture() {
    if(artwork && loaded!==artwork) {
      const request=revision;
      loaded=artwork;
      artworkPixels(artwork,256).then(data=>{
        if(request!==revision) return;
        pixels=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
        if(paused) render();
      }).catch(()=>{}); // Keep the procedural label for unavailable covers.
    }
    return pixels;
  }
  function set(id,animate=true) {
    if(picker.disabled) return;
    cycle.set(id,animate && !motion.matches && !paused,rhythm.confidence>=.6?rhythm.bpm:0);
    picker.value=String(cycle.choice);
    sceneStorage.setItem(key,picker.value);
  }
  picker.onchange=()=>{
    globalThis.cinemaUI?.manual();
    set(Number(picker.value));
    refreshPreset();
    render();
  };
  return {cycle,cover,texture,set};
})();
