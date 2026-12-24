// Only the controller reads preferences and decodes artwork. Secondary windows
// receive the destination colors so they can animate at their own frame rate.
globalThis.uiTheme=(()=>{
  const body=document.body, key='tidelight.ui-theme.v1';
  const picker=typeof wallpaperView!=='undefined'&&!wallpaperView?document.getElementById('art-theme'):null;
  const modes=['soft','rich'];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const forced=matchMedia('(forced-colors: active)');
  let mode='classic', snapshot=null, frame=0, current=null;
  const tint=new Float32Array(4);
  function paint(values) {
    current=values;
    const rgb=values.map(v=>Math.round(v*255));
    body.style.setProperty('--art-glass',rgb.slice(0,3).join(' '));
    body.style.setProperty('--art-accent','rgb('+rgb.slice(3,6).join(' ')+')');
    tint.set(values.slice(0,3));
    tint[3]=forced.matches?0:values[6];
    if(typeof paused!=='undefined'&&paused&&!document.hidden) lens.paint();
  }
  function receive(value) {
    const next=Array.isArray(value)&&value.length===7&&value.every(v=>Number.isFinite(v)&&v>=0&&v<=1)
      ?value:null;
    if(next?next.every((v,i)=>v===snapshot?.[i]):!snapshot) return;
    snapshot=next;
    cancelAnimationFrame(frame);
    if(!next) {
      delete body.dataset.artTheme;
      body.style.removeProperty('--art-accent');
      body.style.removeProperty('--art-glass');
      tint.fill(0);
      current=null;
      if(typeof paused!=='undefined'&&paused&&!document.hidden) lens.paint();
      return;
    }
    body.dataset.artTheme='';
    if(!current||document.hidden||reduced.matches) return paint(next);
    const start=current, at=performance.now();
    function step(now) {
      const t=Math.min(1,Math.max(0,(now-at)/600));
      const f=t*t*(3-2*t);
      if(t===1||reduced.matches) return paint(next);
      paint(start.map((v,i)=>v+(next[i]-v)*f));
      frame=requestAnimationFrame(step);
    }
    frame=requestAnimationFrame(step);
  }
  function cover(stops) {
    if(!picker||mode==='classic') return;
    const rich=mode==='rich';
    const glass=stops.slice(0,3).map((v,i)=>.025+(v*.65+stops[i+3]*.35)*(rich?.24:.13));
    const accent=stops.slice(6).map((v,i)=>1-(1-(v+stops[i+3])/2)*(rich?.42:.22));
    receive([...glass,...accent,rich?.8:.5]);
  }
  forced.addEventListener('change',()=>{if(current) paint(current);});
  if(picker) {
    try {mode=sceneStorage.getItem(key);} catch {}
    if(!modes.includes(mode)) mode='classic';
    picker.value=mode;
    cover(coverPalette.target);
    picker.onchange=()=>{
      mode=picker.value;
      try {sceneStorage.setItem(key,mode);} catch {}
      if(mode==='classic') receive(null);
      else cover(coverPalette.target);
      document.dispatchEvent(new Event('covermode'));
    };
  }
  return {get usesArt(){return mode!=='classic';},get snapshot(){return snapshot;},tint,cover,receive};
})();
