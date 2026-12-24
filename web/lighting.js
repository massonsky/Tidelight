// Sample only the scene layers. Never read the user's desktop or the HUD.
function stripColors(data,w,h,count,mode,corner,reverse,brightness,previous,weight,width=w,height=h) {
  const output=new Array(count*3);
  // The readback texture is deliberately small and may be aspect-clamped.
  // Allocate LEDs along the actual window, then map to the sampled texture.
  const perimeter=2*(width+height);
  const start=[0,width,width+height,2*width+height][corner];
  function write(i,x,y,radius) {
    let r=0,g=0,b=0,n=0;
    for(let row=Math.max(0,y-radius);row<=Math.min(h-1,y+radius);row++) {
      for(let col=Math.max(0,x-radius);col<=Math.min(w-1,x+radius);col++) {
        const offset=(row*w+col)*4;
        r+=data[offset];g+=data[offset+1];b+=data[offset+2];n++;
      }
    }
    const sums=[r,g,b];
    for(let j=0;j<3;j++) {
      const value=sums[j]*brightness/n;
      const k=i*3+j;
      output[k]=previous && brightness>0 ? previous[k]+weight*(value-previous[k]) : value;
    }
  }
  if(mode==='wash') {
    write(0,0,0,Math.max(w,h));
    for(let i=3;i<output.length;i++) output[i]=output[i%3];
    return output;
  }
  for(let i=0;i<count;i++) {
    const d=(i+.5)*perimeter/count;
    const p=(start+(reverse?-d:d)+perimeter)%perimeter;
    if(p<width) write(i,Math.floor(p*w/width),0,2);
    else if(p<width+height) write(i,w-1,Math.floor((p-width)*h/height),2);
    else if(p<2*width+height) write(i,w-1-Math.floor((p-width-height)*w/width),h-1,2);
    else write(i,0,h-1-Math.floor((p-2*width-height)*h/height),2);
  }
  return output;
}

if(!wallpaperView && invoke && !touchApp) {
  const panel=byId('light-options'),address=byId('light-ip'),leds=byId('light-count');
  const corner=byId('light-corner'),reverse=byId('light-reverse'),layout=byId('light-mode');
  const brightness=byId('light-gain'),toggle=byId('light-toggle'),status=byId('light-status');
  const key='tidelight.wled.v1';
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  let active=false,count=0,session=null,previous=null,last=-Infinity;
  let samples=0,cost=0;
  const stats=byId('light-stats');
  panel.hidden=false;
  try {
    const pref=JSON.parse(sceneStorage.getItem(key));
    if(pref) {
      address.value=pref.ip;
      leds.value=pref.count;
      brightness.value=pref.gain;
      reverse.checked=pref.reverse===true;
      if(['0','1','2','3'].includes(pref.corner)) corner.value=pref.corner;
      if(['edges','wash'].includes(pref.mode)) layout.value=pref.mode;
      for(const el of [corner,layout]) el.dispatchEvent(new Event('sync'));
    }
  } catch {}
  function sync() {
    corner.disabled=reverse.disabled=layout.value==='wash';
    corner.dispatchEvent(new Event('sync'));
    paintRange(brightness);
    byId('light-percent').textContent=brightness.value+'%';
  }
  function save() {
    sync();
    previous=null;
    try {
      sceneStorage.setItem(key,JSON.stringify({ip:address.value,count:leds.value,gain:brightness.value,
        reverse:reverse.checked,corner:corner.value,mode:layout.value}));
    } catch {}
  }
  sync();
  for(const el of [layout,corner,reverse,brightness]) el.addEventListener('change',save);
  brightness.oninput=sync;
  function display(on,text) {
    active=on;
    address.disabled=leds.disabled=on;
    toggle.textContent=on?'Отключить подсветку':'Включить подсветку';
    status.textContent=text;
  }
  toggle.onclick=async()=>{
    const enable=!active;
    count=Number(leds.value);
    if(enable && (!Number.isInteger(count)||count<1||count>490)) {
      status.textContent='Укажите от 1 до 490 светодиодов';
      return;
    }
    session=null;
    samples=cost=0;
    stats.textContent='';
    previous=null;
    last=-Infinity;
    active=false;
    toggle.disabled=address.disabled=leds.disabled=true;
    try {
      const id=await invoke('lighting_connect',{address:enable?address.value.trim():null,count});
      if(enable) session={id,busy:false};
      if(enable) save();
      display(enable,enable?'Передача RGB при отрисовке сцены':'Подсветка отключена');
    } catch(error) {display(false,String(error));}
    finally {toggle.disabled=false;}
  };
  window.sampleLighting=async processed=>{
    const now=performance.now();
    if(!active||!session||session.busy||paused||document.hidden||!innerWidth||!innerHeight||now-last<1000/(motion.matches?5:15)) return;
    const current=session;
    current.busy=true;
    try {
      const w=64,h=Math.max(8,Math.min(96,Math.round(w*innerHeight/innerWidth)));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      if(processed) {
        // Full viewport, including spectrum brightness and scene effects.
        ctx.drawImage(processed,0,0,w,h);
      } else {
        const scene=byId('smoke-scene');
        if(!scene) throw Error('Для подсветки нужен WebGL или wgpu');
        // WebGL and wgpu enlarge the background to hide the blur margin.
        const rect=scene.getBoundingClientRect();
        if(!rect.width||!rect.height) return;
        const sx=scene.width/rect.width,sy=scene.height/rect.height;
        ctx.drawImage(scene,-rect.left*sx,-rect.top*sy,innerWidth*sx,innerHeight*sy,0,0,w,h);
        const overlay=byId('equalizer');
        if(!overlay.hidden) {
          ctx.filter='brightness('+appearance.live.brightness+'%)';
          try {ctx.drawImage(overlay,0,0,w,h);} finally {ctx.filter='none';}
        }
      }
      const rgb=stripColors(ctx.getImageData(0,0,w,h).data,w,h,count,layout.value,
        Number(corner.value),reverse.checked,brightness.valueAsNumber/100,previous,
        1-Math.exp(-(now-last)/(motion.matches?450:100)),innerWidth,innerHeight);
      previous=rgb;
      last=now;
      const bytes=rgb.map(Math.round);
      cost+=performance.now()-now;
      if(++samples===15) {
        stats.textContent='Чтение и расчёт цвета · '+(cost/samples).toFixed(2)+' мс/кадр';
        samples=cost=0;
      }
      await invoke('lighting_frame',{id:current.id,rgb:bytes});
    } catch(error) {
      if(current===session) {
        active=false;
        toggle.disabled=true;
        session=null;
        await invoke('lighting_connect',{address:null,count:0}).catch(()=>{});
        display(false,String(error));
        toggle.disabled=false;
      }
    } finally {current.busy=false;}
  };
}
