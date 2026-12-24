const motion = matchMedia('(prefers-reduced-motion: reduce)');
const levels = Array(7).fill(0);
// Follow the sound with separate attack and release times. Integrate
// velocity instead of jumping to a different noise phase on each beat.
const flow = Array(7).fill(0);
function advance(dt) {
  rhythm.advance(dt);

  const pulse=rhythm.pulse(levels[6]);
  if(!wallLayout?.clock?.cue) globalThis.cinema?.advance(dt,rhythm,pulse,motion.matches);
  equalizer.advance(dt,pulse);
  effects.advance(dt);
  for (let i=0; i<7; ++i) {
    const attack = i===6 ? .022 : i<2 ? .052 : .13;
    const release = i===6 ? .105 : i<2 ? .19 : .34;
    const target = i===6 ? pulse : levels[i];
    const tau = target>flow[i] ? attack : release;
    flow[i] += (target-flow[i]) * (1-Math.exp(-dt/tau));
  }
  modulation.advance(dt,flow,rhythm,motion.matches);
  const rate=modulation.factor('speed',tuning.speed);
  scenes.cycle.advance(dt,rhythm,motion.matches,rate);
  const speed = .33 + .35*flow[2] + .28*flow[5] + 1.4*flow[6] + .12*rhythm.voice;
  wallLayout?.advance(dt,flow[5],motion.matches);
  const step = dt * speed * (motion.matches ? .2 : 1)*(1-.78*(wallLayout?.idle||0));
  elapsed += step * rate;
  advanceColor(dt,step,pulse);
  wallLayout?.sync(motion.matches);
}
function render() {
  if(islandsView || window.wallpaperSuspended || (wallpaperView && !videoView && document.hidden)) return;
  if(obsOnly) {equalizer.paint();return;}
  const audio = motion.matches ? flow.map(v=>v*.24) : flow.slice();
  for (const band of [0,1,6]) audio[band] *= modulation.factor('pulse',tuning.pulse);
  if(window.nativeRenderer?.frame(elapsed,audio)) return;
  const before=performance.now();
  draw(elapsed,audio);
  equalizer.paint();
  lens.paint(true);
  if(window.nativeRenderer) {
    const surface=byId('smoke-scene');
    if(surface) window.nativeRenderer.record(performance.now()-before,surface.width,surface.height);
  }
}
let draw;
const obsOnly=typeof obsView!=='undefined' && obsView;
try { draw = obsOnly?()=>{}:createRenderer(); } catch (error) { console.warn(error); }
if(!draw) {
  draw=createFallback();
  const picker=document.getElementById('scene');
  picker.value='0';
  picker.disabled=true;
  picker.options[0].text='Дым · без WebGL';
}
window.addEventListener("resize", () => render());
let paused = false, elapsed = 0, last = 0, frame;
function tick(now) {
  if((wallLayout && !androidWallpaper && !wallLayout.due(now,motion.matches)) ||
      (mobileBudget && !mobileBudget.due(now,window.tidelightConserve || motion.matches))) {
    frame=requestAnimationFrame(tick);
    return;
  }
  if (last) advance(Math.min(wallLayout?200:100, now-last)/1000);
  last = now;
  render();
  frame = requestAnimationFrame(tick);
}
function resume() {
  cancelAnimationFrame(frame);
  last = 0;
  mobileBudget?.reset();
  if (!videoView && !islandsView && !paused && !document.hidden && !window.wallpaperSuspended) frame = requestAnimationFrame(tick);
}
document.addEventListener('visibilitychange', resume);
window.addEventListener('keydown', event => {
  if (!settings.open && !panel.open && !event.target.closest('button,input') && event.code === 'Space' && !event.repeat) {
    togglePause();
  }
});


const appWindow = wallpaperView || window.tidelightAndroid ? null : window.__TAURI__?.window.getCurrentWindow();
const panel = document.querySelector('dialog');
const apps = document.querySelector('#apps');
const ambient = document.querySelector('#ambient');
const system = document.querySelector('#system');
const message = document.querySelector('output');
const bars = document.querySelectorAll('i');
const wave = document.getElementById('island-wave');
const waveBars = wave.querySelectorAll('span');
function updateWave() {
  const hidden=!selected || !!captureError;
  if(wave.hidden!==hidden) wave.hidden=hidden;
  if(hidden) return;
  const colors=appearance.inkColors().join(',');
  if(wave.style.getPropertyValue('--ink')!==colors) wave.style.setProperty('--ink',colors);
  waveBars.forEach((bar,i)=>{
    const start=Math.floor(i*equalizer.bins.length/waveBars.length);
    const end=Math.floor((i+1)*equalizer.bins.length/waveBars.length);
    let peak=0;
    for(let b=start;b<end;b++) peak=Math.max(peak,equalizer.bins[b]);
    bar.style.height=!motion.matches ? (4+Math.round(18*peak))+'px' : '';
  });
}
const invoke = wallpaperView ? null : window.__TAURI__?.core.invoke;
let captureEpoch=0;
let selected = '', pending = false, captureError = '';
let trackReset=null;
function beginTrack() {
  // Ignore in-flight reads and wait for the native FFT to reset before
  // accepting a first section. A late completion cannot release a newer reset.
  captureEpoch++;
  rhythm.receive(null);
  levels.fill(0);
  flow.fill(0);
  equalizer.clear();
  globalThis.cinema?.restart();
  if(!invoke) return;
  const pendingReset=invoke('reset_analysis').catch(()=>{});
  trackReset=pendingReset;
  pendingReset.then(()=>{if(trackReset===pendingReset) trackReset=null;});
}
async function pollSpectrum() {
  if (window.tidelightAndroid && paused && !panel.open) return;
  if (!selected || pending || trackReset || document.hidden) return;
  pending = true;
  const current = selected, epoch=captureEpoch;
  try {
    const started=performance.now();
    const [values,error,spectrum,features] = await invoke('spectrum');
    if (document.hidden || selected !== current || epoch!==captureEpoch) return;
    if(window.tidelightAndroid && error) return androidCaptureStopped(error);
    if(error) globalThis.recognition?.reset();
    else globalThis.recognition?.feed(spectrum,started,epoch);
    rhythm.receive(error?null:features,(started+performance.now())/2);
    levels.splice(0,7,...values);
    equalizer.bins.set(spectrum);
    captureError=error;
    updateWave();
    if (panel.open) {
      message.textContent = error || rhythm.label();
      bars.forEach((bar,i)=>bar.style.height = levels[i]*100+'%');
    }
  } catch (error) {
    if(epoch!==captureEpoch) return;
    globalThis.recognition?.reset();
    rhythm.receive(null);
    levels.fill(0);
    equalizer.bins.fill(0);
    captureError=message.textContent=String(error);
    updateWave();
  }
  finally { pending = false; }
}
if(invoke) {
  let timer;
  const followVisibility=()=>{
    clearInterval(timer);
    if(!document.hidden) timer=setInterval(pollSpectrum,33);
  };
  document.addEventListener('visibilitychange',followVisibility);
  followVisibility();
}
function togglePanel() {
  if (settings.open) settings.close();
  closePalette();
  hideHelp();
  if (panel.open) return dismiss(panel);
  panel.showModal();
  refresh();
}
document.querySelector('#close').onclick = () => dismiss(panel);
window.addEventListener('keydown', e => {
  if (!e.target.matches('input[type=text]') && e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey) togglePanel();
});
window.addEventListener('contextmenu', e => { if (!settings.open) {e.preventDefault(); togglePanel();} });

