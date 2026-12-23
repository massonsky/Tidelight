(async()=>{
  const ipc=window.__TAURI__.core.invoke;
  const el=id=>document.getElementById(id);
  if(!el('titlebar')) document.body.insertAdjacentHTML('afterbegin',await ipc('popup_markup'));
  const bar=el('titlebar'),chip=el('track-chip'),img=chip.querySelector('img');
  const close=el('close-popup');
  bar.append(close);
  const dismiss=()=>ipc('popup_close');
  close.onclick=dismiss;
  window.addEventListener('keydown',e=>{if(e.key==='Escape') dismiss();});
  let blurTimer;
  window.addEventListener('blur',()=>{blurTimer=setTimeout(dismiss,220);});
  window.addEventListener('focus',()=>clearTimeout(blurTimer));
  window.showIsland=()=>{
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
  let drag='',key='',latest=null,art='';
  window.paintPopup=s=>{
    latest=s;
    if(!s||drag) return;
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
    bar.style.setProperty('--glass-alpha',s.alpha||'.55');
    bar.style.setProperty('--glass-blur',s.blur||'24px');
    el('play-track').querySelector('path').setAttribute('d',s.play);
    el('sound-waves').setAttribute('d',s.sound);
    for(const [id,hidden,disabled,value,max,label] of s.fields) {
      const node=el(id);
      node.hidden=hidden;
      node.disabled=disabled;
      if(label) node.setAttribute('aria-label',label);
      if(node.matches('input')) {node.max=max;node.value=value;fill(node);}
    }
    el('app-mute').setAttribute('aria-pressed',String(s.muted));
    el('volume-help').textContent=s.help;
    el('volume-value').textContent=s.volume;
    el('island-time').firstElementChild.textContent=s.start;
    el('island-time').lastElementChild.textContent=s.end;
  };
  for(const id of ['previous-track','play-track','next-track','app-mute']) el(id).onclick=()=>send(id);
  chip.onclick=el('volume-help').onclick=()=>{send('sound');dismiss();};
  for(const id of ['scrub','app-volume']) {
    const input=el(id);
    input.onpointerdown=()=>{drag=key;ipc('popup_hover',{inside:true});};
    input.oninput=()=>{
      fill(input);
      if(id==='scrub') el('island-time').firstElementChild.textContent=stamp(input.valueAsNumber);
      else {
        el('volume-value').textContent=input.value+'%';
        send('app-volume:'+input.value+':'+(drag||key));
      }
    };
    if(id==='scrub') input.onchange=()=>send('scrub:'+input.value+':'+(drag||key));
  }
  function release(){
    if(!drag) return;
    setTimeout(()=>{
      drag='';
      if(latest && latest.key!==key) window.paintPopup(latest);
      if(!document.documentElement.matches(':hover')) ipc('popup_hover',{inside:false});
    },0);
  }
  window.addEventListener('pointerup',release);
  window.addEventListener('pointercancel',release);
  bar.onwheel=e=>{
    if(e.deltaY && !e.ctrlKey && !e.metaKey) send('wheel:'+(e.deltaMode?Math.sign(e.deltaY)*100:e.deltaY));
  };
  document.documentElement.onpointerenter=()=>ipc('popup_hover',{inside:true});
  document.documentElement.onpointerleave=()=>{if(!drag) ipc('popup_hover',{inside:false});};
  document.addEventListener('visibilitychange',()=>{drag='';});
  await ipc('popup_ready');
})();
