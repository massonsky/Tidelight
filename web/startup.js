// Login registration belongs to the OS. Only the last successful wallpaper
// selection and the one-time invitation are stored with the visual settings.
async function setupStartup(restore) {
  const dialog=byId('welcome'), first=byId('login-first'), setting=byId('login-enabled');
  const next=byId('login-continue'), error=byId('login-error');
  const seen='tidelight.welcome.v1';
  const report=(el,text)=>{el.textContent=text;el.hidden=!text;};
  let enabled=false,login=false;
  byId('startup-setting').hidden=false;
  setting.disabled=true;
  try {
    [enabled,login]=await invoke('startup',{enabled:null});
  } catch(e) {
    report(error,String(e));
    await invoke('startup_error');
    return;
  }
  setting.checked=enabled;
  setting.disabled=false;
  async function save(value,output) {
    report(output,'');
    setting.disabled=first.disabled=next.disabled=true;
    try {
      [enabled]=await invoke('startup',{enabled:value});
      if(enabled!==value) throw new Error('Система не подтвердила изменение автозапуска.');
      return true;
    } catch(e) {
      report(output,String(e));
      return false;
    } finally {
      setting.checked=enabled;
      setting.disabled=first.disabled=next.disabled=false;
    }
  }
  setting.onchange=()=>save(setting.checked,error);
  if(login) {
    if(enabled && sceneStorage.getItem('tidelight.wallpaper')==='1') await restore();
    return;
  }
  if(sceneStorage.getItem(seen)) return;
  sceneStorage.setItem(seen,'1');
  if(enabled) return;
  first.checked=false;
  dialog.oncancel=e=>{if(next.disabled) e.preventDefault();};
  next.onclick=async()=>{
    if(!first.checked || await save(true,byId('welcome-error'))) dialog.close();
  };
  dialog.showModal();
  animateUI(dialog,'translateY(12px) scale(.96)',320);
}
window.addEventListener('keydown',event=>{
  if(document.getElementById('welcome').open) event.stopImmediatePropagation();
},true);
