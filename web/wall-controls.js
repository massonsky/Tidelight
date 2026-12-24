if(!wallpaperView && invoke) window.wallControls=(()=>{
  const key='tidelight.displays.v1';
  const options=byId('wall-options'),layout=byId('wall-layout'),screen=byId('wall-screen');
  const preset=byId('wall-preset'),info=byId('wall-info'),depth=byId('wall-depth');
  const eco=byId('wall-eco'),suspend=byId('wall-suspend');
  let displays=[],names={},saved={};
  try {saved=JSON.parse(sceneStorage.getItem(key))||{};} catch {}
  layout.value=['individual','span'].includes(saved.layout)?saved.layout:'mirror';
  depth.value=saved.depth??35;
  eco.checked=saved.eco!==false;
  suspend.checked=saved.suspend!==false;
  names=saved.names||{};
  options.hidden=false;
  if(touchApp) {
    layout.closest('.eq-row').hidden=true;
    suspend.closest('label').hidden=eco.closest('label').hidden=info.hidden=true;
  }
  function state() {
    return {layout:layout.value,depth:depth.valueAsNumber,eco:eco.checked,suspend:suspend.checked};
  }
  function save() {
    sceneStorage.setItem(key,JSON.stringify({...state(),names}));
    refresh();
  }
  function refresh() {
    byId('wall-depth-value').textContent=depth.value+'%';
    paintRange(depth);
    byId('wall-assignments').hidden=layout.value!=='individual';
    const selected=names[screen.value];
    preset.replaceChildren(new Option('Текущая сцена',''),...[...custom,...genres].map(p=>new Option(p.name,p.name)));
    preset.value=[...custom,...genres].some(p=>p.name===selected)?selected:'';
    preset.disabled=!displays.length;
    preset.dispatchEvent(new Event('sync'));
    info.textContent=displays.length>1?'Мониторов · '+displays.length:'Для разных сцен и панорамы подключите второй экран.';
  }
  // During docking, the OS may briefly report zero displays or a partial
  // layout. Confirm a change before resizing windows or rebuilding the menu.
  let revision=0,signature='',candidate='',busy=false,due=0,failed=false;
  async function detect(background=false) {
    if(touchApp) return refresh();
    const token=++revision;
    try {
      const next=await invoke('wallpaper_displays');
      if(token!==revision) return;
      if(!next?.length || next.some(d=>!(d.w>0 && d.h>0))) throw Error('Нет экранов');
      const key=JSON.stringify(next);
      if(background && key!==signature && key!==candidate) {
        candidate=key;
        return;
      }
      candidate='';
      if(signature===key) {
        if(failed || !background) refresh();
        failed=false;
        return;
      }
      failed=false;
      signature=key;
      const old=screen.value;
      displays=next;
      screen.replaceChildren(...next.map((d,i)=>new Option((i+1)+' · '+(d.name||'Экран')+' · '+d.w+'×'+d.h,d.id)));
      if(next.some(d=>d.id===old)) screen.value=old;
      screen.dispatchEvent(new Event('sync'));
      refresh();
    } catch {
      if(token!==revision) return;
      candidate='';
      failed=true;
      info.textContent='Не удалось получить список экранов';
    }
  }
  async function poll(now) {
    if(touchApp || busy || now<due) return;
    busy=true;
    try {await detect(true);}
    finally {
      due=now+(candidate?500:3000);
      busy=false;
    }
  }
  function desktop() {
    if(touchApp) return {depth:depth.valueAsNumber};
    return {...state(),displays:displays.map(d=>{
      const item=[...custom,...genres].find(p=>p.name===names[d.id]);
      if(!item || layout.value!=='individual') return d;
      const {name,...preset}=item;
      return {...d,preset};
    })};
  }
  options.ontoggle=()=>{if(options.open) detect();};
  layout.onchange=eco.onchange=suspend.onchange=depth.oninput=save;
  screen.onchange=refresh;
  preset.onchange=()=>{names[screen.value]=preset.value;save();};
  detect();
  return {desktop,refresh,detect,poll};
})();
