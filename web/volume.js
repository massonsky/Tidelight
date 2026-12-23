// Bind to the matched application, independently of the visualization's
// capture mode. A system capture must never become a master-volume target.
const appVolume=(()=>{
  const bar=byId('titlebar'), row=byId('volume-row');
  const slider=byId('app-volume'), mute=byId('app-mute');
  const value=byId('volume-value'), waves=byId('sound-waves');
  const help=byId('volume-help');
  help.onclick=()=>togglePanel();
  let revision=0,target=null, state=null, held=null, remainder=0;

  function paint(reason='Громкость приложения недоступна') {
    window.syncTrayPlayer?.();
    const level=state?.level ?? 0, muted=state?.muted ?? false;
    slider.disabled=mute.disabled=!state;
    slider.value=level;
    paintRange(slider);
    value.textContent=state ? level+'%' : '—';
    row.title=state ? '' : reason;
    help.hidden=!!state;
    help.textContent=reason+' · Выбрать источник';
    slider.hidden=mute.hidden=value.hidden=!state;
    slider.setAttribute('aria-valuetext',value.textContent);
    mute.setAttribute('aria-pressed',String(muted));
    mute.dataset.tip=muted?'Включить звук':'Отключить звук';
    mute.setAttribute('aria-label',mute.dataset.tip+' приложения');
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
      const result=await invoke('app_volume',{pid:t.pid,app:t.app,...change});
      if(t!==target || t.pending) return;
      state=result;
      paint();
    } catch(error) {
      if(t!==target || t.pending) return;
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
    paint();
    target.pending={...target.pending,...patch};
    schedule(target);
  }
  function bind(source,session) {
    const pid=source?.pid || session?.pid || null;
    const app=session?.app || source?.app || source?.name || '';
    const key=source || session ? JSON.stringify([pid,app,source?.id,session?.id]) : null;
    if(key!==(target?.key ?? null)) {
      revision++;
      clearTimeout(target?.timer);
      target=key ? {key,pid,app} : null;
      state=null;
      remainder=0;
      paint('Проверяем звук');
    }
    if(target && !target.pending && !held) flush(target);
  }
  function adjust(level) {
    change({level:Math.max(0,Math.min(100,level)),muted:false});
  }
  mute.onclick=()=>{if(state) change({muted:!state.muted});};
  slider.onpointerdown=()=>{held=target;};
  slider.oninput=()=>{
    if(!held || held===target) adjust(slider.valueAsNumber);
    else paint();
  };
  for(const event of ['pointerup','pointercancel','blur']) {
    window.addEventListener(event,()=>{if(held) {held=null;slider.blur();}});
  }
  bar.addEventListener('wheel',e=>{
    if(!state || !e.deltaY || e.ctrlKey || e.metaKey) return;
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
