// Bind to the matched application, independently of the visualization's
// capture mode. A system capture must never become a master-volume target.
const appVolume=(()=>{
  const bar=byId('titlebar'), row=byId('volume-row');
  const slider=byId('app-volume'), mute=byId('app-mute');
  const value=byId('volume-value'), waves=byId('sound-waves');
  const help=byId('volume-help');
  help.onclick=()=>togglePanel();
  let revision=0,target=null, state=null, held=null, remainder=0;
  let lastWheel=-Infinity, wheelRevision=0;

  function paint(reason='Громкость приложения недоступна') {
    window.syncTrayPlayer?.();
    const level=state?.level ?? 0, muted=state?.muted ?? false;
    slider.disabled=mute.disabled=!state;
    slider.value=level;
    paintRange(slider);
    value.textContent=state ? level+'%' : '—';
    const player=state?.backend==='player', mixer=state?.backend==='mixer';
    const low=state?.mixerMin,high=state?.mixerMax;
    const range=Number.isFinite(low)&&Number.isFinite(high) && low!==high;
    const detail=player && Number.isFinite(high)
      ?'Микшер '+(range?low+'–':'')+high+'%'
      :mixer && range?'Потоки '+low+'–'+high+'%':'';
    value.dataset.source=player?'Плеер':mixer?'Микшер':'';
    value.dataset.detail=detail;
    const label=player?'Громкость плеера'+(detail?' · '+detail:''):
      mixer?'Микшер Windows · '+(detail?detail+' · ':'')+'внутреннюю громкость задаёт плеер':'Громкость приложения';
    row.title=state ? label : reason;
    slider.title=slider.dataset.tip=label;
    slider.setAttribute('aria-label',label);
    help.hidden=!!state;
    help.textContent=reason+' · Выбрать источник';
    slider.hidden=mute.hidden=value.hidden=!state;
    slider.setAttribute('aria-valuetext',value.textContent);
    mute.setAttribute('aria-pressed',String(muted));
    mute.dataset.tip=muted?'Включить звук':'Отключить звук';
    if(player || mixer) mute.dataset.tip+=' приложения в микшере Windows';
    mute.setAttribute('aria-label',mute.dataset.tip+(player || mixer?'':' приложения'));
    waves.setAttribute('d',muted?'M16 10l5 5m0-5-5 5':
      level===0?'':level<50?'M16 9q3 3 0 6':'M16 9q3 3 0 6M19 6q6 6 0 12');
  }

  // Serialize reads and writes per target. Merge rapid wheel and drag events
  // into the latest requested values without losing an intervening mute.
  async function flush(t) {
    if(t!==target || t.busy) return;
    t.busy=true;
    const change=t.pending;
    t.pending=null;
    try {
      const result=await invoke('app_volume',{pid:t.pid,generation:t.generation,app:t.app,title:t.title,...change});
      if(t!==target || t.pending) return;
      if(!change && held===revision) return;
      if(state && state.backend!==result.backend) revision++;
      state=result;
      paint();
    } catch(error) {
      if(t!==target || (!change && t.pending)) return;
      // A queued drag or mute still refers to the failed player control.
      if(change && change.backend==='player') t.pending=null;
      if(t.pending) return;
      // Reconnection may select a different control for the same track.
      // Invalidate any drag still in progress in the tray popup.
      if(state) revision++;
      state=null;
      paint(String(error));
      if(change) announce(String(error));
    } finally {
      t.busy=false;
      if(t===target && t.pending) schedule(t);
    }
  }
  function schedule(t) {
    if(t.timer || t.busy) return;
    t.timer=setTimeout(()=>{t.timer=null;flush(t);},50);
  }
  function change(patch) {
    if(!target || !state) return;
    Object.assign(state,patch);
    window.islandUI?.volume(state);
    paint();
    target.pending={backend:state.backend,...target.pending,...patch};
    schedule(target);
  }
  function bind(source,session) {
    const pid=source?.pid || session?.pid || null;
    const generation=source?.generation ?? null;
    const app=session?.app || source?.app || source?.name || '';
    const title=session?.title || '';
    const key=source || session ? JSON.stringify([pid,generation,app,source?.id,session?.id,session?.transportKey,title]) : null;
    if(key!==(target?.key ?? null)) {
      revision++;
      clearTimeout(target?.timer);
      target=key ? {key,pid,generation,app,title} : null;
      state=null;
      remainder=0;
      paint('Проверяем звук');
    }
    if(target && !target.pending && held!==revision) flush(target);
  }
  function adjust(level) {
    change({level:Math.max(0,Math.min(100,level)),muted:false});
  }
  let press=null;
  const holdMute=()=>{press={revision,muted:state?.muted};};
  mute.onpointerdown=holdMute;
  mute.onkeydown=e=>{if(!e.repeat && (e.key===' '||e.key==='Enter')) holdMute();};
  mute.onpointercancel=mute.onblur=()=>{press=null;};
  mute.onclick=()=>{
    const start=press;
    press=null;
    if(!state || (start && (start.revision!==revision || start.muted!==state.muted))) return;
    change({muted:!state.muted});
  };
  slider.onpointerdown=()=>{held=revision;};
  slider.oninput=()=>{
    if(held===null || held===revision) adjust(slider.valueAsNumber);
    else paint();
  };
  for(const event of ['pointerup','pointercancel','blur']) {
    window.addEventListener(event,()=>{if(held!==null) {held=null;slider.blur();}});
  }
  bar.addEventListener('wheel',e=>{
    if(!e.deltaY || e.ctrlKey || e.metaKey) return;
    const now=e.timeStamp ?? Date.now();
    // Keep inertial scrolling on the original player, even when a scan
    // discovers the Windows mixer or a different app during the gesture.
    if(now-lastWheel>250 || now<lastWheel) {
      wheelRevision=revision;
      remainder=0;
    }
    lastWheel=now;
    if(!state || wheelRevision!==revision) return;
    e.preventDefault();
    // One detent is 5%; accumulate small deltas from high-resolution touchpads.
    if(Math.sign(remainder)!==Math.sign(e.deltaY)) remainder=0;
    remainder+=e.deltaMode || Math.abs(e.deltaY)>=50 ? Math.sign(e.deltaY)*100 : e.deltaY;
    const steps=Math.trunc(remainder/20);
    remainder-=steps*20;
    if(steps) adjust(state.level-steps);
  },{passive:false});
  function step(delta) {
    if(state && Number.isFinite(delta)) adjust(state.level+delta);
  }
  return {bind,step,get revision(){return revision;},get active(){return !!target;},get status(){return state;}};
})();
