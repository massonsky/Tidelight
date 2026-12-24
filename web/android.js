// Android only starts capture in response to a user gesture. Never persist
// a projection token or resume capture on the next launch.
function androidCaptureStopped(reason) {
  captureEpoch++;
  globalThis.recognition?.reset();
  selected='';
  captureError='';
  rhythm.receive(null);
  levels.fill(0);
  equalizer.clear();
  bars.forEach(bar=>bar.style.height='0%');
  updateWave();
  byId('sound').classList.remove('active');
  ambient.setAttribute('aria-pressed','true');
  system.setAttribute('aria-pressed','false');
  message.textContent=reason;
  if(reason && !panel.open) announce(reason);
}

function setupAndroidAudio() {
  document.body.classList.add('android','full');
  byId('source-hint').textContent='Android запросит разрешение на захват. Tidelight анализирует только звук приложений, без микрофона и записи экрана. Некоторые плееры запрещают захват.';
  system.textContent='Звук устройства';
  let waiting=false,checking=false,recheck=false;
  function connected() {
    captureEpoch++;
    selected='system';
    captureError='';
    message.textContent='Ожидание звука…';
    ambient.setAttribute('aria-pressed','false');
    system.setAttribute('aria-pressed','true');
    byId('sound').classList.add('active');
    updateWave();
  }
  // A recreated WebView can attach to an existing consented service. Checking
  // the service must never request permission or keep the FFT awake on pause.
  async function syncCapture() {
    if(waiting || checking || document.hidden) return;
    const epoch=captureEpoch;
    checking=true;
    try {
      const state=await invoke('capture_status');
      if(epoch!==captureEpoch || waiting || document.hidden || !state) return;
      recheck=state.starting;
      if(state.active && !selected) connected();
      else if(!state.active && !state.starting && selected) androidCaptureStopped('Захват остановлен');
    } catch {
      recheck=true;
    } finally { checking=false; }
  }
  document.addEventListener('visibilitychange',syncCapture);
  setInterval(()=>{
    if(recheck || (selected && paused && !panel.open)) syncCapture();
  },1200);
  async function choose(source) {
    if(waiting || source===selected) return;
    captureEpoch++;
    recheck=false;
    waiting=ambient.disabled=system.disabled=true;
    message.textContent=source?'Подтвердите доступ в Android…':'Останавливаем захват…';
    try {
      await invoke('select_source',{source});
      if(!source) return androidCaptureStopped('');
      connected();
    } catch(error) {
      if(source) androidCaptureStopped(String(error));
      else message.textContent=String(error);
      recheck=true;
    } finally {
      waiting=ambient.disabled=system.disabled=false;
      revealHud();
    }
  }
  ambient.onclick=()=>choose('');
  system.onclick=()=>choose('system');
  androidCaptureStopped('');
  syncCapture();
  revealHud();
  window.androidBack=()=>{
    const choices=byId('choices');
    if(!choices.hidden) {
      document.querySelector('.combo[aria-expanded=true]')?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    } else if(settings.open) dismiss(settings);
    else if(panel.open) dismiss(panel);
    else if(!palette.hidden) closePalette();
    else return false;
    return true;
  };
}

// Session access is independent of the user's audio capture choice.
async function readAndroidSession(previous,preferred='') {
  const knownArt=previous?.artId || '';
  try {
    const {access,track,players}=await invoke('media_sessions',{knownArt,preferred});
    if(!access || !track) return {access,track:null};
    if(knownArt && track.artId===knownArt && !track.art) track.art=previous.art;
    return {access,track,players};
  } catch(error) {
    return {access:false,track:null,error:String(error)};
  }
}

function androidSessionStatus({access,track,error}) {
  byId('media-permission').hidden=!!track;
  byId('media-access').hidden=access;
  byId('media-status').textContent=error || (access
    ? 'Включите музыку в плеере, чтобы увидеть трек и обложку.'
    : 'Для управления плеером разрешите Tidelight доступ к уведомлениям. Приложение использует только медиасессии и не читает сообщения.');
}

function setupAndroidMedia(scan) {
  island.hidden=true;
  byId('timeline').after(byId('transport'));
  byId('media-access').onclick=async()=>{
    try {await invoke('media_access');}
    catch(error) {byId('media-status').textContent=String(error);}
  };
  // Return from Android's special access settings or another player.
  document.addEventListener('visibilitychange',scan);
  window.addEventListener('focus',scan);
  scan();
  setInterval(()=>{
    if(byId('media-access').hidden) scan();
  },1100);
}
