// The in-window island and the tray popup have separate lifetimes. Only the
// main window reacts to track changes or shows transient volume feedback.
if(!wallpaperView) window.islandUI=(()=>{
  const dock=byId('island-position'),preview=byId('seek-preview'),range=byId('scrub');
  const level=byId('island-level'),pin='tidelight.island.position';
  const alerts=byId('track-alerts');
  let noticeTimer,volumeTimer,coverRequest=0,trackKey;
  function align() {
    document.body.dataset.anchor=dock.value;
  }
  dock.value=sceneStorage.getItem(pin)||'center';
  if(!dock.value) dock.value='center';
  align();
  dock.onchange=()=>{align();sceneStorage.setItem(pin,dock.value);};
  alerts.checked=sceneStorage.getItem('tidelight.island.alerts')!=='0';
  alerts.onchange=()=>sceneStorage.setItem('tidelight.island.alerts',alerts.checked?'1':'0');

  function track(session,signature) {
    if(trackKey===signature) return;
    const initial=trackKey===undefined;
    trackKey=signature;
    preview.hidden=true;
    clearTimeout(noticeTimer);
    island.classList.remove('track-alert');
    if(initial || !session || !alerts.checked || document.hidden || settings.open || panel.open) return;
    island.classList.add('track-alert');
    noticeTimer=setTimeout(()=>island.classList.remove('track-alert'),2600);
  }

  async function art(img) {
    const request=++coverRequest;
    if(!img) {
      island.style.removeProperty('--glow');
      return;
    }
    animateUI(img,'scale(.79) rotate(-6deg)',420);
    try {
      const tones=await readCover(img.src);
      if(request!==coverRequest) return;
      const rgb=tones.slice(3,6).map(x=>Math.round(x*255));
      island.style.setProperty('--glow','rgba('+rgb.join(',')+',.58)');
    } catch {if(request===coverRequest) island.style.removeProperty('--glow');}
  }

  function volume(state) {
    const source=state.backend==='player'?'Плеер ':state.backend==='mixer'?'Микшер ':'';
    level.textContent=state.muted?'Без звука':source+state.level+'%';
    level.hidden=false;
    island.classList.add('changing-level');
    clearTimeout(volumeTimer);
    volumeTimer=setTimeout(()=>{
      level.hidden=true;
      island.classList.remove('changing-level');
    },1100);
  }

  range.addEventListener('pointermove',e=>{
    if(range.disabled || e.pointerType==='touch' || e.buttons) {
      preview.hidden=true;
      return;
    }
    const rect=range.getBoundingClientRect();
    const ratio=Math.max(0,Math.min(1,(e.clientX-rect.left)/Math.max(1,rect.width)));
    const seconds=Math.floor(ratio*Number(range.max));
    preview.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    preview.style.left=range.offsetLeft+rect.width*ratio+'px';
    preview.hidden=false;
  });
  for(const name of ['pointerleave','pointerdown','blur']) range.addEventListener(name,()=>preview.hidden=true);

  window.addEventListener('keydown',e=>{
    if(e.code!=='KeyU' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || panel.open || settings.open) return;
    const hidden=document.body.classList.toggle('hud-hidden');
    if(hidden) concealHud();
    else revealHud();
  });
  return {art,track,volume};
})();
