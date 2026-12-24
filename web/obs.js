// The Browser Source is read-only and renders a transparent spectrum layer.
function obsScene() {
  const {mode,hue,paused,overlay,appearance,tuning,routes}=visualSettings();
  return {...(globalThis.cinema?.settings?{direction:globalThis.cinema.settings}:{}),mode,hue,paused,overlay,appearance,tuning,routes,cover:coverPalette.target,
    cinematic:globalThis.cinema?.enabled===true};
}

if(!wallpaperView && invoke && !touchApp) {
  const panel=byId('obs-options'),toggle=byId('obs-toggle'),link=byId('obs-link');
  const copy=byId('obs-copy'),status=byId('obs-status');
  let previous='',timer;
  panel.hidden=false;
  async function send(enabled) {
    if(toggle.disabled) return;
    const scene=enabled?obsScene():null;
    const key=JSON.stringify(scene);
    if(key===previous) return;
    toggle.disabled=true;
    try {
      const url=await invoke('obs_output',{scene});
      previous=key;
      toggle.textContent=url?'Остановить передачу':'Запустить передачу';
      link.value=url;
      link.hidden=copy.hidden=!url;
      status.textContent=!url?'Передача выключена':!scene.overlay && !scene.cinematic?
        'Выберите форму эквалайзера для передачи':'Передача включена';
      if(url && !timer) timer=setInterval(()=>send(true),400);
      if(!url) {clearInterval(timer);timer=null;}
    } catch(error) {
      status.textContent=String(error);
    } finally {toggle.disabled=false;}
  }
  toggle.onclick=()=>send(!link.value);
  copy.onclick=async()=>{
    try {
      await navigator.clipboard.writeText(link.value);
      status.textContent='Ссылка скопирована';
    } catch {
      link.focus();
      link.select();
      status.textContent='Скопируйте выделенную ссылку';
    }
  };
}
