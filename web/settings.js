const settings = document.querySelector('#settings');
const controls = [...settings.querySelectorAll('#smoke-page input[type=range]')];
const tuning = {};
const storageKey = 'tidelight.effect.v1';
function applyControl(input) {
  const value = input.valueAsNumber;
  tuning[input.id] = value/100;
  const text = input.id === 'speed' ? (value/100).toFixed(2).replace('.',',')+'×' : value+'%';
  paintRange(input);
  input.previousElementSibling.textContent = text;
  input.setAttribute('aria-valuetext',text);
  if (input.id === 'sensitivity' && invoke) {
    invoke('set_sensitivity',{value}).catch(()=>announce('Не удалось применить чувствительность'));
  }
}
function saveTuning() {
  try {
    sceneStorage.setItem(storageKey,JSON.stringify(Object.fromEntries(
      controls.map(input=>[input.id,input.valueAsNumber])
    )));
    document.querySelector('#saved').textContent = 'Сохранено';
  } catch {
    document.querySelector('#saved').textContent = 'Не удалось сохранить';
  }
}
let stored;
try { stored = JSON.parse(sceneStorage.getItem(storageKey)); } catch { stored = null; }
for (const input of controls) {
  const value = stored?.[input.id];
  if (Number.isFinite(value)) input.value = value;
  applyControl(input);
  input.addEventListener('input',()=>{
    applyControl(input);
    saveTuning();
  });
}
document.querySelector('#reset').onclick = ()=>{
  for (const input of controls) {
    input.value = input.defaultValue;
    applyControl(input);
  }
  saveTuning();
};
function toggleSettings() {
  if (settings.open) return dismiss(settings);
  if (panel.open) panel.close();
  closePalette();
  hideHelp();
  refreshPreset();
  settings.showModal();
}
document.querySelector('#tune').onclick = toggleSettings;
document.querySelector('#done').onclick = ()=>dismiss(settings);
settings.addEventListener('click',e=>{
  if (e.target !== settings || e.detail === 0) return;
  const rect = settings.getBoundingClientRect();
  if (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) dismiss(settings);
});
