async function setupUpdates(invoke,storage,get) {
  if(!await invoke('update_enabled')) return;
  const key='tidelight.update-check.v1';
  const config=get('update-options'),auto=get('update-auto'),note=get('update-status');
  const check=get('update-check'),install=get('update-install');
  let version=null;
  config.hidden=false;
  try {auto.checked=storage.getItem(key)==='1';} catch {}
  async function request(apply) {
    if(check.disabled || (apply&&!version)) return;
    // A new check clears the pending package in Rust even if the feed is offline.
    if(!apply) {
      version=null;
      install.hidden=true;
    }
    check.disabled=install.disabled=true;
    note.textContent=apply?'Загрузка и проверка подписи…':'Проверка обновлений…';
    try {
      version=await invoke('signed_update',{install:apply?version:null});
      note.textContent=version?'Доступна версия '+version:'Установлена актуальная версия';
    } catch(error) {note.textContent=String(error);}
    finally {
      install.hidden=!version;
      check.disabled=install.disabled=false;
    }
  }
  check.onclick=()=>request(false);
  install.onclick=()=>request(true);
  auto.onchange=()=>{
    try {storage.setItem(key,auto.checked?'1':'0');} catch {}
    if(auto.checked) request(false);
  };
  if(auto.checked) await request(false);
}
if(!wallpaperView && !touchApp && invoke) setupUpdates(invoke,sceneStorage,byId).catch(console.warn);
