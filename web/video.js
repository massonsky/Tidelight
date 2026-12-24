// The child document has isolated scene state. A 60 Hz analysis clock, not
// requestAnimationFrame or encoder throughput, determines every animation step.
function createVideoPainter(scene,width,height) {
  const background=byId('smoke-scene'),spectrum=byId('equalizer');
  if(!background || innerWidth!==width || innerHeight!==height)
    throw Error('Не удалось подготовить WebGL для выбранного разрешения');
  const output=document.createElement('canvas');
  output.width=width;
  output.height=height;
  const ctx=output.getContext('2d',{alpha:false});
  const gl=background.getContext('webgl');
  globalThis.videoTime=0;
  mode=scene.mode;
  hue=scene.hue;
  Object.assign(tuning,scene.tuning);
  modulation.apply(scene.routes,false);
  scenes.set(scene.scene,false);
  equalizer.set(scene.overlay,false);
  appearance.apply(scene.appearance);
  effects.apply(scene.effects);
  coverPalette.transitionTo(scene.cover);
  coverPalette.advance(5,0,hue);
  globalThis.cinema.options?.(scene.direction);
  globalThis.cinema.configure(scene.cinematic===true,false);
  let ticks=0;
  return hops=>{
    for(const [bands,bins,features] of hops) {
      globalThis.videoTime=++ticks*1000/60;
      levels.splice(0,7,...bands);
      equalizer.bins.set(bins);
      rhythm.receive(features);
      advance(1/60);
    }
    render();
    if(gl.isContextLost()) throw Error('Потерян контекст WebGL');
    const layer=byId('lens-layer');
    if(effects.active) {
      if(!layer || layer.hidden || layer.getContext('webgl2').isContextLost())
        throw Error('Для эффектов нужен WebGL 2. Отключите эффекты или включите WebGL 2');
      ctx.drawImage(layer,0,0,width,height);
    } else {
      ctx.save();
      const [from,to,t]=scenes.cycle.mix;
      const blur=(from===0?1-t:0)+(to===0?t:0);
      if(blur) ctx.filter='blur('+(.0048*height*blur)+'px)';
      ctx.drawImage(background,-width*.015,-height*.015,width*1.03,height*1.03);
      ctx.restore();
      if(!spectrum.hidden) {
        ctx.save();
        ctx.filter='brightness('+appearance.live.brightness+'%)';
        ctx.drawImage(spectrum,0,0,width,height);
        ctx.restore();
      }
    }
    const url=output.toDataURL('image/jpeg',.97);
    if(!url.startsWith('data:image/jpeg;base64,')) throw Error('Не удалось получить кадр JPEG');
    return url.slice(url.indexOf(',')+1);
  };
}

async function exportVideo(invoke,options,paint,stopped,progress) {
  let done=false;
  try {
    if(stopped()) return null;
    let packet=await invoke('video_begin',options);
    while(!packet.file) {
      if(stopped()) return null;
      const jpeg=paint(packet.hops);
      if(packet.index%options.fps===0) progress(packet.index/options.fps);
      packet=await invoke('video_frame',{id:options.id,index:packet.index,jpeg});
    }
    done=true;
    return packet.file;
  } finally {
    if(!done) await invoke('video_cancel',{id:options.id});
  }
}

function videoDocument(width,height) {
  const frame=document.createElement('iframe');
  frame.id='video-renderer';
  frame.width=width;
  frame.height=height;
  frame.setAttribute('aria-hidden','true');
  frame.tabIndex=-1;
  let timeout;
  const ready=new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('Не удалось открыть рендерер видео'));
    timeout=setTimeout(fail,15000);
    frame.onload=()=>{
      clearTimeout(timeout);
      const paint=frame.contentWindow.createVideoPainter;
      if(typeof paint==='function') resolve(paint);
      else fail();
    };
    frame.onerror=()=>{clearTimeout(timeout);fail();};
  });
  frame.src=location.href.split('#')[0]+'#video';
  document.body.append(frame);
  return {ready,dispose:()=>{clearTimeout(timeout);frame.remove();}};
}

if(!wallpaperView && invoke && !touchApp) {
  const panel=byId('video-options'),file=byId('video-file'),status=byId('video-status');
  const start=byId('video-start'),cancel=byId('video-cancel'),pick=byId('video-pick');
  const format=byId('video-format'),rate=byId('video-fps'),size=byId('video-size');
  let stopped=false,stopSetup,stopping,activeId=null;
  panel.hidden=false;
  // Clear an abandoned encoder if the main WebView was reloaded.
  const ready=invoke('video_cancel',{id:null}).catch(()=>{});
  pick.onclick=async()=>{
    pick.disabled=start.disabled=true;
    try {
      const name=await invoke('video_pick');
      if(name) {file.textContent=name;status.textContent='';}
    } catch(error) {status.textContent=String(error);}
    finally {pick.disabled=false;start.disabled=!file.textContent;}
  };
  cancel.onclick=()=>{
    stopped=true;
    cancel.disabled=true;
    status.textContent='Остановка…';
    stopSetup?.();
    // Interrupt native pipe I/O immediately. Wait for this request before
    // re-enabling Start so it cannot cancel the following export.
    if(activeId!==null) stopping=invoke('video_cancel',{id:activeId}).catch(()=>{});
  };
  start.onclick=async()=>{
    if(start.disabled) return;
    stopped=false;
    stopping=null;
    const cancelled=new Promise(resolve=>{stopSetup=resolve;});
    pick.disabled=start.disabled=true;
    cancel.disabled=cancel.hidden=false;
    const height=Number(size.value),width=height*16/9;
    const scene=JSON.parse(JSON.stringify({...visualSettings(),cover:coverPalette.target}));
    const options={format:format.value,fps:Number(rate.value),sensitivity:Math.round(scene.tuning.sensitivity*100)};
    for(const input of [format,rate,size]) {input.disabled=true;input.dispatchEvent(new Event('sync'));}
    status.textContent='Подготовка видео…';
    let child;
    try {
      await ready;
      if(stopped) throw Error('Экспорт отменён');
      child=videoDocument(width,height);
      const create=await Promise.race([child.ready,cancelled]);
      if(stopped) throw Error('Экспорт отменён');
      const paint=create(scene,width,height);
      activeId=await invoke('video_prepare');
      options.id=activeId;
      const path=await exportVideo(invoke,options,paint,()=>stopped,seconds=>{
        status.textContent='Обработано · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
      });
      status.textContent=path?'Сохранено · '+path:'Экспорт отменён';
    } catch(error) {status.textContent=stopped?'Экспорт отменён':String(error);}
    finally {
      activeId=null;
      stopSetup=null;
      child?.dispose();
      await stopping;
      cancel.hidden=true;
      pick.disabled=start.disabled=false;
      for(const input of [format,rate,size]) {input.disabled=false;input.dispatchEvent(new Event('sync'));}
    }
  };
}
