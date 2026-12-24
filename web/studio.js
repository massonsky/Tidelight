if(!wallpaperView) window.presetStudio=(()=>{
  const target=byId('route-target'),source=byId('route-source'),depth=byId('route-depth');
  const gallery=byId('gallery'),cards=byId('scene-cards'),filter=byId('gallery-filter');
  const status=byId('studio-status'),file=byId('scene-file');
  const field=byId('rule-type'),term=byId('rule-text'),choice=byId('rule-preset');
  function read(key) {
    try {
      const value=JSON.parse(sceneStorage.getItem('tidelight.'+key+'.v1'));
      if(Array.isArray(value)) return value;
    } catch {}
    return [];
  }
  function write(key,items) {
    try {sceneStorage.setItem('tidelight.'+key+'.v1',JSON.stringify(items));}
    catch {saved.textContent='Не удалось сохранить изменения';}
  }
  let stars=new Set(read('stars')), rules=read('rules').filter(r=>typeof r?.value==='string'&&['album','artist','genre'].includes(r.field));
  const items=()=>[...custom,...genres];
  const button=(label,click)=>{
    const b=document.createElement('button');
    b.type='button';
    b.textContent=label;
    b.onclick=click;
    return b;
  };
  for(const [id,[,,label]] of Object.entries(studioTargets)) target.add(new Option(label,id));
  for(const [id,label] of Object.entries(studioSources)) source.add(new Option(label,id));
  const sets=byId('route-preset'),editor=byId('route-editor'),nameInput=byId('route-name');
  const feedback=byId('route-status'),undo=byId('route-undo'),remove=byId('route-delete');
  let personal=read('reactions').filter(s=>typeof s?.name==='string' && s.name.trim() &&
    s.name.length<=40 && validRoutes(s.routes)).slice(0,64);
  let previous=null;
  function rebuildSets() {
    const manual=new Option('Свои привязки','');
    manual.disabled=true;
    sets.replaceChildren(manual);
    for(const [title,group] of [['Мои наборы',personal],['Готовые наборы',reactionSets]]) {
      if(!group.length) continue;
      const block=document.createElement('optgroup');
      block.label=title;
      for(const item of group) block.append(new Option(item.name,item.name));
      sets.append(block);
    }
  }
  function syncSet() {
    const match=[...personal,...reactionSets].find(s=>sameRoutes(s.routes,modulation.routes));
    sets.value=match?.name||'';
    sets.dispatchEvent(new Event('sync'));
    remove.hidden=!personal.includes(match);
    byId('route-info').textContent=match?.info||'Меняются только привязки к звуку. Сцена и палитра сохраняются.';
    byId('route-save').disabled=!!match;
    undo.disabled=!previous;
  }
  function replace(routes) {
    editor.hidden=true;
    feedback.textContent='';
    modulation.apply(routes);
    target.value=Object.keys(routes)[0]||'speed';
    refreshPreset();
    render();
  }
  sets.onchange=()=>{
    const item=[...personal,...reactionSets].find(s=>s.name===sets.value);
    if(!item) return;
    previous=modulation.routes;
    replace(item.routes);
  };
  undo.onclick=()=>{
    const routes=previous;
    previous=null;
    if(routes) replace(routes);
  };
  function storeSets(next) {
    try {sceneStorage.setItem('tidelight.reactions.v1',JSON.stringify(next));}
    catch {feedback.textContent='Не удалось сохранить наборы';return;}
    personal=next;
    rebuildSets();
    syncSet();
    editor.hidden=true;
    feedback.textContent='';
  }
  byId('route-save').onclick=()=>{
    editor.hidden=false;
    nameInput.value='';
    nameInput.focus();
  };
  byId('route-cancel').onclick=()=>{editor.hidden=true;feedback.textContent='';};
  byId('route-add').onclick=()=>{
    const name=nameInput.value.trim();
    if(!name || [...personal,...reactionSets].some(s=>s.name===name)) {
      feedback.textContent='Введите уникальное название';return;
    }
    if(personal.length>=64) {feedback.textContent='Сохранено 64 набора. Удалите один из них.';return;}
    if(![...personal,...reactionSets].some(s=>sameRoutes(s.routes,modulation.routes)))
      storeSets([{name,routes:modulation.routes},...personal]);
  };
  nameInput.onkeydown=e=>{
    if(e.key==='Enter') {e.preventDefault();byId('route-add').click();}
  };
  remove.onclick=()=>{
    const name=sets.value;
    if(personal.some(s=>s.name===name) && confirm('Удалить набор «'+name+'»?'))
      storeSets(personal.filter(s=>s.name!==name));
  };
  rebuildSets();
  function showRoute() {
    const r=modulation.routes[target.value];
    source.value=r?.source||'';
    source.dispatchEvent(new Event('sync'));
    depth.disabled=!r;
    depth.value=r?.amount??25;
    byId('route-percent').textContent=r?r.amount+'%':'—';
    paintRange(depth);
    byId('route-hint').textContent=studioOwn(effects.options,target.value)&&!effects.options.enabled?
      'Включите эффекты на всё окно':studioOwn(appearance.current,target.value)&&!equalizer.style?
      'Выберите форму эквалайзера':'Отрицательная глубина уменьшает значение в такт.';
  }
  target.onchange=showRoute;
  source.onchange=depth.oninput=()=>{
    const next={...modulation.routes};
    if(source.value) next[target.value]={source:source.value,amount:depth.valueAsNumber};
    else delete next[target.value];
    modulation.apply(next);
    refreshPreset();
    render();
  };
  function sync() {
    syncSet();
    showRoute();
    byId('route-list').replaceChildren(...Object.entries(modulation.routes).map(([id,r])=>
      button(studioTargets[id][2]+' ← '+studioSources[r.source]+' '+r.amount+'%',()=>{
        target.value=id;
        target.dispatchEvent(new Event('sync'));
        showRoute();
        depth.focus();
      })));
    for(const b of cards.querySelectorAll('.scene-card')) b.setAttribute('aria-pressed',b.title===activeName);
  }

  // One detached GL surface shared by visible cards. Full-window
  // passes are deliberately omitted from the thumbnail budget.
  const surface=document.createElement('canvas');
  const visible=new Map();
  let drawPreview,timer;
  surface.invalidate=()=>{drawPreview=undefined;};
  function paintCards() {
    clearTimeout(timer);
    if(!gallery.open||!settings.open||document.hidden||!visible.size) return;
    if(drawPreview===undefined) {
      try {drawPreview=createRenderer(surface);} catch {drawPreview=null;}
    }
    const seconds=motion.matches?1:performance.now()/1000;
    for(const [canvas,item] of visible) {
      const ctx=canvas.getContext('2d');
      const preset={scene:scenes.cycle.choice,overlay:equalizer.style,appearance:appearance.current,...item};
      if(drawPreview) {
        drawPreview(seconds*preset.speed/100,flow,preset);
        ctx.drawImage(surface,0,0);
      } else {
        const gradient=ctx.createLinearGradient(0,0,144,80);
        const colors=modes[item.mode][1].split(',');
        colors.forEach((c,i)=>gradient.addColorStop(i/(colors.length-1),c));
        ctx.fillStyle=gradient;
        ctx.fillRect(0,0,144,80);
      }
      equalizer.preview(ctx,preset,seconds);
    }
    if(drawPreview&&!motion.matches) timer=setTimeout(paintCards,touchApp?200:125);
  }
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries) {
      if(e.isIntersecting && cards.contains(e.target)) visible.set(e.target,e.target.preset);
      else visible.delete(e.target);
    }
    paintCards();
  });
  function rebuildCards() {
    observer.disconnect();
    visible.clear();
    cards.replaceChildren();
    if(!gallery.open) return;
    for(const item of items()) {
      const name=item.name;
      if(filter.value==='own'&&!custom.includes(item)||filter.value==='stars'&&!stars.has(name)) continue;
      const box=document.createElement('div'),frame=document.createElement('canvas');
      const card=button(name,()=>selectPreset(name));
      card.title=name;
      card.className='scene-card';
      card.setAttribute('aria-pressed',activeName===name);
      frame.width=144;
      frame.height=80;
      frame.preset=item;
      card.prepend(frame);
      const star=button(stars.has(name)?'★':'☆',()=>{
        if(stars.has(name)) stars.delete(name); else stars.add(name);
        write('stars',[...stars]);
        star.textContent=stars.has(name)?'★':'☆';
        star.setAttribute('aria-pressed',stars.has(name));
        if(filter.value==='stars') rebuildCards();
      });
      star.className='scene-star';
      star.setAttribute('aria-label','Избранное · '+name);
      star.setAttribute('aria-pressed',stars.has(name));
      box.append(card,star);
      cards.append(box);
      observer.observe(frame);
    }
    if(!cards.children.length) cards.textContent='Здесь пока нет пресетов';
  }
  gallery.ontoggle=filter.onchange=rebuildCards;
  document.addEventListener('visibilitychange',paintCards);
  motion.addEventListener?.('change',paintCards);
  byId('shuffle-scene').onclick=()=>{
    selectPreset('');
    applyPreset(randomScene(snapshot('Сцена')));
    status.textContent='Новая сцена · выберите «Сохранить как…», чтобы оставить её в галерее.';
    render();
  };
  const importer=byId('scene-import');
  async function importScene(read) {
    if(importer.disabled) return;
    importer.disabled=true;
    try {
      const data=await read();
      if(data===null) return;
      const p=parseSceneFile(data);
      p.name=uniqueSceneName(p.name,items());
      filter.value='own';
      filter.dispatchEvent(new Event('sync'));
      if(persist([...custom,p],p.name,'Пресет импортирован')) status.textContent='Добавлено · '+p.name;
      else status.textContent=saved.textContent;
    } catch(err) {status.textContent=String(err.message||err);}
    finally {importer.disabled=false;}
  }
  importer.onclick=()=>window.tidelightAndroid?importScene(()=>invoke('import_preset')):file.click();
  file.onchange=()=>{
    const input=file.files[0];
    file.value='';
    if(input) return importScene(async()=>{
      if(input.size>65536) throw Error('Максимальный размер файла 64 КБ');
      return new TextDecoder('utf-8',{fatal:true}).decode(await input.arrayBuffer());
    });
  };
  const exporter=byId('scene-export');
  exporter.onclick=async()=>{
    exporter.disabled=true;
    try {
      const data=JSON.stringify({format:'tidelight',version:1,preset:snapshot(activeName||'Сцена')},null,2);
      parseSceneFile(data);
      const result=await invoke('export_preset',{data});
      status.textContent='Загрузки · '+result.name;
    } catch(err) {status.textContent=String(err.message||err);}
    finally {exporter.disabled=false;}
  };
  function showRules() {
    byId('rule-list').replaceChildren(...rules.map(r=>{
      const label=[...field.options].find(o=>o.value===r.field).text;
      const b=button(label+' · '+r.value+' → '+r.name+' ×',()=>{
        rules=rules.filter(item=>item!==r);
        write('rules',rules);
        showRules();
      });
      b.setAttribute('aria-label','Удалить правило '+b.textContent);
      return b;
    }));
  }
  byId('rule-add').onclick=()=>{
    const value=term.value.trim();
    if(!value) return term.focus();
    rules=rules.filter(r=>r.field!==field.value||ruleKey(r.value)!==ruleKey(value));
    rules.push({field:field.value,value,name:choice.value});
    write('rules',rules);
    term.value='';
    showRules();
  };
  function rebuild() {
    const names=items().map(i=>i.name);
    choice.replaceChildren(...names.map(name=>new Option(name,name)));
    if(activeName) choice.value=activeName;
    stars=new Set([...stars].filter(n=>names.includes(n)));
    rules=rules.filter(r=>names.includes(r.name));
    write('stars',[...stars]);
    write('rules',rules);
    showRules();
    rebuildCards();
  }
  let lastTrack='',applied=null;
  const priority={genre:1,artist:2,album:3};
  function track(song,extra,key) {
    if(lastTrack!==key) {lastTrack=key;applied=null;}
    if(!song||settings.open||!rules.length||applied?.field==='album') return;
    const match=matchingRule(song,extra,rules);
    // Metadata can arrive in stages. Only a more specific rule can replace
    // one already applied to this recording, even if a tag drops out.
    if(!match || (applied && priority[match.field]<=priority[applied.field])) return;
    const previous=applied;
    applied=match;
    if(previous?.name===match.name) return;
    selectPreset(match.name);
    return true;
  }
  rebuild();
  sync();
  return {sync,rebuild,track};
})();
