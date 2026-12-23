const byId = id => document.getElementById(id);
const palette = byId('palette'), help = byId('help'), notice = byId('notice');
const modes = [
  ['Океан', '#008baf,#49ffe7'],
  ['В такт', '#ff5a85,#ffbc54,#875cff'],
  ['Градиент', '#ff9460,#ea5ccc,#665bff'],
  ['Сияние', '#97ff98,#13d2c5,#9168ff'],
  ['Закат', '#ffad3b,#ff4072,#7825be'],
  ['Спектр', '#ff6a7d,#f6ef55,#11efb6,#5874ff']
];
let mode = Number(localStorage.getItem('mode')) || 0;
if (!modes[mode]) mode = 0;
let hue = Number(localStorage.getItem('hue')) || 0;
let beat = 0, targetBeat = 0, armed = true;
let noticeTimer, idleTimer;
let colorTime = 0;
function advanceColor(dt,step) {
  // Hysteresis keeps one kick from stepping the palette across several frames.
  if (levels[6] < .24) armed = true;
  if (armed && levels[6] > .44) {
    armed = false;
    if (mode === 1) targetBeat += .153;
  }
  // Keep the color clock independent of smoke speed, including at zero.
  const smoothing = 10 ** (2*tuning.smooth-1);
  const tau = Math.max(motion.matches ? .38 : 0, .065*smoothing);
  beat += (targetBeat-beat)*(1-Math.exp(-dt/tau));
  colorTime += step / Math.sqrt(smoothing);
}
function colorState() {
  return [mode,hue + [0,beat,colorTime*.135,.025,-.49,colorTime*.05][mode]];
}
function announce(text) {
  notice.textContent = text;
  notice.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(()=>notice.classList.remove('visible'),1350);
}
function closePalette() {
  palette.hidden = true;
  byId('colors').setAttribute('aria-expanded','false');
}
function chooseMode(index, feedback=true) {
  mode = index;
  localStorage.setItem('mode',mode);
  byId('mode').textContent = modes[mode][0];
  byId('swatch').style.background = 'linear-gradient(125deg,'+modes[mode][1]+')';
  [...palette.children].forEach((button,i)=>button.setAttribute('aria-pressed',i===index));
  closePalette();
  if (feedback) announce(modes[index][0]+(mode===1 && !selected ? ' · M — подключить звук' : ''));
  render();
}
modes.forEach(([name, gradient],i)=>{
  const button = document.createElement('button');
  button.innerHTML = '<span class="sample"></span>'+name+'<kbd>'+(i+1)+'</kbd>';
  button.firstChild.style.background = 'linear-gradient(125deg,'+gradient+')';
  button.onclick = ()=>chooseMode(i);
  palette.append(button);
});
byId('colors').onclick = ()=>{
  if (!palette.hidden) return closePalette();
  hideHelp();
  palette.hidden = false;
  byId('colors').setAttribute('aria-expanded','true');
};
document.addEventListener('pointerdown',e=>{
  if (!e.target.closest('#palette,#colors')) closePalette();
});
byId('sound').onclick = togglePanel;
byId('min').onclick = ()=>appWindow?.minimize();
byId('max').onclick = ()=>appWindow?.toggleMaximize();
byId('quit').onclick = ()=>appWindow?.close();
byId('drag').onmousedown = e=>{
  if (e.button !== 0) return;
  if (e.detail === 2) appWindow?.toggleMaximize();
  else appWindow?.startDragging();
};
let fullscreen = false;
function setChrome(full) {
  fullscreen = full;
  concealHud();
  document.body.classList.toggle('full',full);
  byId('full').dataset.tip = full ? 'Выйти из полного экрана (F11)' : 'Полный экран (F11)';
  closePalette();
  hideHelp();
}
async function toggleFullscreen() {
  if (panel.open) panel.close();
  if (appWindow) {
    const full = !await appWindow.isFullscreen();
    await appWindow.setFullscreen(full);
    setChrome(full);
  } else if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}
byId('full').onclick = toggleFullscreen;
window.addEventListener('dblclick',e=>{
  if (e.target.matches('canvas')) toggleFullscreen();
});
document.addEventListener('fullscreenchange',()=>setChrome(!!document.fullscreenElement));
async function syncChrome() {
  if (appWindow) {
    const full = await appWindow.isFullscreen();
    if (fullscreen !== full) setChrome(full);
  }
}
window.addEventListener('resize',syncChrome);
const keys=byId('keys');
function hideHelp() {
  help.classList.remove('visible');
  help.setAttribute('aria-hidden','true');
  keys.setAttribute('aria-expanded','false');
}
function toggleHelp() {
  if(help.classList.contains('visible')) return hideHelp();
  closePalette();
  help.classList.add('visible');
  help.setAttribute('aria-hidden','false');
  keys.setAttribute('aria-expanded','true');
}
function togglePause() {
  paused=!paused;
  const button=byId('pause');
  button.querySelector('path').setAttribute('d',paused?'M7 4l12 8-12 8Z':'M8 5v14M16 5v14');
  const label=paused?'Продолжить':'Пауза';
  button.setAttribute('aria-label',label);
  button.dataset.tip=label+' (Пробел)';
  resume();
}
byId('pause').onclick=togglePause;
byId('eq-next').onclick=()=>equalizer.next();
keys.onclick=toggleHelp;
function concealHud() {
  clearTimeout(idleTimer);
  document.body.classList.add('idle');
  hideHelp();
  closePalette();
}
function leaveWindow() {
  document.body.classList.add('away');
  concealHud();
  notice.classList.remove('visible');
}
function revealHud(event) {
  document.body.classList.remove('idle','away');
  clearTimeout(idleTimer);
  const overControl = event?.target instanceof Element &&
    event.target.closest('#hud,#titlebar,#palette,#help');
  if (!overControl && !settings.open && !panel.open) idleTimer=setTimeout(concealHud,help.classList.contains('visible') ? 6500 : 2600);
}
document.documentElement.addEventListener('pointerleave',leaveWindow);
window.addEventListener('blur',leaveWindow);
window.addEventListener('pointermove',revealHud,{passive:true});
window.addEventListener('pointerdown',revealHud,{passive:true});
window.addEventListener('keydown',e=>{
  if(e.key==='Tab' || document.body.classList.contains('away') ||
    ['KeyH','KeyM','KeyS'].includes(e.code)) revealHud();
},true);
for(const overlay of [settings,panel]) overlay.addEventListener('close',()=> {
  if(!document.body.classList.contains('away')) revealHud();
});
document.addEventListener('focusin',e=>{
  if(e.target.closest('#hud,#titlebar') && e.target.matches(':focus-visible')) revealHud(e);
});
window.addEventListener('keydown',e=>{
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.matches('input[type=text]')) return;
  if (e.code==='KeyS') return toggleSettings();
  if (e.key==='F11') {
    if (settings.open) settings.close();
    e.preventDefault();
    toggleFullscreen();
    return;
  }
  if (settings.open || panel.open) return;
  if (e.key==='Escape') {
    if (help.classList.contains('visible')) return hideHelp();
    if (!palette.hidden) closePalette();
    else if (fullscreen) toggleFullscreen();
  }
  if (e.code==='KeyH') toggleHelp();
  if (e.code==='KeyE') equalizer.next();
  if (e.code==='KeyC') chooseMode((mode+1)%modes.length);
  if (/^Digit[1-6]$/.test(e.code)) chooseMode(Number(e.code.slice(-1))-1);
  if (e.key==='ArrowRight'||e.key==='ArrowLeft') {
    e.preventDefault();
    shiftHue(e.key==='ArrowRight'?1:-1);
    announce('Оттенок · '+Math.round(hue*360)+'°');
  }
});
chooseMode(mode,false);
syncChrome();
if (invoke) choose('');
resume();
