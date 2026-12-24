// Publish metadata independently of position updates. Decode one small icon
// per cover, and discard slow responses after the player changes tracks.
if(!wallpaperView && invoke && !window.tidelightAndroid) {
  let last='',cover='',caption=null,queued=false,revision=0;
  let visible=false,preview='';
  window.setPopupVisible=show=>{
    visible=show;
    if(show) window.syncTrayPlayer();
  };
  async function artwork(src,title) {
    const id=++revision;
    preview='';
    await invoke('tray_cover',{title,rgba:null});
    if(!src || id!==revision) return;
    const pixels=await artworkPixels(src,32);
    if(id!==revision) return;
    if(typeof document!=='undefined'){
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=32;
      canvas.getContext('2d').putImageData(new ImageData(pixels,32,32),0,0);
      preview=canvas.toDataURL();
      if(visible) window.syncTrayPlayer();
    }
    await invoke('tray_cover',{title,rgba:Array.from(pixels)});
  }
  // Native menu callbacks can wait in the event queue across a session change.
  // Use counters, never embed track titles or process identifiers in actions.
  function target(playing,muted) {
    return [trayAudio.revision,appVolume.revision,Number(playing),Number(muted)].join('-');
  }
  function sync() {
    queued=false;
    window.syncRemoteTarget?.();
    const {art,title,...player}=trayAudio.player();
    const volume=appVolume.status;
    player.volume=volume?.level??null;
    player.backend=volume?.backend??null;
    player.muted=!!volume?.muted;
    player.target=target(player.playing,player.muted);
    const key=JSON.stringify(player);
    if(key!==last) {
      last=key;
      invoke('tray_player',player).catch(error=>{last='';console.warn(error);});
    }
    if(cover!==art||caption!==title) {
      caption=title;
      cover=art;
      artwork(art,title).catch(()=>{}); // Missing artwork leaves the title available.
    }
    if(visible) {
      const state=popupSnapshot();
      state.art=state.art||preview;
      invoke('popup_publish',{state}).catch(console.warn);
    }
  }
  window.syncTrayPlayer=()=>{
    if(queued) return;
    queued=true;
    queueMicrotask(sync);
  };
  let lastWheel=-Infinity,wheelRevision,remainder=0;
  function scrollVolume(delta) {
    if(!Number.isFinite(delta)||!delta) return;
    const now=performance.now();
    // Keep the entire gesture on the control that received its first tick.
    if(now-lastWheel>250) {
      wheelRevision=appVolume.status ? appVolume.revision : null;
      remainder=0;
    }
    lastWheel=now;
    if(!appVolume.status || wheelRevision!==appVolume.revision) return;
    const {backend}=appVolume.status;
    if(backend==='player'||backend==='mixer') {
      // Windows forwards raw WM_MOUSEWHEEL units. One detent is 120 units.
      // Retain fractional movement for high-resolution wheels (24 units per %).
      if(Math.sign(delta)!==Math.sign(remainder)) remainder=0;
      remainder+=delta;
      const points=Math.trunc(remainder/24);
      remainder-=points*24;
      if(points) appVolume.step(points);
    } else {
      appVolume.step(Math.sign(delta)*5*Math.max(1,Math.round(Math.abs(delta)/120)));
    }
  }
  window.trayPlayerAction=(kind,value,expected)=>{
    if(expected!==undefined && expected!==target(trayAudio.player().playing,!!appVolume.status?.muted)) return;
    if(kind==='wheel') {
      scrollVolume(Number(value));
    } else if(value==='up'||value==='down') appVolume.step(value==='up'?5:-5);
    else if(value==='mute') byId('app-mute').click();
    else if(['previous','play','next'].includes(value)) byId(value+'-track').click();
  };
  window.syncTrayPlayer();
}
