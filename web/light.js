const motion = matchMedia('(prefers-reduced-motion: reduce)');
const levels = Array(7).fill(0);
// Follow the sound with separate attack and release times. Integrate
// velocity instead of jumping to a different noise phase on each beat.
const flow = Array(7).fill(0);
function advance(dt) {
  equalizer.advance(dt);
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
  if (last) advance(Math.min(100, now-last)/1000);
  last = now;
  render();
  frame = requestAnimationFrame(tick);
}
function resume() {
  cancelAnimationFrame(frame);
  last = 0;
  if (!paused && !document.hidden) frame = requestAnimationFrame(tick);
}
document.addEventListener('visibilitychange', resume);
window.addEventListener('keydown', event => {
  if (!settings.open && !panel.open && !event.target.closest('button') && event.code === 'Space' && !event.repeat) {
    togglePause();
  }
});


const appWindow = window.__TAURI__?.window.getCurrentWindow();
const panel = document.querySelector('dialog');
const apps = document.querySelector('#apps');
const ambient = document.querySelector('#ambient');
const system = document.querySelector('#system');
const message = document.querySelector('output');
const bars = document.querySelectorAll('i');
const invoke = window.__TAURI__?.core.invoke;
let selected = '', pending = false;
function indicate() {
  ambient.setAttribute('aria-pressed', selected === '');
  system.setAttribute('aria-pressed', selected === 'system');
  apps.value = selected === 'system' ? '' : selected;
  apps.dispatchEvent(new Event('sync'));
  bars.forEach((bar,i)=>bar.style.height = levels[i]*100+'%');
}
async function refresh() {
  apps.disabled = true;
  apps.replaceChildren(new Option('Поиск приложений…',''));
  try {
    const sources = await invoke('applications');
    apps.replaceChildren(new Option(sources.length ? 'Выбрать приложение' : 'Нет приложений',''));
    apps.options[0].disabled = true;
    for (const [id,label] of sources) apps.add(new Option(label,id));
    apps.disabled = !sources.length;
    indicate();
  } catch (error) {
    apps.replaceChildren(new Option('Список недоступен',''));
    message.textContent = String(error);
  }
}
async function choose(source) {
  try {
    await invoke('select_source',{source});
    selected = source;
    document.querySelector('#sound').classList.toggle('active',!!source);
    levels.fill(0);
    equalizer.clear();
    message.textContent = '';
    indicate();
  } catch (error) { message.textContent = String(error); }
}
setInterval(async () => {
  if (!selected || pending || (document.hidden && !panel.open)) return;
  pending = true;
  const current = selected;
  try {
    const [values,error,spectrum] = await invoke('spectrum');
    if (selected !== current) return;
    levels.splice(0,7,...values);
    equalizer.bins.set(spectrum);
    if (panel.open) {
      message.textContent = error || (values[5]>.002 ? 'Есть сигнал' : 'Ожидание звука…');
      bars.forEach((bar,i)=>bar.style.height = levels[i]*100+'%');
    }
  } catch (error) { message.textContent = String(error); }
  finally { pending = false; }
},33);
function togglePanel() {
  if (settings.open) settings.close();
  closePalette();
  hideHelp();
  if (panel.open) return dismiss(panel);
  panel.showModal();
  indicate();
  refresh();
}
ambient.onclick = () => choose('');
system.onclick = () => choose('system');
apps.onchange = () => choose(apps.value);
document.querySelector('#refresh').onclick = refresh;
document.querySelector('#close').onclick = () => dismiss(panel);
window.addEventListener('keydown', e => {
  if (!e.target.matches('input[type=text]') && e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey) togglePanel();
});
window.addEventListener('contextmenu', e => { if (!settings.open) {e.preventDefault(); togglePanel();} });

