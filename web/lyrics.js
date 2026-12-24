if(!wallpaperView) window.lyricOverlay=(()=>{
  const root=byId('lyrics'),current=byId('lyric-line'),next=byId('lyric-next');
  const file=byId('lyric-file'),status=byId('lyric-status'),remove=byId('lyric-clear');
  const modeSelect=byId('lyric-mode'),place=byId('lyric-place'),font=byId('lyric-font');
  const size=byId('lyric-size'),offset=byId('lyric-offset');
  const store='tidelight.lyrics.v1';
  let track=null,key='',stamp=0,lines=[],line=-2,word=-2,request=0,timer=0;
  let contrastAt=0,probe;
  function reset() {
    clearTimeout(timer);
    root.hidden=true;
    contrastAt=0;
    current.replaceChildren();
    next.textContent='';
    line=word=-2;
  }
  function clear() {
    request++;
    reset();
    lines=[];
    status.textContent='';
    remove.hidden=true;
    offset.value='0';
    offset.previousElementSibling.textContent='0 мс';
    paintRange(offset);
  }
  function sync(session,received=performance.now(),recordingKey) {
    const id=session ? (recordingKey || JSON.stringify([session.id,session.transportKey,session.title,session.artist])) : '';
    if(key!==id) clear();
    key=id;
    track=session;
    stamp=sessionStamp(session,received);
    if(lines.length) tick();
  }
  function tick() {
    clearTimeout(timer);
    if(document.hidden || !lines.length || modeSelect.value==='off') return reset();
    const now=performance.now();
    if(track?.playing && now-stamp>=sessionHorizon) return reset();
    const position=lyricTime(track,stamp,now);
    if(position===null) return reset();
    const ms=position+offset.valueAsNumber;
    const index=cueIndex(lines,ms);
    const cue=lines[index];
    if(index!==line) {
      line=index;
      word=-2;
      root.hidden=!cue?.words.length;
      current.replaceChildren();
      if(!root.hidden) {
        for(const part of cue.words) {
          const span=document.createElement('span');
          span.textContent=part.text;
          current.append(span);
        }
        next.textContent=lines[index+1]?.words.map(w=>w.text).join('')||'';
        if(!motion.matches) animateUI(current,'translateY(.36em)',320);
      }
    }
    if(cue) {
      const active=cueIndex(cue.words,ms);
      if(active!==word) {
        word=active;
        [...current.children].forEach((span,i)=>{
          span.classList.toggle('sung',i<active);
          span.classList.toggle('singing',i===active);
        });
      }
      const remaining=(lines[index+1]?.at??Infinity)-ms;
      current.style.opacity=motion.matches?'1':String(Math.min(1,.1+remaining/180));
    }
    if(!track.playing) return;
    const rate=Number.isFinite(track.rate)?track.rate:1;
    const horizon=sessionHorizon-(now-stamp);
    // Wake for the next word or line. Only a fade or reverse playback
    // needs frequent updates between boundaries.
    let delay=horizon;
    if(rate>0) {
      const untilLine=(lines[index+1]?.at??Infinity)-ms;
      const untilWord=(cue?.words[word+1]?.at??Infinity)-ms;
      const fade=motion.matches || !cue?.words.length ? untilLine :
        untilLine>180 ? untilLine-180 : Math.min(untilLine,40*rate);
      delay=Math.min(horizon,fade/rate,untilWord/rate,
        track.duration>0?(track.duration*1000-position)/rate:Infinity);
    } else if(rate<0) delay=Math.min(horizon,50);
    timer=setTimeout(tick,Math.max(8,delay));
  }
  function apply() {
    contrastAt=0;
    root.dataset.mode=modeSelect.value;
    root.dataset.place=place.value;
    root.dataset.font=font.value;
    root.style.setProperty('--lyric-scale',size.valueAsNumber/100);
    size.previousElementSibling.textContent=size.value+'%';
    offset.previousElementSibling.textContent=offset.value+' мс';
    paintRange(size);
    paintRange(offset);
    tick();
  }
  const options=[modeSelect,place,font,size];
  try {
    const saved=JSON.parse(sceneStorage.getItem(store));
    for(const el of options) {
      const value=saved?.[el.id];
      if(typeof value!=='string') continue;
      const initial=el.value;
      el.value=value;
      if(!el.value) el.value=initial;
    }
  } catch { /* Invalid preferences leave the defaults in place. */ }
  for(const el of options) el.onchange=()=>{
    apply();
    sceneStorage.setItem(store,JSON.stringify(Object.fromEntries(options.map(x=>[x.id,x.value]))));
  };
  size.oninput=offset.oninput=apply;
  const load=byId('lyric-load');
  let picker=null;
  async function read(id,name,readText) {
    try {
      const data=await readText();
      if(id!==request || data==null) return;
      const parsed=parseLrc(data);
      reset();
      lines=parsed;
      remove.hidden=false;
      status.textContent=name+' · '+lines.length+' строк';
      if(!Number.isFinite(track?.position)) status.textContent+=' · Плеер не передаёт позицию';
      apply();
    } catch(error) {
      if(id===request) status.textContent=error?.message||String(error);
    }
  }
  load.onclick=async()=>{
    if(!key) {status.textContent='Сначала выберите трек';return;}
    // Bind before opening the picker. A track change while it is open
    // invalidates even a selection whose file read has not yet started.
    const id=++request;
    if(!window.tidelightAndroid) {
      picker=id;
      file.click();
      return;
    }
    load.disabled=true;
    try {await read(id,'LRC',()=>invoke('import_lyrics'));}
    finally {load.disabled=false;}
  };
  remove.onclick=clear;
  file.oncancel=()=>{picker=null;};
  file.onchange=()=>{
    const source=file.files[0],id=picker;
    file.value='';
    picker=null;
    if(!source || !key || id!==request) return;
    return read(id,source.name,async()=>{
      if(source.size>512*1024) throw Error('Максимальный размер LRC — 512 КБ');
      const bytes=await source.arrayBuffer();
      try {return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch {throw Error('Сохраните LRC в кодировке UTF-8');}
    });
  };
  // Read the actual lyric footprint after the spectrum and effects render.
  // Never include the DOM, the text itself or any other application.
  const linear=Float32Array.from({length:256},(_,i)=>{
    const c=i/255;
    return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  });
  function contrast(processed) {
    if(root.hidden || document.hidden || globalThis.videoTime!==undefined) return;
    const now=performance.now();
    if(now<contrastAt) return;
    contrastAt=now+600;
    const width=48,height=12;
    try {
      if(!probe) {
        const canvas=document.createElement('canvas');
        canvas.width=width;
        canvas.height=height;
        probe=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
      }
      const area=root.getBoundingClientRect();
      if(!area.width||!area.height) return;
      function draw(canvas) {
        const rect=canvas.getBoundingClientRect();
        if(!rect.width||!rect.height) throw Error('Empty canvas');
        const sx=canvas.width/rect.width,sy=canvas.height/rect.height;
        probe.drawImage(canvas,(area.left-rect.left)*sx,(area.top-rect.top)*sy,
          area.width*sx,area.height*sy,0,0,width,height);
      }
      if(processed) draw(processed);
      else {
        draw(byId('smoke-scene'));
        const eq=byId('equalizer');
        if(eq&&!eq.hidden) {
          probe.filter='brightness('+appearance.live.brightness+'%)';
          try {draw(eq);} finally {probe.filter='none';}
        }
      }
      const pixels=probe.getImageData(0,0,width,height).data;
      let light=0,min=1,max=0;
      for(let i=0;i<pixels.length;i+=4) {
        const y=.2126*linear[pixels[i]]+.7152*linear[pixels[i+1]]+.0722*linear[pixels[i+2]];
        if(y>.23) light++;
        min=Math.min(min,y);
        max=Math.max(max,y);
      }
      // Keep the previous polarity on a split background. Protect the
      // highlight and dimmer preview even when only one edge conflicts.
      const ratio=light/(width*height);
      if(ratio<.35||ratio>.65) root.classList.toggle('bright',ratio>.65);
      root.classList.toggle('shield',root.classList.contains('bright')?min<.52:max>.10);
    } catch {
      // Readback can fail during a renderer switch or WebGL context loss.
      root.classList.toggle('shield',true);
    }
  }
  document.addEventListener('visibilitychange',tick);
  apply();
  return {sync,contrast};
})();
