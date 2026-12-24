if(!wallpaperView && invoke && !touchApp) {
  const panel=byId('remote-options'),ip=byId('remote-ip'),status=byId('remote-status');
  const toggle=byId('remote-toggle'),allow=byId('remote-allow'),url=byId('remote-url');
  // Publish only a counter. The phone never receives the player or track ID.
  let binding='',target=0;
  function command(operation,value='') {
    if(operation==='start'||operation==='allow'||operation==='status') {
      const current=popupKey();
      if(operation==='start'||current!==binding) {binding=current;target++;}
    }
    return invoke('remote_control',{operation,value,target});
  }
  let running=false,pending='',timer,code='',serial=0,stopping=false;
  panel.hidden=false;
  window.syncRemoteTarget=()=>{
    if(running && !pending && !stopping && popupKey()!==binding) return update('status');
  };
  window.remoteAction=action=>{
    if(!running || stopping) return;
    if(action.startsWith('media:')) {
      const [name,revision]=action.split('@');
      if(revision!==String(target) || binding!==popupKey()) return;
      action=name;
    }
    if(action.startsWith('scene:')) {
      const scene=byId('scene');
      if(scene.disabled) return;
      scene.value=action.slice(6);
      scene.onchange();
    } else window.trayAction(action);
  };
  async function update(operation,value='') {
    // A background poll must never swallow approval or disconnection.
    if(pending && !(operation==='stop' && pending!=='stop') &&
        !(operation==='allow' && pending==='status')) return;
    const current=++serial;
    pending=operation;
    clearTimeout(timer);
    if(operation==='stop') {
      stopping=true;
      allow.hidden=true;
      status.textContent='Отключаем пульт…';
    }
    toggle.disabled=operation==='start'||operation==='stop';
    allow.disabled=operation==='allow';
    try {
      const result=await command(operation,value);
      if(current!==serial) return;
      stopping=false;
      running=!!result;
      code=result?.code||'';
      url.textContent=result?.url||'';
      toggle.textContent=running?'Выключить пульт':'Включить пульт';
      allow.hidden=!code;
      ip.disabled=running;
      ip.dispatchEvent(new Event('sync'));
      if(running) {
        const left=result.expires<60?result.expires+' с':Math.ceil(result.expires/60)+' мин';
        status.textContent=code?'Подтвердите только при совпадении кода на телефоне · '+code+' · '+result.phone:
          result.phone?'Подключено · '+result.phone+' · '+left:'Откройте адрес на телефоне · '+left;
      } else status.textContent='Пульт выключен';
    } catch(error) {
      if(current!==serial) return;
      status.textContent=stopping?'Не удалось подтвердить отключение. Повторите попытку.':String(error);
    }
    finally {
      if(current===serial) {
        pending='';
        toggle.disabled=allow.disabled=false;
        if(running && !stopping) timer=setTimeout(()=>update('status'),binding===popupKey()?900:0);
      }
    }
  }
  panel.addEventListener('toggle',async()=>{
    if(!panel.open || running || pending) return;
    toggle.disabled=true;
    try {
      const addresses=await command('list');
      ip.replaceChildren(...addresses.map(a=>new Option(a,a)));
      ip.dispatchEvent(new Event('sync'));
      toggle.disabled=!addresses.length;
      status.textContent=addresses.length?'Выберите адрес компьютера в сети Wi-Fi':'Нет доступного локального IPv4-адреса';
    } catch(error) {status.textContent=String(error);}
  });
  toggle.onclick=()=>update(running?'stop':'start',ip.value);
  allow.onclick=()=>update('allow',code);
  // A reloaded controller must not leave a previous listener unattended.
  command('stop').catch(()=>{});
}
