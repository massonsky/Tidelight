// A desktop renderer has its own animation clock, but never starts capture,
// persists settings, or owns playback. Plasma loads this page as a local file.
const desktopLabel=window.__TAURI__?.window?.getCurrentWindow().label;
const islandsView=desktopLabel==='islands';
const androidWallpaper=location.hash==='#android-wallpaper';
const wallpaperView=androidWallpaper || islandsView || location.hash==='#wallpaper' || desktopLabel==='wallpaper';
if(islandsView) document.body.classList.add('islands');
const sceneStorage=wallpaperView ? {getItem:()=>null,setItem:()=>{}} : localStorage;
let wallpaperActive=false;
if(wallpaperView) document.body.classList.add('wallpaper','full');
if(androidWallpaper) document.body.classList.add('android-wallpaper');

function visualSettings() {
  return {mode,hue,tuning,paused,overlay:equalizer.style,appearance:appearance.current,
    glass:lens.options,effects:effects.options};
}
function wallpaperScene() {
  return {hud:desktopState(),...visualSettings(),cover:coverPalette.target};
}

function wallpaperRenderer() {
  const hud=androidWallpaper || desktopLabel==='wallpaper'?()=>{}:desktopControls();
  let previous='', pending=false;
  function receive(data) {
    if(!data) return;
    levels.splice(0,7,...data.levels);
    equalizer.bins.set(data.bins);
    const {hud:state,...s}=data.scene;

    const signature=JSON.stringify(s);
    if(signature===previous) return hud(state);
    mode=s.mode;
    hue=s.hue;
    Object.assign(tuning,s.tuning);
    appearance.apply(s.appearance);
    lens.apply(s.glass);
    effects.apply(s.effects);
    if(!androidWallpaper) coverPalette.transitionTo(s.cover);
    else if(!coverActive()) coverPalette.load('');
    if(s.overlay!==equalizer.style) equalizer.set(s.overlay,!!previous);
    paused=s.paused;
    previous=signature;
    hud(state);
    render();
    resume();
  }
  if(androidWallpaper) {
    window.wallpaperVisible=visible=>{
      window.wallpaperSuspended=!visible;
      resume();
    };
    window.wallpaperAudio=frame=>{
      if(frame && frame.length===levels.length+equalizer.bins.length) {
        levels.splice(0,levels.length,...frame.slice(0,levels.length));
        equalizer.bins.set(frame.slice(levels.length));
      } else {
        levels.fill(0);
        equalizer.bins.fill(0);
      }
    };
    window.wallpaperSettings=scene=>receive({scene,levels:levels.slice(),bins:equalizer.bins});
    window.wallpaperCover=src=>{if(coverActive()) coverPalette.load(src);};
    return;
  }
  const ipc=window.__TAURI__?.core.invoke;
  function refreshFrame() {
    if(pending) return;
    pending=true;
    if(ipc) {
      ipc('wallpaper_frame').then(receive).finally(()=>pending=false);
      return;
    }
    // XHR supports local files in Qt WebEngine. The state file is replaced
    // atomically in the user's private runtime directory.
    const request=new XMLHttpRequest();
    request.open('GET','state.json?t='+Date.now());
    request.responseType='json';
    request.onload=()=>receive(request.response);
    request.onloadend=()=>pending=false;
    request.send();
  }
  refreshFrame();
  setInterval(refreshFrame,33);
}

async function wallpaperControls() {
  window.wallpaperAction=desktopAction;
  const button=byId('wallpaper');
  if(!invoke) {button.hidden=true;return;}
  if(window.tidelightAndroid) return androidWallpaperControls(button);
  let previous='', updating=false;
  function display(active) {
    wallpaperActive=active;
    button.setAttribute('aria-pressed',String(active));
    const label=active?'Вернуть прежние обои':'Поместить на фон';
    button.setAttribute('aria-label',label);
    button.dataset.tip=label+' (B)';
  }
  let manual=false;
  async function apply(scene) {
    await invoke('wallpaper_mode',{scene});
    display(!!scene);
    previous=JSON.stringify(scene);
  }
  button.onclick=async()=>{
    if(button.disabled) return;
    manual=true;
    button.disabled=true;
    closePalette();
    hideHelp();
    try {
      if(fullscreen) await toggleFullscreen();
      const scene=wallpaperActive?null:wallpaperScene();
      await apply(scene);
      sceneStorage.setItem('tidelight.wallpaper',scene?'1':'0');
      if(scene) sceneStorage.setItem('tidelight.wallpaper.paused',scene.paused?'1':'0');
      if(!scene) announce('Прежние обои восстановлены');
      else if(!document.hidden) await appWindow.minimize();
    } catch(error) {
      announce(String(error));
    } finally {button.disabled=false;}
  };
  window.addEventListener('keydown',e=>{
    if(e.code==='KeyB' && !e.repeat && !e.altKey && !e.metaKey && !e.ctrlKey &&
        !settings.open && !panel.open) button.click();
  });
  display(await invoke('wallpaper_active'));
  await setupStartup(async()=>{
    if(wallpaperActive||manual) return;
    if(sceneStorage.getItem('tidelight.wallpaper.paused')==='1'&&!paused) togglePause();
    restoreAudioSource();
    // Plasma and Explorer can finish signing in after the tray icon appears.
    for(const delay of [0,1000,2000,4000,8000]) {
      if(delay) await new Promise(resolve=>setTimeout(resolve,delay));
      if(manual) return;
      button.disabled=true;
      try {
        await apply(wallpaperScene());
        return;
      } catch(error) {
        if(delay===8000) {
          await invoke('startup_error');
          announce(String(error));
        }
      } finally {button.disabled=false;}
    }
  });
  setInterval(async()=>{
    if(!wallpaperActive || updating || button.disabled) return;
    const scene=wallpaperScene(), key=JSON.stringify(scene);
    if(key===previous) return;
    updating=true;
    try {
      await invoke('wallpaper_update',{scene});
      previous=key;
    } finally {updating=false;}
  },120);
}
document.addEventListener('DOMContentLoaded',wallpaperView?wallpaperRenderer:wallpaperControls);


// Pass only visual values to the service, never track details or artwork.
function androidWallpaperControls(button) {
  let saved='', sending=false;
  button.setAttribute('aria-label','Предпросмотр живых обоев');
  button.removeAttribute('aria-pressed');
  button.removeAttribute('data-tip');
  async function save(preview=false) {
    if(sending && !preview) return;
    const scene=visualSettings(), key=JSON.stringify(scene);
    if(!preview && saved===key) return;
    sending=true;
    try {
      await invoke('wallpaper_scene',{scene,preview});
      saved=key;
    } catch(error) {
      if(preview) announce(String(error));
    } finally {sending=false;}
  }
  button.onclick=async()=>{
    if(button.disabled) return;
    button.disabled=true;
    closePalette();
    await save(true);
    button.disabled=false;
  };
  save();
  setInterval(()=>{if(!document.hidden) save();},500);
  document.addEventListener('visibilitychange',()=>{if(document.hidden) save();});
}
