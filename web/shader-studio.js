const shaderExamples={
  rings:`let d = length(p);
let radius = 0.52 + beat * 0.12;
let halo = exp(-10.0 * abs(d - radius));
let wave = sin(22.0*d - time*3.0);
let blue = vec3f(0.03,0.1,0.3);
return blue*(1.0 + wave*0.6)
  + tint*halo*(0.7 + energy);`,
  veil:`let y = p.y + 0.3*sin(p.x*3.0 + time);
let fold = 0.18*sin(y*8.0 - time*0.4);
let glow = exp(-4.0 * abs(y + fold));
let phase = vec3f(0.0,2.1,4.2);
let color = 0.5 + 0.5*cos(phase + hue*6.28 + p.x);
return color * glow * (1.0 + bands.y);`,
  grid:`let q = p * (5.0 - beat);
let edge = abs(fract(q) - 0.5);
let light = min(edge.x,edge.y);
let pulse = sin(length(q)*2.0 - time*4.0);
let base = vec3f(0.05,0.02,0.12);
return base + tint * exp(-25.0*light)
  * (0.5 + 0.35*pulse + bands.w);`
};
if(!wallpaperView && window.nativeRenderer) window.shaderStudio=(()=>{
  const panel=byId('shader-options'),editor=byId('shader-body'),status=byId('shader-status');
  const apply=byId('shader-apply'),off=byId('shader-off'),demo=byId('shader-demo');
  const key='tidelight.shader.draft.v1';
  let running=false;
  panel.hidden=false;
  editor.value=sceneStorage.getItem(key)??shaderExamples.rings;
  function draft() {
    try {
      sceneStorage.setItem(key,editor.value);
      status.textContent='Черновик сохранён · Ctrl/⌘ + Enter для запуска';
    } catch {status.textContent='Не удалось сохранить черновик';}
  }
  editor.oninput=draft;
  editor.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      apply.click();
    }
  };
  byId('shader-insert').onclick=()=>{
    editor.setRangeText(shaderExamples[demo.value],0,editor.value.length,'end');
    editor.focus();
    draft();
  };
  async function update(body) {
    apply.disabled=off.disabled=editor.disabled=byId('shader-insert').disabled=true;
    status.textContent='Подготовка шейдера…';
    try {
      const cached=await window.nativeRenderer.shader(body);
      running=body!==null;
      status.textContent=running?'Шейдер активен · wgpu'+(cached?' · из кэша':''):'Обычная сцена';
    } catch(e) {
      status.textContent=e?.deviceStopped ? e.message : 'Первая строка кода в сообщении компилятора — строка 2.\n'+String(e).slice(0,1500);
    } finally {
      apply.disabled=editor.disabled=byId('shader-insert').disabled=false;
      off.disabled=!running;
    }
  }
  apply.onclick=()=>update(editor.value);
  off.onclick=()=>update(null);
  return {reset(){
    running=false;
    off.disabled=true;
    status.textContent='Обычная сцена';
  }};
})();
