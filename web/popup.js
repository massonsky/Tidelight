(async()=>{
  const ipc=window.__TAURI__.core.invoke;
  const el=id=>document.getElementById(id);
  if(!el('titlebar')) document.body.insertAdjacentHTML('afterbegin',await ipc('popup_markup'));
  const bar=el('titlebar'),chip=el('track-chip'),img=chip.querySelector('img');
  const close=el('close-popup');
  const pin=el('pin-popup');
  bar.append(pin,close);
  let pinned=false;
  function reflectPin(enabled) {
    pinned=enabled;
    pin.setAttribute('aria-pressed',String(enabled));
    pin.title=enabled?'Открепить мини-плеер':'Закрепить мини-плеер';
    pin.setAttribute('aria-label',pin.title);
    chip.style.cursor=enabled?'grab':'pointer';
    chip.setAttribute('aria-label',enabled?'Переместить мини-плеер':'Выбрать источник звука');
  }
  pin.onclick=async()=>{
    clearTimeout(blurTimer);
    const enabled=!pinned;
    await ipc('popup_pin',{enabled});
    reflectPin(enabled);
  };
  chip.onmousedown=e=>{
    if(pinned && e.button===0) {
      e.preventDefault();
      ipc('popup_drag');
    }
  };
  const dismiss=()=>ipc('popup_close');
  close.onclick=dismiss;
  window.addEventListener('keydown',e=>{if(e.key==='Escape') dismiss();});
  let blurTimer;
  window.addEventListener('blur',()=>{if(!pinned) blurTimer=setTimeout(()=>{if(!pinned) dismiss();},220);});
  window.addEventListener('focus',()=>clearTimeout(blurTimer));
  window.showIsland=()=>{
    reflectPin(false);
    clearTimeout(blurTimer);
    bar.classList.remove('arriving');
    void bar.offsetWidth;
    bar.classList.add('arriving');
  };
  bar.onpointermove=e=>bar.style.setProperty('--shine-x',e.clientX+'px');
  bar.classList.add('expanded');
  window.showIsland();
  chip.hidden=false;
  chip.querySelector('b').textContent='Tidelight';
  chip.setAttribute('aria-label','Выбрать источник звука');
  bar.setAttribute('aria-label','Мини-плеер');
  const send=action=>ipc('desktop_action',{action});
  const stamp=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
  const fill=input=>input.style.setProperty('--fill',(100*input.value/(Number(input.max)||1))+'%');
  let drag='',key='',latest=null,art='',gesture=0;
  function beginDrag() {
    gesture++;
    drag=key;
    latest=null;
  }
  const media=(id,value='')=>{
    const target=drag||key;
    // A snapshot preceding this input cannot acknowledge its new value.
    if(drag && latest?.key===drag) latest=null;
    if(target) send(id+':'+value+':'+target);
  };
  window.paintPopup=s=>{
    if(!s) return;
    if(drag) {latest=s;return;}
    key=s.key;
    chip.querySelector('b').textContent=s.title||'Tidelight';
    chip.querySelector('small').textContent=s.artist||'Нет активного трека';
    img.hidden=!s.art;
    if(art!==s.art) {
      art=s.art;
      if(art) img.src=art;
      else img.removeAttribute('src');
      bar.style.setProperty('--cover',art?'url("'+art+'")':'none');
    }
    globalThis.uiTheme?.receive(s.theme);
    bar.style.setProperty('--glass-alpha',s.alpha||'.55');
    bar.style.setProperty('--glass-blur',s.blur||'24px');
    el('play-track').querySelector('path').setAttribute('d',s.play);
    el('sound-waves').setAttribute('d',s.sound);
    for(const [id,hidden,disabled,value,max,label] of s.fields) {
      const node=el(id);
      node.hidden=hidden;
      node.disabled=disabled;
      if(label) node.setAttribute('aria-label',label);
      if(id==='app-volume') node.title=label||'';
      if(node.matches('input')) {node.max=max;node.value=value;fill(node);}
    }
    el('app-mute').setAttribute('aria-pressed',String(s.muted));
    el('volume-help').textContent=s.help;
    const volume=el('volume-value');
    volume.textContent=s.volume;
    volume.dataset.source=s.volumeSource||'';
    volume.dataset.detail=s.volumeDetail||'';
    el('island-time').firstElementChild.textContent=s.start;
    el('island-time').lastElementChild.textContent=s.end;
  };
  for(const id of ['previous-track','play-track','next-track','app-mute']) {
    el(id).onpointerdown=beginDrag;
    el(id).onclick=()=>media(id);
  }
  el('volume-help').onclick=()=>{send('sound');if(!pinned) dismiss();};
  chip.onclick=()=>{if(!pinned) el('volume-help').onclick();};
  for(const id of ['scrub','app-volume']) {
    const input=el(id);
    input.onpointerdown=()=>{beginDrag();ipc('popup_hover',{inside:true});};
    input.oninput=()=>{
      fill(input);
      if(id==='scrub') el('island-time').firstElementChild.textContent=stamp(input.valueAsNumber);
      else {
        el('volume-value').textContent=input.value+'%';
        media(id,input.value);
      }
    };
    if(id==='scrub') input.onchange=()=>media(id,input.value);
  }
  function release(){
    if(!drag) return;
    const current=gesture;
    setTimeout(()=>{
      if(current!==gesture || !drag) return;
      drag='';
      if(latest) window.paintPopup(latest);
      latest=null;
      if(!document.documentElement.matches(':hover')) ipc('popup_hover',{inside:false});
    },0);
  }
  window.addEventListener('pointerup',release);
  window.addEventListener('pointercancel',release);
  window.addEventListener('blur',release);
  bar.onwheel=e=>{
    if(e.deltaY && !e.ctrlKey && !e.metaKey) media('wheel',e.deltaMode?Math.sign(e.deltaY)*100:e.deltaY);
  };
  document.documentElement.onpointerenter=()=>ipc('popup_hover',{inside:true});
  document.documentElement.onpointerleave=()=>{if(!drag) ipc('popup_hover',{inside:false});};
  document.addEventListener('visibilitychange',()=>{
    drag='';
    if(latest) window.paintPopup(latest);
    latest=null;
  });
  await ipc('popup_ready');
})();
