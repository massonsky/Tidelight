// Values are in the same units as the sliders. Hue is measured in turns.
function genre(name, mode, sensitivity, pulse, speed, smooth, hue = 0) {
  return {name, mode, hue, sensitivity, pulse, speed, smooth};
}
const genres = [
  genre('Эмбиент', 3, 25, 30, 40, 90),
  genre('Lo-fi', 4, 45, 55, 60, 80),
  genre('Хип-хоп', 1, 55, 155, 85, 45),
  genre('Хаус', 2, 60, 120, 125, 55),
  genre('Техно', 1, 65, 145, 155, 25),
  genre('Drum & Bass', 5, 70, 130, 195, 30),
  genre('Рок', 5, 45, 115, 135, 40),
  genre('Джаз', 4, 55, 65, 80, 70),
  genre('Классика', 0, 35, 40, 55, 85)
];
const presetKey = 'tidelight.presets.v1';
const selectionKey = 'tidelight.activePreset';
const picker = byId('preset'), colorPicker = byId('preset-color');
const nameField = byId('preset-name'), saved = byId('saved');
let custom = [];
try {
  const data = JSON.parse(sceneStorage.getItem(presetKey));
  if (Array.isArray(data)) custom = data.filter(item =>
    typeof item?.name === 'string' && Number.isInteger(item.mode) && modes[item.mode] &&
    Number.isFinite(item.hue) && controls.every(input=>Number.isFinite(item[input.id]))).map(item=>({routes:{},overlay:0,appearance:appearance.defaults,glass:lens.options,effects:effects.defaults,...item}));
} catch { saved.textContent='Не удалось прочитать пресеты'; }
let activeName = sceneStorage.getItem(selectionKey) || '';
function currentPreset() {
  return [...genres,...custom].find(item=>item.name===activeName);
}
function snapshot(name) {
  return {name,mode,hue,routes:modulation.routes,scene:scenes.cycle.choice,overlay:equalizer.style,appearance:appearance.current,glass:lens.options,effects:effects.options,...Object.fromEntries(controls.map(input=>[input.id,input.valueAsNumber]))};
}
function rebuildPicker() {
  const manual = new Option('Свои настройки','');
  manual.disabled = true;
  picker.replaceChildren(manual);
  for (const [title,items] of [['Мои пресеты',custom],['Жанры',genres]]) {
    if (!items.length) continue;
    const group = document.createElement('optgroup');
    group.label = title;
    for (const item of items) group.append(new Option(item.name,item.name));
    picker.append(group);
  }
}
function refreshPreset() {
  globalThis.cinemaUI?.edit();
  window.syncTray?.();
  window.presetStudio?.sync();
  const item = currentPreset();
  const modified = item && Object.entries(snapshot(item.name)).some(([key,value])=>
    item[key]!==undefined && JSON.stringify(item[key])!==JSON.stringify(value));
  const personal = custom.includes(item);
  picker.value = item?.name || '';
  colorPicker.value = String(mode);
  for (const select of settings.querySelectorAll('select')) select.dispatchEvent(new Event('sync'));
  byId('degrees').textContent = Math.round(hue*360)+'°';
  byId('restore').hidden = !modified;
  byId('update').hidden = byId('remove').hidden = !personal;
  byId('update').disabled = !modified;
}
function shiftHue(direction) {
  hue = ((Math.round(hue*12)+direction+12)%12)/12;
  sceneStorage.setItem('hue',hue);
  refreshPreset();
  render();
}
function finishEditing() {
  byId('editor').hidden = byId('confirm-delete').hidden = true;
  byId('actions').hidden = false;
  nameField.value = '';
  nameField.setCustomValidity('');
}
function selectPreset(name) {
  finishEditing();
  activeName = name;
  sceneStorage.setItem(selectionKey,name);
  applyPreset(currentPreset());
}
function applyPreset(item) {
  if (item) {
    modulation.apply(item.routes);
    for (const input of controls) {
      input.value = item[input.id];
      applyControl(input);
    }
    saveTuning();
    hue = item.hue;
    sceneStorage.setItem('hue',hue);
    if (item.scene!==undefined) scenes.set(item.scene);
    if (item.glass) lens.apply(item.glass);
    if (item.effects) effects.apply(item.effects);
    if (item.appearance) appearance.apply(item.appearance);
    if (item.overlay!==undefined) equalizer.set(item.overlay);
    chooseMode(item.mode,false);
    if (mode===1 && !selected) saved.textContent=touchApp?'Подключите звук':'M — подключить звук';
  }
  refreshPreset();
}
function persist(items,name,feedback) {
  try {
    sceneStorage.setItem(presetKey,JSON.stringify(items));
  } catch {
    saved.textContent='Не удалось сохранить пресеты';
    return;
  }
  custom = items;
  rebuildPicker();
  selectPreset(name);
  saved.textContent = feedback;
  window.presetStudio?.rebuild();
  window.wallControls?.refresh();
  return true;
}
picker.onchange = ()=>selectPreset(picker.value);
modes.forEach(([name],i)=>colorPicker.add(new Option(name,String(i))));
colorPicker.onchange = ()=>{
  chooseMode(Number(colorPicker.value),false);
  refreshPreset();
};
byId('cooler').onclick = ()=>shiftHue(-1);
byId('warmer').onclick = ()=>shiftHue(1);
byId('restore').onclick = ()=>selectPreset(activeName);
byId('create').onclick = ()=>{
  byId('actions').hidden = true;
  byId('editor').hidden = false;
  nameField.focus();
  byId('editor').scrollIntoView({block:'nearest'});
};
nameField.oninput = ()=>nameField.setCustomValidity('');
byId('editor').onsubmit = event=>{
  event.preventDefault();
  const name = nameField.value.trim().normalize();
  const duplicate = [...genres,...custom].some(item=>item.name.toLowerCase()===name.toLowerCase());
  if (!name || duplicate) {
    nameField.setCustomValidity(duplicate?'Это имя уже занято':'Введите название');
    nameField.reportValidity();
    return;
  }
  persist([...custom,snapshot(name)],name,'Пресет сохранён');
};
byId('update').onclick = ()=>{
  persist(custom.map(item=>item.name===activeName?snapshot(activeName):item),activeName,'Пресет обновлён');
};
byId('remove').onclick = ()=>{
  byId('actions').hidden = true;
  byId('confirm-delete').hidden = false;
  byId('confirm-delete').querySelector('span').textContent = 'Удалить «'+activeName+'»?';
  byId('keep').focus();
};
byId('delete').onclick = ()=>persist(custom.filter(item=>item.name!==activeName),'','Пресет удалён');
byId('keep').onclick = byId('cancel').onclick = finishEditing;
settings.addEventListener('close',finishEditing);
byId('reset').addEventListener('click',()=>{
  modulation.apply({});
  scenes.set(0);
  appearance.apply(appearance.defaults);
  effects.apply(effects.defaults);
  selectPreset('');
  render();
});
controls.forEach(input=>input.addEventListener('input',refreshPreset));
rebuildPicker();
refreshPreset();
