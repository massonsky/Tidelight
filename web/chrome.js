const byId = id => document.getElementById(id);
const palette = byId('palette'), help = byId('help'), notice = byId('notice');
const modes = [
  ['Океан', '#008baf,#49ffe7'],
  ['В такт', '#ff5a85,#ffbc54,#875cff'],
  ['Градиент', '#ff9460,#ea5ccc,#665bff'],
  ['Сияние', '#97ff98,#13d2c5,#9168ff'],
  ['Закат', '#ffad3b,#ff4072,#7825be'],
  ['Спектр', '#ff6a7d,#f6ef55,#11efb6,#5874ff'],
];
modes.push(['Обложка',coverPalette.colors.join(',')]);
let mode = Number(sceneStorage.getItem('mode') ?? (window.tidelightAndroid?COVER_MODE:0));
if (!modes[mode]) mode = 0;
let hue = Number(sceneStorage.getItem('hue')) || 0;
let beat = 0, targetBeat = 0, armed = true;
let noticeTimer, idleTimer;
let colorTime = 0;
function advanceColor(dt,step,pulse=levels[6]) {
  // Hysteresis keeps one kick from stepping the palette across several frames.
  if (pulse < .24) armed = true;
  if (armed && pulse > .44) {
    armed = false;
    if (mode === 1) targetBeat += .153;
  }
  // Keep the color clock independent of smoke speed, including at zero.
  const smoothing = 10 ** (2*modulation.factor('smooth',tuning.smooth)-1);
  const tau = Math.max(motion.matches ? .38 : 0, .065*smoothing);
  beat += (targetBeat-beat)*(1-Math.exp(-dt/tau));
  if(coverActive() && coverPalette.advance(dt,modulation.factor('smooth',tuning.smooth),modulation.value('hue',hue))) {
    const gradient='linear-gradient(125deg,'+coverPalette.colors.join(',')+')';
    byId('swatch').style.background=gradient;
    palette.children[COVER_MODE].firstChild.style.background=gradient;
  }
  colorTime += step / Math.sqrt(smoothing);
}
function coverActive() { return mode===COVER_MODE; }
function colorState() {
  return [mode,modulation.value('hue',hue) + [0,beat,colorTime*.135,.025,-.49,colorTime*.05,0][mode]];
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
  if (!modes[index]) return;
  const changed=coverActive() !== (index===COVER_MODE);
  mode = index;
  window.syncTray?.();
  if (feedback) globalThis.cinemaUI?.edit();
  if(changed) document.dispatchEvent(new Event('covermode'));
  sceneStorage.setItem('mode',mode);
  byId('mode').textContent = modes[mode][0];
  byId('swatch').style.background = 'linear-gradient(125deg,'+(coverActive()?coverPalette.colors.join(','):modes[mode][1])+')';
  [...palette.children].forEach((button,i)=>button.setAttribute('aria-pressed',i===index));
  closePalette();
  if (feedback) announce(modes[index][0]+(mode===1 && !selected ? (touchApp?' · Подключите звук':' · M — подключить звук') : ''));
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
byId('max').onclick = toggleMaximize;
byId('quit').onclick = ()=>appWindow?.close();
let fullscreen = false;
const island=byId('titlebar');
const hoverDelay=300, foldDelay=350;
let hoverTimer, foldTimer, hoverOrigin=null, dragAnchor=null;
function cancelHover() {
  clearTimeout(hoverTimer);
  hoverOrigin=null;
}
function foldIsland() {
  clearTimeout(foldTimer);
  cancelHover();
  island.classList.remove('expanded');
}
function hoverIsland(e) {
  if(e.buttons || e.pointerType==='touch' || island.classList.contains('expanded')) return;
  // Native window moves can replay pointer events on release. Wait for
  // movement relative to the window, not a change in screen coordinates.
  if(dragAnchor && Math.hypot(e.clientX-dragAnchor.x,e.clientY-dragAnchor.y)<12) return;
  dragAnchor=null;
  // Allow small involuntary movements, but not a slow pass across the island.
  if(hoverOrigin && Math.hypot(e.clientX-hoverOrigin.x,e.clientY-hoverOrigin.y)<12) return;
  cancelHover();
  hoverOrigin={x:e.clientX,y:e.clientY};
  hoverTimer=setTimeout(()=>{
    hoverOrigin=null;
    if(island.matches(':hover') && !panel.open && !settings.open) island.classList.add('expanded');
  },hoverDelay);
}
island.addEventListener('pointerenter',e=>{
  clearTimeout(foldTimer);
  hoverIsland(e);
});
island.addEventListener('pointermove',hoverIsland);
island.addEventListener('pointerleave',()=>{
  cancelHover();
  if(island.classList.contains('expanded')) foldTimer=setTimeout(foldIsland,foldDelay);
});
island.addEventListener('pointercancel',foldIsland);
window.addEventListener('pointerdown',cancelHover,true);
function dragWindow(e) {
  dragAnchor={x:e.clientX,y:e.clientY};
  foldIsland();
  appWindow.startDragging();
}
let dragOrigin=null, moved=false;
function cancelDrag() { dragOrigin=null; }
window.addEventListener('mousedown',e=>{
  moved=false;
  dragAnchor=null;
  cancelDrag();
  if(!appWindow || fullscreen || e.button!==0 || settings.open || panel.open) return;
  if(e.target.closest('#window-actions,#transport')) return;
  if(e.target.closest('#titlebar') && !e.target.closest('#track-chip')) {
    if(e.detail===2) toggleMaximize();
    else dragWindow(e);
    return;
  }
  // Keep track clicks and canvas double-clicks until a real drag begins.
  if(e.target.closest('#track-chip,canvas')) dragOrigin={x:e.clientX,y:e.clientY};
});
window.addEventListener('mousemove',e=>{
  if(!dragOrigin) return;
  if(!(e.buttons&1) || fullscreen) return cancelDrag();
  if(Math.hypot(e.clientX-dragOrigin.x,e.clientY-dragOrigin.y)<5) return;
  cancelDrag();
  moved=true;
  dragWindow(e);
});
for(const event of ['mouseup','blur','pointercancel']) window.addEventListener(event,cancelDrag);
window.addEventListener('click',e=>{
  if(moved && e.detail && e.target.closest('#track-chip')) {
    e.stopPropagation();
    e.preventDefault();
    byId('track-chip').blur();
  }
},true);
function setChrome(full) {
  fullscreen = full;
  concealHud();
  document.body.classList.toggle('full',full);
  const label=full?'Выйти из полного экрана':'Полный экран';
  byId('full').dataset.tip=label+' (F11)';
  byId('full').setAttribute('aria-label',label);
  closePalette();
  hideHelp();
}
async function toggleFullscreen() {
  if (panel.open) panel.close();
  if (appWindow) {
    await changeWindow(async()=>appWindow.setFullscreen(!await appWindow.isFullscreen()));
  } else if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}
byId('full').onclick = toggleFullscreen;
window.addEventListener('dblclick',e=>{
  if (!moved && e.target.matches('canvas')) {
    if(touchApp) togglePause();
    else toggleFullscreen();
  }
});
document.addEventListener('fullscreenchange',()=>{
  if(!appWindow) setChrome(!!document.fullscreenElement);
});
let chromeRevision=0,windowChange=Promise.resolve();
function toggleMaximize() {
  if(appWindow) return changeWindow(()=>appWindow.toggleMaximize());
}
function changeWindow(operation) {
  // Serialize double-clicks and consecutive F11 presses. A mode change can
  // leave the viewport dimensions untouched, so always query after it.
  windowChange=windowChange.then(async()=>{
    ++chromeRevision;
    try {await operation();}
    catch {announce('Не удалось изменить режим окна');}
    finally {await syncChrome();}
  });
  return windowChange;
}
async function syncChrome() {
  if(!appWindow) return;
  const revision=++chromeRevision;
  try {
    const [full,maximized]=await invoke('frame_state');
    if(revision!==chromeRevision) return;
    document.body.classList.toggle('maximized',maximized);
    const max=byId('max');
    max.dataset.tip=maximized?'Восстановить окно':'Развернуть окно';
    max.setAttribute('aria-label',max.dataset.tip);
    if(fullscreen!==full) setChrome(full);
  } catch(error) {
    if(revision===chromeRevision) console.warn('Не удалось обновить границы окна',error);
  }
}
window.addEventListener('resize',syncChrome);
window.addEventListener('focus',syncChrome);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) return syncChrome();});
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
  if(window.nativeRenderer) byId('render-stats').textContent=paused?'Пауза':'Ожидание кадров…';
  window.syncTray?.();
  if(wallpaperActive) sceneStorage.setItem('tidelight.wallpaper.paused',paused?'1':'0');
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
  foldIsland();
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
  if(dragAnchor && event?.type==='pointermove' && !event.buttons &&
    !island.contains(event.target)) dragAnchor=null;
  document.body.classList.remove('idle','away');
  clearTimeout(idleTimer);
  const overControl = event?.target instanceof Element &&
    event.target.closest('#hud,#titlebar,#palette,#help');
  if (!overControl && !settings.open && !panel.open) idleTimer=setTimeout(concealHud,help.classList.contains('visible') ? 6500 : 2600);
}
if(!touchApp) {
  document.documentElement.addEventListener('pointerleave',leaveWindow);
  window.addEventListener('blur',leaveWindow);
}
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
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key==='F11') {
    e.preventDefault();
    if(e.repeat) return;
    if (settings.open) settings.close();
    return toggleFullscreen();
  }
  if (e.repeat || e.target.matches('input[type=text]')) return;
  if (e.code==='KeyS') return toggleSettings();
  if (e.code==='KeyF' && !panel.open) return effects.toggle();
  if (settings.open || panel.open) return;
  if (e.key==='Escape') {
    if (help.classList.contains('visible')) return hideHelp();
    if (!palette.hidden) closePalette();
    else if (fullscreen) toggleFullscreen();
  }
  if (e.code==='KeyH') toggleHelp();
  if (e.code==='KeyV' && !byId('scene').disabled) {
    globalThis.cinemaUI?.manual();
    const step=e.shiftKey?-1:1;
    scenes.set((scenes.cycle.choice+step+sceneNames.length)%sceneNames.length);
    refreshPreset();
    render();
    announce('Сцена · '+sceneNames[scenes.cycle.choice]);
  }
  if (e.code==='KeyE') equalizer.next();
  if (e.code==='KeyC') chooseMode((mode+1)%modes.length);
  if (/^Digit[1-7]$/.test(e.code)) chooseMode(Number(e.code.slice(-1))-1);
  if (e.target.matches('#transport input')) return;
  if (e.key==='ArrowRight'||e.key==='ArrowLeft') {
    e.preventDefault();
    shiftHue(e.key==='ArrowRight'?1:-1);
    announce('Оттенок · '+Math.round(hue*360)+'°');
  }
});
chooseMode(mode,false);
syncChrome();

resume();
