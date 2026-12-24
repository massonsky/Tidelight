// Keep playback and persistence in the controller, including when it is hidden.
const desktopFields=['track-chip','transport','island-time','playback','volume-row','app-volume',
  'app-mute','volume-value','volume-help','previous-track','play-track','next-track','scrub'];
let thumbnailSource='',thumbnail='';
function desktopThumbnail(img) {
  if(img.hidden || !img.naturalWidth) return '';
  if(img.src!==thumbnailSource) {
    thumbnailSource=img.src;
    thumbnail='';
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=64;
    try {
      canvas.getContext('2d').drawImage(img,0,0,64,64);
      thumbnail=canvas.toDataURL('image/jpeg',.8);
    } catch { /* Cross-origin artwork can be displayed but not exported. */ }
  }
  return thumbnail;
}
function desktopState() {
  const chip=byId('track-chip'),time=byId('island-time');
  return {
    key:popupKey(),
    theme:globalThis.uiTheme?.snapshot,
    art:chip.hidden?'':desktopThumbnail(chip.querySelector('img')),
    title:chip.querySelector('b').textContent,artist:chip.querySelector('small').textContent,
    audio:!!selected&&!captureError,
    start:time.firstElementChild.textContent,end:time.lastElementChild.textContent,
    volume:byId('volume-value').textContent,
    volumeSource:byId('volume-value').dataset.source,
    volumeDetail:byId('volume-value').dataset.detail,
    play:byId('play-track').querySelector('path').getAttribute('d'),
    sound:byId('sound-waves').getAttribute('d'),
    fields:desktopFields.map(id=>{
      const el=byId(id);
      return [el.hidden,!!el.disabled,el.value,el.max,el.dataset.tip];
    })
  };
}

// Avoid applying a drag to a different media session or output stream.
function popupKey() {
  return trayAudio.revision+'-'+appVolume.revision;
}
function popupSnapshot() {
  const state=desktopState();
  if(state.fields[0][0]) state.title=state.artist='';
  state.fields=state.fields.map((row,i)=>[desktopFields[i],...row]).slice(1);
  const style=document.documentElement.style;
  state.alpha=style.getPropertyValue('--glass-alpha');
  state.blur=style.getPropertyValue('--glass-blur');
  state.muted=!!appVolume.status?.muted;
  state.help=byId('volume-help').textContent;
  return state;
}

function desktopAction(message) {
  const [id,arg,key]=message.split(':'), value=Number(arg);
  if(['app-mute','previous-track','play-track','next-track','scrub','app-volume','wheel'].includes(id)) {
    if(!key || key!==popupKey()) return;
    if(id==='wheel' && !Number.isFinite(value)) return;
  }
  if(id==='open') return;
  if(id==='color') {
    if(modes[value]) chooseMode(value);
  } else if(id==='wheel') {
    island.dispatchEvent(new WheelEvent('wheel',{deltaY:value}));
  } else if(id==='scrub'||id==='app-volume') {
    const input=byId(id);
    if(input.disabled||!Number.isFinite(value)) return;
    input.value=value;
    input.oninput();
    input.onchange?.();
  } else if(['sound','tune','wallpaper','full','pause','eq-next','app-mute',
    'previous-track','next-track','play-track'].includes(id)) {
    if((id==='sound' && panel.open)||(id==='tune' && settings.open)) return;
    byId(id).click();
  }
}

function desktopControls() {
  let last='',held=null,over=null,inside=false,boxes='';
  const ipc=window.__TAURI__?.core.invoke;
  const send=action=>ipc?ipc('desktop_action',{action}):console.log('action:'+action);
  let displayed='',grab=null;
  const media=(id,value='')=>{
    const key=grab??displayed;
    if(key) send(id+':'+value+':'+key);
  };
  const background=byId('wallpaper');
  background.setAttribute('aria-pressed','true');
  background.dataset.tip='Вернуть прежние обои';
  for(const id of ['sound','tune','full','wallpaper','pause','eq-next']) byId(id).onclick=()=>send(id);
  for(const id of ['play-track','previous-track','next-track','app-mute']) {
    byId(id).onpointerdown=()=>{grab=displayed;};
    byId(id).onclick=()=>media(id);
  }
  byId('track-chip').onclick=byId('volume-help').onclick=()=>send('sound');
  byId('drag').onclick=()=>send('open');
  [...palette.children].forEach((button,i)=>button.onclick=()=>{send('color:'+i);closePalette();});
  island.addEventListener('wheel',e=>media('wheel',Math.sign(e.deltaY)*100));
  for(const id of ['scrub','app-volume']) {
    const input=byId(id);
    input.onpointerdown=()=>{grab=displayed;};
    input.oninput=()=>{
      paintRange(input);
      if(id==='app-volume') media(id,input.value);
    };
    if(id==='scrub') input.onchange=()=>media(id,input.value);
  }
  // Native range change can follow pointerup in the same task.
  for(const event of ['pointerup','pointercancel','blur']) {
    window.addEventListener(event,()=>{setTimeout(()=>{grab=null;},0);});
  }
  function regions() {
    const rects=[];
    if(!document.body.matches('.idle,.away')) {
      for(const el of [island,byId('hud'),palette,help]) {
        if(el.hidden||el===help&&!help.classList.contains('visible')) continue;
        const r=el.getBoundingClientRect();
        rects.push([r.left,r.top,r.right,r.bottom].map(Math.round));
      }
    }
    const key=JSON.stringify(rects);
    if(key!==boxes) {
      boxes=key;
      if(!ipc) console.log('regions:'+key);
    }
  }
  if(!ipc) setInterval(regions,75);
  else {
    let pending=false,active=false,change=null,position='',pressed=false;
    window.addEventListener('pointerdown',()=>pressed=true);
    for(const event of ['pointerup','pointercancel','blur']) window.addEventListener(event,()=>pressed=false);
    setInterval(async()=>{
      if(pending) return;
      pending=true;
      try {
        const [x,y]=await ipc('desktop_cursor',{interactive:change});
        change=null;
        if(position!==x+','+y) {
          position=x+','+y;
          if(x<0||y<0||x>=innerWidth||y>=innerHeight) leaveWindow();
          else revealHud({target:document.elementFromPoint(x,y)});
        }
        regions();
        const hit=pressed||JSON.parse(boxes).some(([l,t,r,b])=>x>=l&&x<=r&&y>=t&&y<=b);
        if(active!==hit) change=active=hit;
      } finally {pending=false;}
    },42);
  }
  // Plasma owns the pointer. Translate its logical coordinates to the same
  // controls used by the WebView, retaining a slider grab outside its bounds.
  window.desktopPointer=([kind,x,y,delta])=>{
    if(kind==='move'||kind==='drag') window.wallpaperPoint?.(x/innerWidth,y/innerHeight);
    if(kind==='leave') window.wallpaperPoint?.(.5,.5);
    if(kind==='leave') {
      held=null;inside=false;
      over?.classList.remove('desktop-hover');
      over=null;
      leaveWindow();regions();return;
    }
    const target=document.elementFromPoint(x,y)||document.body;
    const hit=target.closest('button,input,#drag');
    if(over!==hit) {
      over?.classList.remove('desktop-hover');
      over=hit;
      over?.classList.add('desktop-hover');
    }
    revealHud({target});
    const top=island.contains(target);
    if(top!==inside) {
      inside=top;
      clearTimeout(foldTimer);
      if(top) {
        hoverTimer=setTimeout(()=>{if(inside&&!held) island.classList.add('expanded');},hoverDelay);
      } else {
        cancelHover();
        foldTimer=setTimeout(foldIsland,foldDelay);
      }
    }
    if(kind==='wheel'&&top) media('wheel',Math.sign(delta)*100);
    if(kind==='down') held=hit;
    if(held?.matches('input:enabled')&&kind!=='move') {
      const r=held.getBoundingClientRect();
      held.value=Number(held.max)*Math.max(0,Math.min(1,(x-r.left)/r.width));
      held.oninput();
      if(kind==='up') held.onchange?.();
    } else if(kind==='up'&&hit&&held===hit) hit.click();
    if(kind==='up') held=null;
  };
  return state=>{
    globalThis.uiTheme?.receive(state.theme);
    selected=state.audio?'desktop':'';
    byId('sound').classList.toggle('active',state.audio);
    updateWave();
    const key=JSON.stringify([state,mode,paused]);
    if(last===key||held) return;
    last=key;
    displayed=state.key;
    const chip=byId('track-chip'),time=byId('island-time');
    const img=chip.querySelector('img');
    img.hidden=!state.art;
    if(state.art&&img.src!==state.art) img.src=state.art;
    chip.querySelector('b').textContent=state.title;
    chip.querySelector('small').textContent=state.artist;
    time.firstElementChild.textContent=state.start;
    time.lastElementChild.textContent=state.end;
    const volume=byId('volume-value');
    volume.textContent=state.volume;
    volume.dataset.source=state.volumeSource||'';
    volume.dataset.detail=state.volumeDetail||'';
    byId('play-track').querySelector('path').setAttribute('d',state.play||'');
    byId('sound-waves').setAttribute('d',state.sound||'');
    desktopFields.forEach((id,i)=>{
      const el=byId(id),[hidden,disabled,value,max,tip]=state.fields[i];
      el.hidden=hidden;
      if(tip) el.dataset.tip=tip;
      if(id==='app-volume' && tip) el.setAttribute('aria-label',tip);
      if(el.matches('button,input')) el.disabled=disabled;
      if(el.matches('input')&&!el.matches(':active')) {
        el.max=max;el.value=value;paintRange(el);
      }
    });
    byId('pause').querySelector('path').setAttribute('d',paused?'M7 4l12 8-12 8Z':'M8 5v14M16 5v14');
    byId('pause').dataset.tip=paused?'Продолжить':'Пауза';
    byId('mode').textContent=modes[mode][0];
    byId('swatch').style.background='linear-gradient(125deg,'+modes[mode][1]+')';
    [...palette.children].forEach((button,i)=>button.setAttribute('aria-pressed',i===mode));
  };
}
