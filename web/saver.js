if(saverView) {
  // Ignore the initial synthetic mouse position after going fullscreen.
  const start=performance.now();
  let origin,closing=false;
  function dismissSaver(event) {
    event.stopImmediatePropagation();
    if(closing) return;
    if(event.type==='pointermove') {
      const point=[event.clientX,event.clientY];
      if(!origin || performance.now()-start<300) {origin=point;return;}
      if(Math.hypot(point[0]-origin[0],point[1]-origin[1])<4) return;
    }
    closing=true;
    window.__TAURI__.core.invoke('saver_close').catch(()=>{closing=false;});
  }
  for(const type of ['keydown','pointerdown','pointermove','wheel','blur'])
    window.addEventListener(type,dismissSaver,true);
}

if(!wallpaperView && invoke) {
  const panel=byId('saver-options'),choice=byId('saver-delay'),preview=byId('saver-preview');
  const note=byId('saver-status');
  panel.hidden=false;
  if(touchApp) {
    choice.closest('.eq-row').hidden=true;
    note.textContent='Выберите Tidelight в системных настройках заставки Android.';
    preview.textContent='Открыть системные настройки';
    preview.onclick=async()=>{
      try {
        await invoke('wallpaper_scene',{scene:visualSettings(),preview:false});
        await invoke('dream_settings');
      } catch(error) {note.textContent=String(error);}
    };
  } else {
    const key='tidelight.saver.delay';
    choice.value=sceneStorage.getItem(key)||'0';
    if(!choice.value) choice.value='0';
    choice.dispatchEvent(new Event('sync'));
    let previous='',chain=Promise.resolve();
    function configure(show=false) {
      const scene={...visualSettings(),paused:false,cover:coverPalette.target};
      const config={scene,minutes:Number(choice.value),preview:show};
      const signature=JSON.stringify(config);
      if(!show && signature===previous) return chain;
      previous=signature;
      chain=chain.then(async()=>{
        try {
          const standalone=await invoke('saver_config',config);
          if(!standalone) sceneStorage.setItem(key,String(config.minutes));
          return standalone;
        } catch(error) {
          previous='';
          note.textContent=String(error);
          return false;
        }
      });
      return chain;
    }
    window.saverUnavailable=()=>{
      choice.value='0';
      choice.dispatchEvent(new Event('sync'));
      note.textContent='Не удалось отслеживать простой. Можно запустить заставку вручную.';
      configure();
    };
    window.saverPreview=()=>configure(true);
    preview.onclick=window.saverPreview;
    choice.onchange=()=>{
      note.textContent=choice.value==='0'?'Автозапуск заставки отключён':'Для выхода нажмите клавишу или сдвиньте мышь.';
      configure();
    };
    window.saverStartup=configure();
    setInterval(()=>{if(choice.value!=='0') configure();},1000);
  }
}
