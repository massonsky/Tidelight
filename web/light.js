const motion = matchMedia('(prefers-reduced-motion: reduce)');
const levels = Array(7).fill(0);
// Follow the sound with separate attack and release times. Integrate
// velocity instead of jumping to a different noise phase on each beat.
const flow = Array(7).fill(0);
function advance(dt) {
  equalizer.advance(dt);
  effects.advance(dt);
  for (let i=0; i<7; ++i) {
    const attack = i===6 ? .022 : i<2 ? .052 : .13;
    const release = i===6 ? .105 : i<2 ? .19 : .34;
    const tau = levels[i]>flow[i] ? attack : release;
    flow[i] += (levels[i]-flow[i]) * (1-Math.exp(-dt/tau));
  }
  const speed = .33 + .35*flow[2] + .28*flow[5] + 1.4*flow[6];
  const step = dt * speed * (motion.matches ? .2 : 1);
  elapsed += step * tuning.speed;
  advanceColor(dt,step);
}
function render() {
  if(islandsView) return;
  const audio = motion.matches ? flow.map(v=>v*.24) : flow.slice();
  for (const band of [0,1,6]) audio[band] *= tuning.pulse;
  draw(elapsed,audio);
  equalizer.paint();
  lens.paint(true);
}
let draw;
try { draw = createRenderer(); } catch (error) { console.warn(error); }
draw ??= createFallback();
window.addEventListener("resize", () => render());
let paused = false, elapsed = 0, last = 0, frame;
function tick(now) {
  if(mobileBudget && !mobileBudget.due(now,window.tidelightConserve || motion.matches)) {
    frame=requestAnimationFrame(tick);
    return;
  }
  if (last) advance(Math.min(100, now-last)/1000);
  last = now;
  render();
  frame = requestAnimationFrame(tick);
}
function resume() {
  cancelAnimationFrame(frame);
  last = 0;
  mobileBudget?.reset();
  if (!islandsView && !paused && !document.hidden && !window.wallpaperSuspended) frame = requestAnimationFrame(tick);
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
    bar.style.height=!motion.matches ? (4+Math.round(18*Math.min(1,levels[i]*1.6)))+'px' : '';
  });
}
const invoke = wallpaperView ? null : window.__TAURI__?.core.invoke;
let selected = '', pending = false, captureError = '';
if (invoke) setInterval(async () => {
  if (window.tidelightAndroid && paused && !panel.open) return;
  if (!selected || pending || (document.hidden && (window.tidelightAndroid || !panel.open))) return;
  pending = true;
  const current = selected;
  try {
    const [values,error,spectrum] = await invoke('spectrum');
    if (selected !== current) return;
    if(window.tidelightAndroid && error) return androidCaptureStopped(error);
    levels.splice(0,7,...values);
    equalizer.bins.set(spectrum);
    captureError=error;
    updateWave();
    if (panel.open) {
      message.textContent = error || (values[5]>.002 ? 'Есть сигнал' : 'Ожидание звука…');
      bars.forEach((bar,i)=>bar.style.height = levels[i]*100+'%');
    }
  } catch (error) { captureError=message.textContent=String(error); updateWave(); }
  finally { pending = false; }
},33);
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

