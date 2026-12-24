let restoreAudioSource, trayAudio;
const refresh=(()=>{
  if(wallpaperView) return;
  const mobile=!!window.tidelightAndroid;
  const auto=byId('auto-source'), card=byId('now-playing'), chip=byId('track-chip');
  const islandTime=byId('island-time');
  const hint=byId('source-hint'), lookup=byId('lookup'), note=byId('lookup-note');
  const prefer=byId('prefer-player'), copy=byId('copy-track');
  const details=byId('track-details'), fields=details.querySelector('dl');
  const remember='tidelight.auto', priority='tidelight.priority', external='tidelight.lookup';
  let mode=!mobile && sceneStorage.getItem(remember)==='1'?'auto':'';
  const audioKey="tidelight.audio-source";
  let manualApp=null;
  let sources=[], track=null, signature='', playbackKey='', link='', extra=null, lookupError='';
  let scanning=false, again=false, lastRetry=0, connecting=0, request=0;
  let sourceList='', lookupBusy=false, probed='', failedSource='';
  lookup.checked=!mobile && sceneStorage.getItem(external)==='1';

  const transport=byId('transport'), scrub=byId('scrub');
  const play=byId('play-track'), previous=byId('previous-track'), next=byId('next-track');
  let busy=false, dragging=null, revision=0, sampled=0, positionTimer;
  const sessionPicker=byId('session-picker'),favoriteTrack=byId('favorite-track');
  let pinned='',choices='';
  function players(list=[]) {
    const items=list.map(s=>[s.id,[s.player||s.app||s.id,s.title].filter(Boolean).join(' · ')]);
    if(!items.some(([id])=>id===pinned)) pinned='';
    byId('player-row').hidden=items.length<2 && !pinned;
    if(!items.length && !choices) return;
    const signature=JSON.stringify(items);
    if(choices===signature) return;
    choices=signature;
    sessionPicker.replaceChildren(new Option('Активный плеер · Авто',''),
      ...items.map(([id,label])=>new Option(label,id)));
    sessionPicker.value=pinned;
    sessionPicker.dispatchEvent(new Event('sync'));
  }
  sessionPicker.onchange=()=>{
    pinned=sessionPicker.value;
    revision++;
    scan();
  };

  function preview() {
    paintRange(scrub);
    islandTime.firstElementChild.textContent=time(scrub.valueAsNumber);
    scrub.setAttribute('aria-valuetext',time(scrub.valueAsNumber)+' из '+time(Number(scrub.max)));
  }
  function updatePosition() {
    clearTimeout(positionTimer);
    const now=performance.now();
    const ms=sessionPosition(track,sampled,now);
    const position=ms===null?null:ms/1000;
    const length=track?.duration>0?track.duration:extra?.duration;
    byId('timeline').hidden=!length && ms===null;
    byId('position').textContent=time(position);
    byId('duration').textContent=time(length);
    islandTime.hidden=byId('seek').hidden=!length || ms===null;
    if(ms===null) return;
    byId('seek').value=length?Math.max(0,Math.min(1,position/length)):0;
    if(!islandTime.hidden && dragging===null && !busy) {
      scrub.disabled=!track.controls?.seek || !(track.duration>0);
      scrub.max=String(length);
      // The native range uses whole seconds and otherwise rounds up early.
      scrub.value=String(Math.floor(position));
      islandTime.lastElementChild.textContent=time(length);
      preview();
    }
    if(document.hidden || !track.playing || now-sampled>=sessionHorizon) return;
    const rate=Number.isFinite(track.rate)?track.rate:1;
    if(!rate || (rate>0 && position>=track.duration && track.duration>0) || (rate<0 && !ms)) return;
    // Paint at second boundaries without another IPC call or animation loop.
    const delay=rate>0?(1000-ms%1000)/rate:(ms%1000+1)/-rate;
    positionTimer=setTimeout(updatePosition,Math.max(16,Math.min(delay,sessionHorizon-(now-sampled))));
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) clearTimeout(positionTimer);
    else if(track) updatePosition();
  });
  function drawTransport() {
    window.syncTrayPlayer?.();
    transport.hidden=!track && !appVolume.active;
    byId('playback').hidden=!track;
    if(!track) {clearTimeout(positionTimer);islandTime.hidden=true;return;}
    const controls=track.controls || {};
    favoriteTrack.hidden=!controls.favorite;
    favoriteTrack.setAttribute('aria-pressed',String(!!track.favorite));
    favoriteTrack.textContent=track.favorite?'Убрать из избранного':'В избранное';
    const action=track.playing?'pause':'play';
    play.dataset.tip=track.playing?'Приостановить трек':'Воспроизвести';
    play.setAttribute('aria-label',play.dataset.tip);
    play.querySelector('path').setAttribute('d',track.playing ?
      'M7 5h3v14H7ZM14 5h3v14h-3Z':'M8 5l11 7-11 7Z');
    play.disabled=!controls[action];
    previous.disabled=!controls.previous;
    next.disabled=!controls.next;
    updatePosition();
  }
  async function control(action,position=null) {
    if(busy || !track?.controls?.[action]) return;
    busy=true;
    revision++;
    transport.setAttribute('aria-busy','true');
    const {id,transportKey:key}=track;
    try {
      await invoke('media_control',{id,key,action,position});
    } catch(error) {
      announce(String(error));
      drawTransport();
    } finally {
      busy=false;
      transport.removeAttribute('aria-busy');
      scan();
    }
  }
  // A press can span a poll or a transport change. Only act on the state
  // that was visible at pointer/key down, including the direction of toggles.
  const transportTarget=()=>track ? JSON.stringify([track.id,track.transportKey]) : null;
  function transportButton(button,action) {
    let press=null;
    const snapshot=()=>JSON.stringify([transportTarget(),action(),
      button===favoriteTrack && !!track?.favorite]);
    button.onpointerdown=()=>{press=snapshot();};
    button.onkeydown=e=>{
      if(!e.repeat && (e.key===' ' || e.key==='Enter')) press=snapshot();
    };
    button.onpointercancel=button.onblur=()=>{press=null;};
    button.onclick=event=>{
      // A validated remote click must not consume an unfinished local press.
      if(event?.isTrusted===false) return control(action());
      const start=press;
      press=null;
      if(start!==null && start!==snapshot()) return;
      return control(action());
    };
  }
  transportButton(play,()=>track?.playing?'pause':'play');
  transportButton(previous,()=>'previous');
  transportButton(next,()=>'next');
  transportButton(favoriteTrack,()=>'favorite');
  scrub.onpointerdown=()=>{dragging=transportTarget();};
  scrub.oninput=preview;
  scrub.onchange=()=>{
    if(!busy && (dragging===null || dragging===transportTarget()))
      control('seek',scrub.valueAsNumber);
  };
  function release() {
    dragging=null;
    if(!busy) drawTransport();
  }
  scrub.onpointercancel=release;
  window.addEventListener('pointerup',()=>{
    if(dragging===null) return;
    // WebKit dispatches change during the default mouseup action.
    setTimeout(()=>{release();scrub.blur();},0);
  });
  window.addEventListener('blur',()=>{if(dragging!==null) release();});

  function indicate() {
    ambient.setAttribute('aria-pressed',mode==='');
    auto.setAttribute('aria-pressed',mode==='auto');
    system.setAttribute('aria-pressed',mode==='system');
    apps.value=sources.some(s=>s.id===mode)?mode:'';
    apps.dispatchEvent(new Event('sync'));
    byId('lookup-setting').hidden=!mode;
  }
  function populate(list) {
    sources=list;
    window.syncTray?.();
    const next=JSON.stringify(list);
    if(next===sourceList) return;
    sourceList=next;
    const empty=new Option(list.length?'Выбрать приложение':'Нет активных приложений','');
    empty.disabled=true;
    apps.replaceChildren(empty,...list.map(s=>new Option(s.name+(s.pid?' · '+s.pid:''),s.id)));
    apps.disabled=!list.length;
    indicate();
  }
  async function connect(source) {
    if(source===selected && !captureError) return;
    const generation=++connecting;
    captureEpoch++;
    globalThis.recognition?.reset();
    selected=source;
    captureError='';
    message.textContent='';
    rhythm.receive(null);
    levels.fill(0);
    updateWave();
    bars.forEach(bar=>bar.style.height='0%');
    equalizer.clear();
    byId('sound').classList.toggle('active',!!source);
    try {await invoke('select_source',{source});}
    catch(e){if(generation===connecting) {captureError=message.textContent=String(e);updateWave();}}
  }
  const text=value=>Array.isArray(value)?value.join(', '):String(value??'');
  function time(seconds) {
    if(!Number.isFinite(seconds)) return '—';
    const n=Math.max(0,Math.floor(seconds));
    return (n>=3600?Math.floor(n/3600)+':':'')+String(Math.floor(n/60)%60).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  }
  const validArt=src=>/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(src);
  function artwork(src) {
    const ok=validArt(src);
    scenes.cover(ok?src:"");
    if(!ok) window.islandUI?.art(null);
    if(coverActive()||globalThis.uiTheme?.usesArt) coverPalette.load(ok ? src : '');
    for(const img of [byId('cover').querySelector('img'),chip.querySelector('img')]) {
      if(!ok) {img.hidden=true;img.removeAttribute('src');continue;}
      if(img.getAttribute('src')===src) continue;
      img.hidden=true;
      img.onload=()=>{
        img.hidden=false;
        if(img===chip.querySelector('img')) window.islandUI?.art(img);
      };
      img.onerror=()=>img.hidden=true;
      img.src=src;
    }
  }
  function drawTrack() {
    globalThis.cinemaUI?.track(track,extra,playbackKey);
    const match=globalThis.recognition?.found;
    card.hidden=!track;
    chip.hidden=!track&&!match;
    if(mobile) island.hidden=chip.hidden;
    if(!track&&match) {
      chip.querySelector('b').textContent=match;
      chip.querySelector('small').textContent='Локальное совпадение';
      chip.setAttribute('aria-label',match+' · Открыть источник звука');
    }
    note.hidden=!track || !lookup.checked || (!lookupError && !lookupBusy);
    note.textContent=lookupError || 'Запрос метаданных…';
    if(!track) {drawTransport();return;}
    const title=track.title || extra?.track || extra?.title || (match?'≈ '+match:'Без названия');
    const artist=text(track.artist)||extra?.artist||text(extra?.artists)||extra?.uploader||'';
    byId('player-name').textContent=track.player+(track.playing?' · Сейчас играет':' · Пауза');
    chip.setAttribute('aria-label',[title,artist || track.player,mobile?'Открыть плеер':'Открыть источник звука · M'].join(' · '));
    byId('song').textContent=chip.querySelector('b').textContent=title;
    byId('artist').textContent=artist;
    chip.querySelector('small').textContent=artist || track.player;
    byId('album').textContent=track.album || extra?.album || '';
    artwork(track.art || extra?.thumbnail || '');
    drawTransport();
    copy.hidden=!link;
    prefer.hidden=mode!=='auto' || !track.app;
    const favorite=track.app===sceneStorage.getItem(priority);
    prefer.setAttribute('aria-pressed',favorite);
    prefer.textContent=favorite?'В приоритете':'В приоритет';
    if(details.open && fields.dataset.version!==String(request)) drawFields();
  }
  function drawFields() {
    if(!track) return;
    fields.dataset.version=String(request);
    fields.replaceChildren();
    const add=(name,value)=>{
      if(value==null || value==='' || (Array.isArray(value)&&!value.length)) return;
      const k=document.createElement('dt'),v=document.createElement('dd');
      k.textContent=name;
      v.textContent=typeof value==='object'?JSON.stringify(value,null,2):String(value);
      fields.append(k,v);
    };
    add('Плеер',track.player);
    add('Ссылка',link);
    add('Процесс',track.pid);
    add('Название',track.title);
    add('Исполнитель',track.artist);
    add('Альбом',track.album);
    add('Длительность, с',track.duration);
    add('Обложка',publicTrackLink(track.art));
    for(const [k,v] of Object.entries(track.metadata||{})) add(k,v);
    for(const [k,v] of Object.entries(extra||{})) add('yt-dlp · '+k,v);
  }
  async function probe() {
    if(!mode || !lookup.checked || !track || lookupBusy || probed===signature) return;
    if(!link) {lookupError='Плеер не передал ссылку на трек';drawTrack();return;}
    const version=request;
    probed=signature;
    lookupBusy=true;
    drawTrack();
    try {
      const result=await invoke('track_info',{link});
      if(version===request) {extra=result;delete fields.dataset.version;}
    } catch(e){if(version===request) lookupError=String(e);}
    finally {
      lookupBusy=false;
      drawTrack();
      if(version!==request) probe();
    }
  }
  const playback=createPlaybackTracker();
  function show(session,received=performance.now()) {
    sampled=sessionStamp(session,received);
    const recording=playback(session);
    if(recording.changed) beginTrack();
    track=session;
    globalThis.recognition?.session(track);
    window.lyricOverlay?.sync(track,received,recording.key);
    const next=track?JSON.stringify([track.id,track.transportKey,track.title,track.artist,track.album,track.url,track.metadata?.['mpris:trackid']]):'';
    // Tag refreshes invalidate lookup results, but only a recording change
    // should restart the phrase clock or notify the user.
    const playbackId=recording.key || next;
    const switched=playbackId!==playbackKey;
    if(switched) {
      playbackKey=playbackId;
      scenes.cycle.reset();
      window.islandUI?.track(track,playbackKey);
      if(track && !motion.matches) animateUI(chip,'translateY(5px) scale(.96)',350);
    }
    if(switched || next!==signature){
      request++;
      signature=next;
      const spotify=/^\/org\/mpris\/MediaPlayer2\/Track\/([A-Za-z0-9]{22})$/.exec(track?.metadata?.['mpris:trackid']);
      link=publicTrackLink(track?.url) || (spotify && playerKey(track.app)==='spotify' ? publicTrackLink('spotify:track:'+spotify[1]) : '');
      extra=null;lookupError='';probed='';
      copy.textContent='Скопировать ссылку';
      details.open=false;
      fields.replaceChildren();
    }
    if(!track) artwork('');
    drawTrack();
    probe();
  }

  async function scan() {
    if(!invoke || busy || (mobile && document.hidden)) return;
    const start=revision;
    if(scanning){again=true;return;}
    scanning=true;
    try {
      if(mobile) {
        const result=await readAndroidSession(track,pinned);
        if(revision===start) {
          androidSessionStatus(result);
          players(result.players);
          show(result.track);
        }
        return;
      }
      const currentMode=mode;
      let received;
      const [appsResult,media]=await Promise.allSettled([
        invoke('applications'),invoke('media_sessions').then(rows=>{received=performance.now();return rows;})
      ]);
      if(mode!==currentMode || revision!==start) return;
      if(appsResult.status==='fulfilled') {
        populate(appsResult.value);
        if(manualApp) {
          const {source,ambiguous}=resolveCapture(manualApp,sources);
          const next=source?.id || 'pending';
          if(next!==mode) {
            mode=next;
            if(source) manualApp=source;
            indicate();
            connect(source?.id || '');
          } else if(source && captureError && Date.now()-lastRetry>=10000) {
            lastRetry=Date.now();
            connect(source.id);
          }
          if(!source) hint.textContent=(ambiguous?'Выберите процесс · ':'Ожидание звука · ')+manualApp.name;
        }
      }
      // Reading a session for the tray does not start an audio capture.
      if(media.status==='fulfilled') players(media.value);
      const {session,capture,source}=chooseSession(media.value||[],sources,mode||'system',track?.id,sceneStorage.getItem(priority),pinned);
      if(!mode) {
        hint.textContent='Захват звука выключен';
        appVolume.bind(source,session);
        show(session,received);
        return;
      }
      const now=Date.now();
      if(mode==='auto') {
        if(captureError && selected!=='system') {failedSource=selected;lastRetry=now;}
        const target=capture===failedSource && now-lastRetry<10000?'system':capture;
        if(target!==selected || (captureError && now-lastRetry>=10000)){
          lastRetry=now;
          connect(target);
        }
      }
      const label=sources.find(s=>s.id===selected)?.name || (selected==='system'?'Вся система':'Источник недоступен');
      if(mode==='pending') {
        if(appsResult.status==='rejected') hint.textContent='Не удалось обновить источники · '+manualApp.name;
      } else hint.textContent='Захват · '+label+(media.status==='rejected'?' · '+media.reason:!session?' · Нет данных плеера':'');
      appVolume.bind(source,session);
      show(session,received);
    } finally {
      scanning=false;
      if(again) {again=false;scan();}
    }
  }
  document.addEventListener('recognized',drawTrack);
  chip.onclick=togglePanel;
  document.addEventListener('covermode',()=>{
    if(coverActive()||globalThis.uiTheme?.usesArt) {
      if(track) drawTrack();
      scan();
    } else coverPalette.load('');
  });
  copy.onclick=async()=>{
    const url=link;
    try {
      await navigator.clipboard.writeText(url);
      if(url===link) copy.textContent='Скопировано';
    } catch {
      if(!track || url!==link) return;
      details.open=true;
      drawFields();
      const field=fields.querySelectorAll('dd')[1];
      const selection=window.getSelection();
      selection.selectAllChildren(field);
      copy.textContent=document.execCommand('copy')?'Скопировано':'Выделено · Ctrl+C';
    }
  };
  details.ontoggle=()=>{if(details.open) drawFields();};
  if(mobile) {
    setupAndroidAudio();
    setupAndroidMedia(scan);
    return scan;
  }
  const fixedSources=[['','Без звука'],['auto','Авто'],['system','Вся система']];
  trayAudio={
    get revision(){return request;},
    player:()=>{
      const art=track?.art || extra?.thumbnail || '';
      return {
        title:track?[chip.querySelector('b').textContent,chip.querySelector('small').textContent].filter(Boolean).join(' — '):globalThis.recognition?.found||'',
        playing:!!track?.playing,
        controls:[previous,play,next].map(button=>!!track&&!button.disabled),
        art:track&&validArt(art)?art:''
      };
    },
    choices:()=>[...fixedSources,...sources.map(s=>[s.id,s.name+(s.pid?' · '+s.pid:'')])],
    current:()=>mode,
    choose(id) {
      if(fixedSources.some(([key])=>key===id)||sources.some(s=>s.id===id)) choose(id);
      else scan();
    }
  };
  restoreAudioSource=()=>{
    let saved;
    try {saved=JSON.parse(sceneStorage.getItem(audioKey));} catch {return;}
    if(saved==='system'||saved==='auto') choose(saved);
    else if(typeof saved?.name==='string' && saved.name) {
      manualApp={name:saved.name,app:saved.app};
      mode='pending';
      connect('');
      indicate();
      scan();
    }
  };
  function choose(source) {
    pinned=choices='';
    const app=sources.find(s=>s.id===source);
    manualApp=app;
    // Process IDs change after sign-in. Wait for the same application
    // instead of expanding a per-app choice to system audio.
    sceneStorage.setItem(audioKey,JSON.stringify(app?{app:app.app,name:app.name}:source));
    mode=source;
    window.syncTray?.();
    failedSource='';
    lastRetry=0;
    sceneStorage.setItem(remember,mode==='auto'?'1':'0');
    appVolume.bind(null,null);
    show(null);
    indicate();
    if(mode!=='auto') connect(source);
    scan();
  }
  prefer.onclick=()=>{
    if(track?.app) sceneStorage.setItem(priority,sceneStorage.getItem(priority)===track.app?'':track.app);
    scan();
  };
  lookup.onchange=()=>{
    sceneStorage.setItem(external,lookup.checked?'1':'0');
    request++;extra=null;probed='';lookupError='';
    drawTrack();probe();
  };
  ambient.onclick=()=>choose('');
  system.onclick=()=>choose('system');
  auto.onclick=()=>choose('auto');
  apps.onchange=()=>choose(apps.value);
  byId('refresh').onclick=()=>{probed='';lookupError='';if(captureError && selected && mode!=='auto') connect(selected);scan();};
  indicate();
  if(mode||coverActive()||globalThis.uiTheme?.usesArt) scan();
  // Playback and app volume stay current while the controller is in the tray.
  setInterval(scan,1500);
  return scan;
})();
