const transitions = new WeakMap();
function animateUI(element,from,duration=250,exit=false) {
  const running=transitions.get(element);
  const start={opacity:0,transform:motion.matches?'none':from};
  const end={opacity:1,transform:'none'};
  if (running) {
    const computed=getComputedStyle(element);
    const current={opacity:computed.opacity,transform:computed.transform};
    Object.assign(exit?end:start,current);
    running.cancel();
  }
  const easing='cubic-bezier(.23,1,.32,1)';
  const animation=element.animate(exit?[end,start]:[start,end],{
    duration:motion.matches?100:duration,easing
  });
  transitions.set(element,animation);
  animation.onfinish=()=>transitions.delete(element);
  return animation;
}
// Match the starting rectangle to the trigger, even for keyboard activation.
function unfold(element,trigger,duration,exit=false) {
  const from=trigger.getBoundingClientRect();
  const to={left:element.offsetLeft,top:element.offsetTop,
    width:element.offsetWidth,height:element.offsetHeight};
  if(!from.width || !to.width || motion.matches)
    return animateUI(element,'none',duration,exit);
  const dx=from.x+from.width/2-to.left-to.width/2;
  const dy=from.y+from.height/2-to.top-to.height/2;
  const sx=Math.min(1,from.width/to.width),sy=Math.min(1,from.height/to.height);
  const collapsed='translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')';
  const previous=transitions.get(element);
  const current=previous?getComputedStyle(element).transform:'none';
  previous?.cancel();
  const frames=exit?[
    {transform:current,opacity:1},
    {transform:collapsed,opacity:0}
  ]:[
    {transform:collapsed,opacity:.16},
    {transform:'translate('+(dx*.12)+'px,'+(dy*.15)+'px) scale(.88,.68)',opacity:.88,offset:.47},
    {transform:'none',opacity:1}
  ];
  const animation=element.animate(frames,{duration,easing:exit?'cubic-bezier(.4,0,.6,1)':'cubic-bezier(.22,.7,.2,1)'});
  transitions.set(element,animation);
  animation.onfinish=()=>transitions.delete(element);
  return animation;
}
function triggerFor(dialog) {return dialog===settings?byId('tune'):byId('sound');}
function dismiss(dialog) {
  if (!dialog.open) return;
  const animation=unfold(dialog,triggerFor(dialog),210,true);
  animation.finished.then(()=>dialog.close(),()=>{});
}
for (const dialog of [panel,settings]) {
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    dismiss(dialog);
  });
  new MutationObserver(()=>{
    if (dialog.open) unfold(dialog,triggerFor(dialog),410);
    else {
      transitions.get(dialog)?.cancel();
      transitions.delete(dialog);
    }
  }).observe(dialog,{attributes:true,attributeFilter:['open']});
}
for(const el of [palette,byId('editor'),byId('confirm-delete'),byId('actions')]) {
  new MutationObserver(()=>{
    if(el.hidden || !el.getClientRects().length) return;
    if(el===palette) unfold(el,byId('colors'),315);
    else animateUI(el,'translateY(8px) scale(.96)',250);
  }).observe(el,{attributes:true,attributeFilter:['hidden']});
}
const tabButtons=[byId('smoke-tab'),byId('eq-tab'),byId('glass-tab')];
function showPage(index) {
  const target=byId(tabButtons[index].getAttribute('aria-controls'));
  if(!target.inert) return;
  const bar=byId('switcher');
  bar.dataset.page=index;
  // Widen the moving lens along its path, then settle at the exact target.
  if (!motion.matches) {
    bar.getAnimations({subtree:true}).filter(a=>a.id==='flow').forEach(a=>a.cancel());
    bar.animate([{'--spread':'1'},{'--spread':'1.14',offset:.38},{'--spread':'1'}],
      {id:'flow',duration:340,easing:'ease-in-out'});
  }
  tabButtons.forEach((button,i)=>{
    button.setAttribute('aria-pressed',i===index);
    byId(button.getAttribute('aria-controls')).inert=i!==index;
  });
  byId('pages').dataset.page=index;
}
tabButtons.forEach((button,i)=>{
  button.onclick=()=>showPage(i);
  button.onkeydown=e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft') {
      e.preventDefault();
      const next=(i+(e.key==='ArrowRight'?1:-1)+tabButtons.length)%tabButtons.length;
      tabButtons[next].focus();
      showPage(next);
    }
  };
});
// A pointer click should not redirect the next Space shortcut to the last
// HUD button. Keep normal Space activation when navigating with Tab.
for (const nav of document.querySelectorAll('nav,#palette')) {
  nav.addEventListener('click',event=>{
    if(event.detail>0) event.target.closest('button')?.blur();
  });
}
