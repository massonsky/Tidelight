// The IPC bridge presents an offscreen native frame inside the same layer
// stack as WebGL. At most one readback is outstanding. The overlay and glass
// stay on the WebView side so both backends share the same controls.
function createNativeBudget(mobile) {
  const edges=mobile?[256,384,512,640]:[320,448,576,704,832,960];
  let tier=2,samples=0,total=0,stable=0;
  function sample(ms) {
    samples++;
    total+=ms;
    if(samples<20) return;
    const average=total/samples;
    samples=total=0;
    if(average>(mobile?38:24)) {tier=Math.max(0,tier-1);stable=0;}
    else if(average<(mobile?21:13)) {
      if(++stable===3) {tier=Math.min(edges.length-1,tier+1);stable=0;}
    } else stable=0;
  }
  function size(w,h,conserve) {
    const edge=edges[conserve?Math.min(1,tier):tier];
    const scale=Math.min(1,edge/Math.max(1,w,h));
    return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))];
  }
  return {sample,size};
}

function nativeUniforms(w,h,seconds,audio,blend,hasCover) {
  const [palette,hue]=colorState();
  const colors=coverPalette.rgb;
  const unit=Math.min(w,h)*(globalThis.cinema?.zoom??1);
  return [w,h,seconds,(1-(1-.32*(rhythm.quiet||0))*(globalThis.cinema?.light??1))/.32, palette,hue,colorTime,Number(hasCover),
    ...audio.slice(0,4),...rhythm.uniforms(motion.matches,modulation.factor('pulse',tuning.pulse)),
    ...audio.slice(4),Number(!motion.matches && !!globalThis.cinema?.camera), 0,0,w/unit,h/unit, ...blend,
    ...colors.slice(0,3),0,...colors.slice(3,6),0,...colors.slice(6,9),0];
}

function encodeNativeCover(pixels) {
  let binary='';
  for(let i=0;i<pixels.length;i+=8192) binary+=String.fromCharCode(...pixels.subarray(i,i+8192));
  return btoa(binary);
}

// IPC can return an ArrayBuffer, a view into a larger buffer, or a byte list.
// Keep RGBA in the response allocation. Never present the timing trailer.
function unpackNativeFrame(raw,w,h,profile) {
  const bytes=ArrayBuffer.isView(raw)
    ?new Uint8ClampedArray(raw.buffer,raw.byteOffset,raw.byteLength)
    :new Uint8ClampedArray(raw);
  const length=w*h*4;
  if(bytes.length!==length+(profile?12:0)) throw Error('Некорректный размер кадра');
  if(!profile) return {pixels:bytes};
  const footer=new DataView(bytes.buffer,bytes.byteOffset+length,12);
  if(footer.getUint32(0)!==0x544c4631) throw Error('Некорректная версия кадра');
  return {pixels:bytes.subarray(0,length),prepare:footer.getUint32(4,true)/1000,
    render:footer.getUint32(8,true)/1000};
}

if(!wallpaperView && invoke) window.nativeRenderer=(()=>{
  const picker=byId('render-api'),panel=byId('render-options'),stats=byId('render-stats');
  const device=byId('render-device'),error=byId('render-error'),scenePicker=byId('scene');
  const key='tidelight.backend.v1',web=byId('smoke-scene');
  const canvas=document.createElement('canvas');
  canvas.style.cssText='inset:0;width:100%;height:100%;transform:scale(1.03)';
  const ctx=canvas.getContext('2d',{alpha:false});
  const gl=web?.getContext('webgl');
  const webName=gl?'WebGL · '+gl.getParameter(gl.RENDERER):'Canvas 2D';
  let budget=createNativeBudget(touchApp);
  let compiling=false,custom=false;
  let active=false,busy=false,dirty=false,generation=0,cover=null;
  let start=null,frames=0,cost=0,latest='',timer;
  let detailed=false,prepare=0,gpu=0,transfer=0,compose=0,bytes=0;
  const settings=byId('settings');
  panel.hidden=false;
  function beginWindow(now,profile) {
    start=now;
    detailed=profile;
    frames=cost=prepare=gpu=transfer=compose=bytes=0;
  }
  function record(ms,w,h,sample) {
    const now=performance.now();
    if(start===null || now-start>3000 || detailed!==!!sample) {
      beginWindow(now,!!sample);
      return;
    }
    frames++;
    cost+=ms;
    if(sample) {
      prepare+=sample.prepare;
      gpu+=sample.render;
      transfer+=sample.roundtrip-sample.prepare-sample.render;
      compose+=ms-sample.roundtrip;
      bytes+=sample.pixels.byteLength;
    }
    const elapsed=now-start;
    if(elapsed<1000) return;
    const fps=Math.round(frames*1000/elapsed);
    const avg=sum=>(Math.max(0,sum)/frames).toFixed(1);
    latest=w+' × '+h+' · '+fps+' FPS · '+avg(cost)+' мс';
    if(detailed) {
      const rate=(bytes*1000/elapsed/1048576).toFixed(1);
      latest+=' · Подготовка '+avg(prepare)+' мс · wgpu и чтение '+avg(gpu)+
        ' мс · IPC ≈ '+avg(transfer)+' мс · Слои '+avg(compose)+' мс · RGBA '+rate+' МиБ/с';
    }
    if(panel.open) stats.textContent=latest;
    beginWindow(now,detailed);
  }
  panel.ontoggle=()=>{
    if(panel.open) stats.textContent=paused?'Пауза':latest||'Ожидание кадров…';
  };
  function resetStats() {
    beginWindow(null,false);
    latest='';
    stats.textContent='Ожидание кадров…';
  }
  // Startup and compilation can outlive a failed frame. Settle the UI
  // operation even if its native promise never returns.
  let cancelOperation=null;
  async function deviceOperation(name,args,timeoutMessage) {
    let cancel;
    const interrupted=new Promise((_,reject)=>{cancel=reason=>reject(Object.assign(Error(reason),{deviceStopped:true}));});
    cancelOperation=cancel;
    const timeout=setTimeout(()=>fallback(timeoutMessage),20000);
    try {
      return await Promise.race([invoke(name,args),interrupted]);
    } finally {
      clearTimeout(timeout);
      if(cancelOperation===cancel) cancelOperation=null;
    }
  }
  function fallback(reason) {
    const token=++generation;
    cancelOperation?.(reason||'Рендер изменился');
    clearTimeout(timer);
    active=dirty=busy=custom=compiling=false;
    window.shaderStudio?.reset();
    cover=null;
    canvas.remove();
    if(web) {
      web.id='smoke-scene';
      web.hidden=false;
    } else {
      scenePicker.disabled=true;
      scenePicker.options[0].text='Дым · без WebGL';
      scenePicker.dispatchEvent(new Event('sync'));
    }
    device.textContent=webName;
    error.textContent=reason?'wgpu · '+String(reason).slice(0,180):'';
    picker.value='web';
    picker.disabled=true;
    picker.dispatchEvent(new Event('sync'));
    sceneStorage.setItem(key,'web');
    resetStats();
    render();
    invoke('renderer_stop').catch(()=>{}).finally(()=>{
      if(token!==generation) return;
      picker.disabled=false;
      picker.dispatchEvent(new Event('sync'));
    });
  }
  async function select() {
    if(picker.value!=='native') return fallback();
    const token=++generation;
    picker.disabled=true;
    picker.dispatchEvent(new Event('sync'));
    device.textContent='Инициализация wgpu…';
    error.textContent='';
    try {
      const info=await deviceOperation('renderer_start',{},'Истекло время запуска wgpu');
      if(token!==generation) return;
      const cache=info.cached?'повторное использование':({
        Loaded:'кэш загружен',Saved:'кэш сохранён',Memory:'кэш в памяти'
      })[info.pipelineCache];
      device.textContent=[info.api,info.name,info.device,cache].filter(Boolean).join(' · ');
      budget=createNativeBudget(touchApp);
      resetStats();
      active=true;
      scenePicker.disabled=false;
      scenePicker.value=String(scenes.cycle.choice);
      scenePicker.options[0].text=sceneNames[0];
      scenePicker.dispatchEvent(new Event('sync'));
      picker.disabled=false;
      picker.dispatchEvent(new Event('sync'));
      render();
    } catch(e) {if(token===generation) fallback(e);}
  }
  async function submit(seconds,audio,token) {
    try {
      const blend=scenes.cycle.mix;
      const pixels=!custom && (blend[0]===10||blend[1]===10)?scenes.texture():null;
      const [w,h]=budget.size(innerWidth,innerHeight,window.tidelightConserve||motion.matches);
      const uniforms=nativeUniforms(w,h,seconds,audio,blend,!!pixels);
      const upload=pixels && pixels!==cover?encodeNativeCover(pixels):null;
      const profile=!!(panel.open && settings.open);
      const before=performance.now();
      const raw=await invoke('renderer_frame',{uniforms,cover:upload,profile});
      const received=performance.now();
      if(token!==generation) return;
      clearTimeout(timer);
      const frame=unpackNativeFrame(raw,w,h,profile);
      if(profile) frame.roundtrip=received-before;
      if(pixels) cover=pixels;
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      const blur=custom?0:blend[0]===0?blend[1]===0?1:1-blend[2]:blend[1]===0?blend[2]:0;
      canvas.style.filter=blur?'blur('+(.48*blur)+'vmin)':'none';
      const image=new ImageData(frame.pixels,w,h);
      ctx.putImageData(image,0,0);
      if(!canvas.isConnected) {
        if(web){web.hidden=true;web.id='webgl-scene';}
        canvas.id='smoke-scene';
        document.body.append(canvas);
        sceneStorage.setItem(key,'native');
      }
      equalizer.paint();
      lens.paint(true);
      const latency=performance.now()-before;
      budget.sample(latency);
      record(latency,w,h,profile?frame:null);
      busy=false;
      if(dirty){dirty=false;render();}
    } catch(e) {if(token===generation) fallback(e);}
  }
  function frame(seconds,audio) {
    if(!active) return false;
    if(busy || compiling) {dirty=paused;return true;}
    busy=true;
    timer=setTimeout(()=>fallback('Нет ответа от графического устройства'),10000);
    submit(seconds,audio,generation);
    return true;
  }
  picker.onchange=select;
  device.textContent=webName;
  if(sceneStorage.getItem(key)==='native'){
    picker.value='native';
    select();
  }
  async function shader(body) {
    if(compiling || picker.disabled) throw Error('Дождитесь готовности рендера');
    if(!active) {
      if(body===null) return;
      picker.value='native';
      await select();
      if(!active) throw Object.assign(Error(error.textContent || 'wgpu недоступен'),{deviceStopped:true});
    }
    const token=generation;
    picker.disabled=compiling=true;
    picker.dispatchEvent(new Event('sync'));
    try {
      const cached=await deviceOperation('renderer_shader',{body},'Истекло время компиляции шейдера');
      if(!active || token!==generation) throw Error('Рендер изменился');
      custom=body!==null;
      return cached;
    } finally {
      if(token===generation) {
        compiling=false;
        picker.disabled=false;
        picker.dispatchEvent(new Event('sync'));
        render();
      }
    }
  }
  return {frame,record,shader};
})();
