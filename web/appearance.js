function paintRange(input) {
  const amount=(input.valueAsNumber-Number(input.min))/(input.max-input.min);
  input.style.setProperty('--fill', (100*amount)+'%');
}
const appearance = (() => {
  const store = 'tidelight.ink.v1';
  const root = document.querySelector('#appearance');
  const picker = root.querySelector('select');
  const stops = [...root.querySelectorAll('input[type=color]')];
  const sliders = [...root.querySelectorAll('input[type=range]')];
  const palettes = {
    sync:['#74ffbd','#ffffff','#ac92ff'],
    ice:['#387aff','#a3fffe','#f5ffff'],
    fire:['#ff295e','#ff821e','#fff4ab'],
    neon:['#53faff','#cd67ff','#ff4a92'],
    gold:['#ffc258','#ffffda','#dd8744'],
    prism:['#fc62f2','#54ffbf','#ffe150']
  };
  const defaults = {ink:'sync', colors:palettes.sync,brightness:100,opacity:100,scale:100,rotation:100};
  let current;
  function apply(data) {
    picker.value = data?.ink || 'sync';
    if (!picker.value) picker.value = 'sync';
    const colors = palettes[picker.value] || data?.colors;
    stops.forEach((input,i)=>{
      input.value = /^#[a-f0-9]{6}$/i.test(colors?.[i]) ? colors[i] : defaults.colors[i];
    });
    for (const slider of sliders) {
      slider.value = Number.isFinite(data?.[slider.id]) ? data[slider.id] : slider.defaultValue;
      paintRange(slider);
      slider.previousElementSibling.textContent = slider.value+'%';
    }
    current = {ink:picker.value,colors:stops.map(input=>input.value)};
    for (const slider of sliders) current[slider.id] = slider.valueAsNumber;

    sceneStorage.setItem(store,JSON.stringify(current));
  }
  let data;
  try { data=JSON.parse(sceneStorage.getItem(store)); } catch { data=null; }
  apply(data);
  root.oninput = e=>{
    const input = e.target;
    const next = {...current};
    if (input.type==='color') {
      next.ink='custom';
      next.colors=stops.map(stop=>stop.value);
    } else next[input.id]=input===picker ? picker.value : input.valueAsNumber;
    apply(next);
    refreshPreset();
    saved.textContent='Сохранено';
    render();
  };
  function inkColors() {
    if(current.ink!=='sync') return current.colors;
    if(coverActive()) {
      const [,base,accent]=coverPalette.colors;
      return [accent,'#ffffff',base];
    }
    const tint=187+360*colorState()[1];
    return ['hsl('+(tint-45)+',98%,64%)','#ffffff','hsl('+(tint+64)+',98%,75%)'];
  }
  function gradient(ctx,w,h,style,from=style,t=1) {
    const margin = id=>id>=6 || id===3 ? Math.max(0,(w-.54*Math.min(w,h))/2) : w*.08;
    const inset=margin(from)*(1-t)+margin(style)*t;
    const brush = ctx.createLinearGradient(inset,0,w-inset,0);
    inkColors().forEach((color,i)=>brush.addColorStop(i/2,color));
    return brush;
  }
  return {get live(){
    const look={...current};
    for(const slider of sliders) look[slider.id]=modulation.value(slider.id,current[slider.id]);
    return look;
  },get current(){return current;},defaults,apply,gradient,inkColors};
})();
