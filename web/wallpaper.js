// A desktop renderer has its own animation clock, but never starts capture,
// persists settings, or owns playback. Plasma loads this page as a local file.
const videoView=location.hash==='#video' && window.parent!==window;
const desktopLabel=videoView?undefined:window.__TAURI__?.window?.getCurrentWindow().label;
const nativeWallpaper=desktopLabel==='wallpaper'||desktopLabel?.startsWith('wallpaper-');
const islandsView=desktopLabel==='islands';
const saverView=desktopLabel==='saver';
const saverThumbnail=desktopLabel==='saver-preview';
if(saverView || saverThumbnail) document.body.classList.add('saver-view');
if(videoView) document.body.classList.add('video-view');
const obsView=location.hash==='#obs' && !window.__TAURI__;
if(obsView) document.body.classList.add('obs','disconnected');
const androidWallpaper=location.hash==='#android-wallpaper';
const wallpaperView=saverView || saverThumbnail || videoView || obsView || androidWallpaper || islandsView || location.hash==='#wallpaper' || nativeWallpaper;
if(islandsView) document.body.classList.add('islands');
// A Control Panel thumbnail reads only visual preferences. It has no
// controller, audio session, metadata, or permission to persist edits.
const thumbnailKeys=new Set(['mode','hue','tidelight.overlay','tidelight.scene.v1',
  'tidelight.effect.v1','tidelight.effects.v1','tidelight.ink.v1','tidelight.routes.v1']);
const sceneStorage=wallpaperView ? {
  getItem(key) {
    if(saverThumbnail && thumbnailKeys.has(key)) {
      try {return localStorage.getItem(key);} catch {}
    }
    return null;
  },
  setItem(){}
} : localStorage;
let wallpaperActive=false;
if(wallpaperView) document.body.classList.add('wallpaper','full');
if(androidWallpaper) document.body.classList.add('android-wallpaper');

function visualSettings() {
  return {...(globalThis.cinema?.settings?{direction:globalThis.cinema.settings}:{}),...(globalThis.cinema?.enabled?{cinematic:true}:{}),routes:modulation.routes,mode,hue,tuning,paused,scene:scenes.cycle.choice,overlay:equalizer.style,appearance:appearance.current,
    glass:lens.options,effects:effects.options};
}
function wallpaperScene() {
  return {desktop:window.wallControls?.desktop(),hud:desktopState(),...visualSettings(),cover:coverPalette.target};
}

function wallpaperRenderer() {
  if(saverThumbnail) {resume();return;}
  const hud=saverView || obsView || androidWallpaper || nativeWallpaper?()=>{}:desktopControls();
  let previous='', repaint=false;
  window.invalidateWallpaper=()=>{previous='';};
  function restoreStill() {
    if(previous && !document.hidden && !window.wallpaperSuspended) {
      repaint=false;
      if(!paused) return;
      if(wallLayout?.clock) wallLayout.sync(motion.matches);
      render();
    }
  }
  window.wallpaperWake=()=>{repaint=true;};
  function receive(data) {
    if(!data) return;
    // Desktop power arrives with the frame. While suspended, only update
    // layout and power so unlocking or changing the policy can wake us.
    // Android pushes settings separately and may not resend them on wake.
    const scene=wallLayout?.receive(data)??data.scene;
    if(window.wallpaperSuspended && !androidWallpaper) return;
    levels.splice(0,7,...data.levels);
    equalizer.bins.set(data.bins);
    if(!androidWallpaper) rhythm.receive(data.features);
    const {hud:state,desktop,...s}=scene;
    if(wallLayout?.clock && s.scene===11 && !motion.matches) s.scene=wallLayout.clock.auto;

    if(!androidWallpaper) scenes.cover(state?.art);
    const signature=JSON.stringify([s,desktop?.layout,desktop?.depth]);
    if(signature===previous) {
      hud(state);
      if(repaint) restoreStill();
      return;
    }
    mode=s.mode;
    hue=s.hue;
    Object.assign(tuning,s.tuning);
    modulation.apply(s.routes,false);
    appearance.apply(s.appearance);
    lens.apply(s.glass);
    effects.apply(s.effects);
    if(!androidWallpaper) coverPalette.transitionTo(s.cover);
    else if(!coverActive()) coverPalette.load('');
    if(s.overlay!==equalizer.style) equalizer.set(s.overlay,!!previous);
    paused=s.paused;
    globalThis.cinema?.options?.(s.direction);
    globalThis.cinema?.configure(s.cinematic===true,!paused && !motion.matches);
    if((s.scene??0)!==scenes.cycle.choice) scenes.set(s.scene,!!previous);
    previous=signature;
    hud(state);
    if(wallLayout?.clock) wallLayout.sync(motion.matches);
    repaint=!!window.wallpaperSuspended || document.hidden;
    if(!repaint) render();
    resume();
  }
  if(androidWallpaper) {
    window.wallpaperVisible=visible=>{
      const waking=visible && window.wallpaperSuspended;
      window.wallpaperSuspended=!visible;
      if(waking) restoreStill();
      resume();
    };
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden) restoreStill();
    });
    window.wallpaperAudio=frame=>{
      const end=levels.length+equalizer.bins.length;
      if(frame && (frame.length===end || frame.length===end+8)) {
        levels.splice(0,levels.length,...frame.slice(0,levels.length));
        equalizer.bins.set(frame.slice(levels.length,end));
        rhythm.receive(frame.slice(end));
      } else {
        rhythm.receive(null);
        levels.fill(0);
        equalizer.bins.fill(0);
      }
    };
    window.wallpaperSettings=scene=>receive({scene,levels:levels.slice(),bins:equalizer.bins});
    window.wallpaperCover=src=>{scenes.cover(src);if(coverActive()) coverPalette.load(src);};
    return;
  }
  const ipc=window.__TAURI__?.core.invoke;
  let timer,pending=false,epoch=0;
  function schedule(elapsed) {
    // Suspended but still visible views need power updates to detect unlock.
    // Hidden WebViews have a visibility event and need no polling at all.
    if(document.hidden) return;
    const interval=window.wallpaperSuspended?450:wallLayout?.covered?150:
      paused?120:wallLayout?.conserve?66:33;
    timer=setTimeout(refreshFrame,Math.max(0,interval-elapsed));
  }
  function refreshFrame() {
    if(pending || document.hidden) return;
    pending=true;
    const token=epoch,start=performance.now();
    const current=()=>token===epoch&&!document.hidden;
    function finish() {
      pending=false;
      if(document.hidden) return;
      if(token!==epoch) return refreshFrame();
      schedule(performance.now()-start);
    }
    if(ipc) {
      ipc(saverView?'saver_frame':'wallpaper_frame').then(data=>{
        if(current()) receive(data);
      }).catch(()=>{}).finally(finish);
      return;
    }
    // XHR supports local files in Qt WebEngine. The state file is replaced
    // atomically in the user's private runtime directory.
    const request=new XMLHttpRequest();
    request.open('GET','state.json?t='+Date.now());
    request.timeout=1500;
    request.responseType='json';
    request.onload=()=>{
      if(!current()) return;
      if(obsView) document.body.classList.toggle('disconnected',!request.response);
      receive(request.response);
    };
    if(obsView) request.onerror=request.ontimeout=()=>{
      if(current()) document.body.classList.add('disconnected');
    };
    request.onloadend=finish;
    try {request.send();} catch {finish();}
  }
  document.addEventListener('visibilitychange',()=>{
    epoch++;
    clearTimeout(timer);
    repaint=true;
    if(!document.hidden) refreshFrame();
  });
  refreshFrame();

}

async function wallpaperControls() {
  window.wallpaperAction=desktopAction;
  const button=byId('wallpaper');
  if(!invoke) {button.hidden=true;return;}
  if(window.tidelightAndroid) return androidWallpaperControls(button);
  if(await window.saverStartup) return;
  let previous='', updating=false, retryAt=0, generation=0;
  function display(active) {
    wallpaperActive=active;
    button.setAttribute('aria-pressed',String(active));
    const label=active?'Вернуть прежние обои':'Поместить на фон';
    button.setAttribute('aria-label',label);
    button.dataset.tip=label+' (B)';
  }
  let manual=false;
  async function apply(scene) {
    ++generation;
    retryAt=0;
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
      if(!wallpaperActive && window.wallControls) await window.wallControls.detect();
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
        if(window.wallControls) await window.wallControls.detect();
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
    const token=generation;
    const now=Date.now();
    if(now<retryAt) return;
    updating=true;
    try {
      await window.wallControls?.poll?.(now);
      if(token!==generation||!wallpaperActive||button.disabled) return;
      const scene=wallpaperScene(), key=JSON.stringify(scene);
      if(key===previous) {retryAt=0;return;}
      await invoke('wallpaper_update',{scene});
      if(token===generation) {previous=key;retryAt=0;}
    } catch(error) {
      if(token===generation) {
        if(!retryAt) announce(String(error));
        retryAt=now+3000;
      }
    } finally {updating=false;}
  },120);
}
if(!videoView) document.addEventListener('DOMContentLoaded',wallpaperView?wallpaperRenderer:wallpaperControls);


// Pass only visual values to the service, never track details or artwork.
function androidWallpaperControls(button) {
  let saved='', sending=false, queued=null, completion;
  button.setAttribute('aria-label','Предпросмотр живых обоев');
  button.removeAttribute('aria-pressed');
  button.removeAttribute('data-tip');
  async function drain() {
    while(queued) {
      const {key,preview}=queued;
      queued=null;
      if(!preview && saved===key) continue;
      try {
        await invoke('wallpaper_scene',{scene:JSON.parse(key),preview});
        saved=key;
      } catch(error) {
        if(preview) announce(String(error));
      }
    }
    sending=false;
  }
  function save(preview=false) {
    const scene=visualSettings();
    if(window.wallControls) scene.desktop=window.wallControls.desktop();
    const key=JSON.stringify(scene);
    if(!sending && !preview && saved===key) return;
    // Visibility changes can arrive while the plugin is writing. Keep only
    // the latest snapshot, preserving a pending user request for preview.
    queued={key,preview:preview || !!queued?.preview};
    if(!sending) {
      sending=true;
      completion=drain();
    }
    return completion;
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
