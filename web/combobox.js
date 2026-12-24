// Keep the selects as data sources for presets and asynchronous audio discovery.
// The visible list lives in the dialog's top layer, never in an OS popup.
(() => {
  const menu = byId('choices');
  let active, rows=[], cursor=-1, query='', lastKey=0;
  const current = () => rows[cursor];
  function close() {
    if (!active) return;
    active.button.setAttribute('aria-expanded','false');
    active.button.removeAttribute('aria-activedescendant');
    active = null;
    if (menu.hidePopover && menu.matches(':popover-open')) menu.hidePopover();
    menu.hidden=true;
    menu.replaceChildren();
    rows=[];
    cursor=-1;
    query='';
  }
  function highlight(index, scroll=true) {
    if (!rows[index]) return;
    current()?.classList.remove('highlight');
    cursor=index;
    const row=current();
    row.classList.add('highlight');
    active.button.setAttribute('aria-activedescendant',row.id);
    if (scroll) {
      const bottom=row.offsetTop+row.offsetHeight+6;
      if (row.offsetTop<menu.scrollTop+6) menu.scrollTop=row.offsetTop-6;
      else if (bottom>menu.scrollTop+menu.clientHeight) menu.scrollTop=bottom-menu.clientHeight;
    }
  }
  function commit() {
    if (!active || !current()) return;
    const {select,button}=active;
    const row=current();
    const index=Number(row.dataset.index);
    // The native options can change before MutationObserver delivers a refresh.
    const option=select.options[index];
    if(select.disabled || !option || option.value!==row.dataset.value || !available(option)) {
      refresh(active);
      return;
    }
    close();
    button.focus({preventScroll:true});
    select.selectedIndex=index;
    select.dispatchEvent(new Event('input',{bubbles:true}));
    select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function available(option) {
    const parent=option.parentElement;
    return !option.disabled && !option.hidden && !parent.disabled &&
      !(parent.tagName==='OPTGROUP' && parent.hidden);
  }
  function open(field) {
    close();
    const {select,button}=field;
    if (select.disabled) return;
    active=field;
    button.focus({preventScroll:true});
    button.setAttribute('aria-expanded','true');
    menu.setAttribute('aria-label',field.name);
    const selectedIndex=buildRows(select);
    if (!rows.length) return close();
    select.closest('dialog').append(menu);
    menu.hidden=false;
    if(menu.showPopover) menu.showPopover();
    const up=position(button);
    menu.scrollTop=0;
    highlight(selectedIndex);
    animateUI(menu,up?'translateY(5px) scale(.985,.92)':'translateY(-5px) scale(.985,.92)',190);
    // A quick click may arrive while the dialog is still unfolding.
    const opening=transitions.get(select.closest('dialog'));
    opening?.finished.then(()=>{if(active===field) position(button);},()=>{});
  }
  function buildRows(select) {
    let group, selectedIndex=0;
    for (const option of select.options) {
      if (!available(option)) continue;
      if (group!==option.parentElement && option.parentElement.tagName==='OPTGROUP') {
        group=option.parentElement;
        const title=document.createElement('div');
        title.className='group-name';
        title.setAttribute('role','presentation');
        title.textContent=group.label;
        menu.append(title);
      }
      const row=document.createElement('div');
      row.setAttribute('role','option');
      row.id='choice-'+option.index;
      row.dataset.index=option.index;
      row.dataset.value=option.value;
      row.setAttribute('aria-selected',option.selected);
      row.textContent=option.label;
      if(option.selected) selectedIndex=rows.length;
      rows.push(row);
      menu.append(row);
    }
    return selectedIndex;
  }
  function refresh(field) {
    if(active!==field) return;
    const {select,button}=field;
    if(select.disabled || button.closest('[hidden],[inert]')) return close();
    const value=current()?.dataset.value;
    button.removeAttribute('aria-activedescendant');
    menu.replaceChildren();
    rows=[];
    cursor=-1;
    buildRows(select);
    if(!rows.length) return close();
    position(button);
    // Do not commit a neighbouring process when the highlighted one disappears.
    highlight(rows.findIndex(row=>row.dataset.value===value));
  }
  function position(button) {
    const box=button.getBoundingClientRect();
    const width=Math.min(innerWidth-20,Math.max(228,box.width));
    const above=box.top-16, below=innerHeight-box.bottom-16;
    menu.style.width=width+'px';
    menu.style.maxHeight='none';
    const height=Math.min(320,menu.scrollHeight+2);
    const up=below<height && above>below;
    const limit=Math.min(height,Math.max(90,up?above:below));
    const y=up?box.top-limit-6:box.bottom+6;
    Object.assign(menu.style,{
      maxHeight:limit+'px',
      left:Math.max(10,Math.min(box.left,innerWidth-width-10))+'px',
      top:Math.max(8,Math.min(y,innerHeight-limit-8))+'px',
      transformOrigin:up?'center bottom':'center top'
    });
    return up;
  }
  function onKey(event,field) {
    const key=event.key;
    if (event.ctrlKey || event.metaKey || event.isComposing) return;
    if (key==='Tab') {close();return;}
    if (event.altKey && !['ArrowUp','ArrowDown'].includes(key)) return;
    const printable=key.length===1 && key!==' ';
    if(key==='Escape' && !active) return;
    if(!active && printable && ['KeyS','KeyM'].includes(event.code)) return;
    if(!printable && !['Enter',' ','Escape','ArrowUp','ArrowDown','Home','End','PageDown','PageUp'].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (key==='Escape' || (event.altKey && key==='ArrowUp')) return close();
    if (event.altKey) {if(!active) open(field);return;}
    if (key==='Enter'||key===' ') {
      if(!event.repeat) active ? commit() : open(field);
      return;
    }
    const wasOpen=!!active;
    if (!active) open(field);
    if (!active) return;
    if (printable) {
      const now=performance.now();
      query=(now-lastKey>750?'':query)+key.toLocaleLowerCase();
      lastKey=now;
      highlight(rows.findIndex(row=>row.textContent.toLocaleLowerCase().startsWith(query)));
    } else if (key==='Home'||key==='End') highlight(key==='Home'?0:rows.length-1);
    else if(wasOpen) {
      const delta={ArrowUp:-1,ArrowDown:1,PageUp:-6,PageDown:6}[key];
      highlight(Math.max(0,Math.min(rows.length-1,cursor+delta)));
    }
  }
  for (const select of document.querySelectorAll('dialog select')) {
    const button=document.createElement('button');
    button.type='button';
    button.id=select.id+'-combo';
    button.className='combo';
    button.setAttribute('role','combobox');
    button.setAttribute('aria-controls',menu.id);
    button.setAttribute('aria-haspopup','listbox');
    button.setAttribute('aria-expanded','false');
    const name=select.getAttribute('aria-label') || select.labels[0]?.textContent || select.id;
    const field={button,select,name};
    for(const label of [...select.labels]) label.htmlFor=button.id;
    const caption=document.createElement('span');
    button.append(caption);
    select.hidden=true;
    select.after(button);
    function sync() {
      const text=(select.selectedOptions[0]||select.options[0])?.label || '—';
      if(caption.textContent!==text) caption.textContent=text;
      button.setAttribute('aria-label',name+' · '+text);
      button.disabled=select.disabled;
    }
    new MutationObserver(()=>{sync();refresh(field);})
      .observe(select,{childList:true,subtree:true,characterData:true,attributes:true,
        attributeFilter:['disabled','label','value','hidden','selected']});
    select.addEventListener('sync',sync);
    select.addEventListener('change',sync);
    button.onclick=()=>active===field?close():open(field);
    button.onkeydown=e=>onKey(e,field);
    select.closest('dialog').addEventListener('close',()=>{if(active===field) close();});
    sync();
  }
  menu.addEventListener('pointermove',e=>{
    const row=e.target.closest('[role=option]');
    if(row && e.pointerType==='mouse') highlight(rows.indexOf(row),false);
  });
  menu.addEventListener('click',e=>{
    const row=e.target.closest('[role=option]');
    if(row && rows.includes(row)) {highlight(rows.indexOf(row),false);commit();}
  });
  document.addEventListener('focusin',e=>{
    if(active && e.target!==active.button && !menu.contains(e.target)) close();
  });
  document.addEventListener('pointerdown',e=>{
    if (active && !menu.contains(e.target) && !active.button.contains(e.target)) close();
  },true);
  document.addEventListener('scroll',e=>{
    if (active && e.target.contains?.(active.button)) close();
  },true);
  window.addEventListener('resize',close);
  window.addEventListener('blur',close);
  if(!touchApp) document.documentElement.addEventListener('pointerleave',close);
})();
