(()=>{
  const toggle=byId('cinematic'),remember=byId('remember-scenes');
  const labels=['Тишина','Вступление','Куплет','Нарастание','Дроп','Припев','Затухание'];
  const guide=[],statusLine=byId('cinema-status');
  const director=globalThis.cinema=createDirector(scenes.cycle,equalizer,(id,cue)=>{
    if(wallpaperView) return;
    byId('cue-label').textContent=labels[id]||'';
    byId('cinema-now').textContent=cue?'Cinema · '+labels[id]+' → '+sceneNames[cue[0]]:'Cinema · Ожидание музыки';
    guide.forEach((row,index)=>{
      if(index===id) row.setAttribute('aria-current','true');
      else row.removeAttribute('aria-current');
    });
    statusLine.hidden=!cue;
  },seconds=>{
    if(wallpaperView) return;
    const [scene,shape]=director.cues[director.section];
    if(director.section===0) {
      statusLine.textContent='Тишина · Ждём возвращения музыки';
      return;
    }
    statusLine.textContent=sceneNames[scene]+' · '+equalizer.styles[shape]+' · '+
      (seconds?'Смена возможна через '+seconds+' с':'Ждём устойчивую смену части трека');
  });
  if(wallpaperView) return;
  const interval=byId('cinema-interval'),camera=byId('camera-motion');
  const optionsKey='tidelight.direction.v1';
  try {
    const stored=JSON.parse(sceneStorage.getItem(optionsKey));
    director.options({camera:stored?.camera,interval:stored?.interval});
  } catch {}
  camera.checked=director.camera;
  interval.value=String(director.settings.interval);
  interval.onchange=camera.onchange=()=>{
    const preferences={camera:camera.checked,interval:Number(interval.value)};
    director.options(preferences);
    sceneStorage.setItem(optionsKey,JSON.stringify(preferences));
    render();
  };
  director.cues.forEach(([scene,shape],id)=>{
    const row=document.createElement('div');
    row.textContent=labels[id]+' → '+sceneNames[scene]+' · '+equalizer.styles[shape];
    guide.push(row);
    byId('cue-map').append(row);
  });
  const memory=createTrackMemory(sceneStorage);
  const save=byId('save-song'),forget=byId('forget-song'),clear=byId('clear-songs');
  const cinemaKey='tidelight.cinematic',memoryKey='tidelight.remember-scenes';
  function configure(value) {
    toggle.checked=value;
    byId('cinema-live').hidden=!value;
    sceneStorage.setItem(cinemaKey,value?'1':'0');
    director.configure(value,!paused && !motion.matches);
  }
  function read() {return {preset:snapshot('Сцена'),cinematic:director.enabled};}
  function restore(item) {
    configure(item.cinematic);
    activeName='';
    sceneStorage.setItem(selectionKey,'');
    applyPreset(item.preset);
    render();
  }
  function status(error) {
    const key=recall.key;
    save.disabled=!key || !remember.checked;
    forget.disabled=!memory.get(key);
    clear.disabled=!memory.size;
    byId('song-status').textContent=error || (remember.checked?
      (!key?'Нужны название и исполнитель':memory.get(key)?'Настройки трека сохранены':'Изменения сохранятся для этого трека'):
      'Автосохранение выключено')+' · '+memory.size+'/128';
  }
  const recall=createRecall(memory,read,restore,(...args)=>window.presetStudio?.track(...args),status);
  let latest;
  function track(song,extra,playbackId) {
    latest=[song,extra,playbackId];
    recall.track(song,extra,playbackId,settings.open);
  }
  configure(sceneStorage.getItem(cinemaKey)==='1');
  remember.checked=sceneStorage.getItem(memoryKey)==='1';
  recall.enable(remember.checked);
  toggle.onchange=()=>{
    configure(toggle.checked);
    recall.edit();
    render();
  };
  byId('cinema-stop').onclick=()=>{
    toggle.checked=false;
    toggle.onchange();
  };
  remember.onchange=()=>{
    sceneStorage.setItem(memoryKey,remember.checked?'1':'0');
    recall.enable(remember.checked);
  };
  save.onclick=()=>recall.edit(true);
  forget.onclick=()=>recall.forget();
  clear.onclick=()=>{if(confirm('Удалить настройки всех треков?')) recall.forget(true);};
  settings.addEventListener('close',()=>{if(latest) track(...latest);});
  window.addEventListener('pagehide',recall.flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden) recall.flush();});
  globalThis.cinemaUI={track,edit:recall.edit,manual(){
    if(director.enabled) configure(false);
  }};
})();
