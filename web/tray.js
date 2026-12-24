// The main WebView owns the settings even while hidden. Share the same
// actions and choices with the native menu, including user-created presets.
if(!wallpaperView && invoke && !window.tidelightAndroid) {
  const overlay=byId('overlay');
  const options=select=>Array.from(select.options,o=>[o.value,o.text]);
  let queued=false,previous='';
  function sync() {
    queued=false;
    const groups=[
      ['preset',options(picker).filter(([value])=>value),activeName],
      ['source',trayAudio.choices(),trayAudio.current()],
      ['overlay',options(overlay),String(equalizer.style)],
      ['color',modes.map(([name],i)=>[String(i),name]),String(mode)]
    ];
    const key=JSON.stringify([paused,groups]);
    if(previous===key) return;
    previous=key;
    invoke('tray_sync',{paused,groups}).catch(error=>{
      previous='';
      console.warn('Не удалось обновить меню трея',error);
    });
  }
  window.syncTray=()=>{
    if(queued) return;
    queued=true;
    queueMicrotask(sync);
  };
  window.trayAction=(action,target)=>{
    const colon=action.indexOf(':');
    const kind=action.slice(0,colon),value=action.slice(colon+1);
    if(kind==='media'||kind==='wheel') return window.trayPlayerAction(kind,value,target);
    if(kind==='pause') togglePause();
    else if(kind==='wallpaper') byId('wallpaper').click();
    else if(kind==='refresh') refresh();
    else if(kind==='source') trayAudio.choose(value);
    else if(kind==='preset' && [...custom,...genres].some(p=>p.name===value)) selectPreset(value);
    else if(kind==='overlay' && overlay.options[Number(value)]) {
      overlay.value=value;
      overlay.onchange();
    } else if(kind==='color' && modes[Number(value)]) {
      chooseMode(Number(value),false);
      refreshPreset();
    }
    // A second click on the selected native checkbox must keep it selected.
    previous='';
    window.syncTray();
  };
  window.syncTray();
  refresh();
}
