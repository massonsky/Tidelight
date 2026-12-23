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
  function sync() {
    queued=false;
    const {art,title,...player}=trayAudio.player();
    const volume=appVolume.status;
    player.volume=volume?.level??null;
    player.muted=!!volume?.muted;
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
  window.trayPlayerAction=(kind,value)=>{
    if(kind==='wheel') {
      const delta=Number(value);
      if(delta) appVolume.step(Math.sign(delta)*5*Math.max(1,Math.round(Math.abs(delta)/120)));
    } else if(value==='up'||value==='down') appVolume.step(value==='up'?5:-5);
    else if(value==='mute') byId('app-mute').click();
    else if(['previous','play','next'].includes(value)) byId(value+'-track').click();
  };
  window.syncTrayPlayer();
}
