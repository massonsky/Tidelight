// A route adds a fraction of the slider span. The stored scene stays immutable.
const studioTargets={
  speed:[0,300,'Фон · Скорость'],pulse:[0,200,'Фон · Пульсация'],smooth:[0,100,'Фон · Плавность'],hue:[0,1,'Фон · Оттенок'],
  brightness:[10,200,'Форма · Яркость'],opacity:[5,100,'Форма · Непрозрачность'],
  scale:[40,150,'Форма · Масштаб'],rotation:[0,250,'Форма · Вращение'],
  liquid:[0,100,'Эффекты · Liquid'],soften:[0,24,'Эффекты · Размытие'],bloom:[0,100,'Эффекты · Свечение'],
  grain:[0,100,'Эффекты · Зерно'],prism:[0,100,'Эффекты · Сдвиг RGB'],vignette:[0,100,'Эффекты · Виньетка'],
  clarity:[0,100,'Стекло · Прозрачность'],frost:[0,40,'Стекло · Размытие'],
  bend:[0,200,'Стекло · Преломление'],response:[0,200,'Стекло · Курсор']
};
const studioSources={sub:'Саб-бас',bass:'Бас',mid:'Середина',presence:'Присутствие',high:'Верхи',
  energy:'Энергия',beat:'Бит',voice:'Вокальный диапазон',percussion:'Ударные',contrast:'Динамика'};
const studioOwn=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const studioObject=o=>o!==null && typeof o==='object' && !Array.isArray(o);
function validRoutes(routes) {
  return studioObject(routes) && Object.entries(routes).every(([id,r])=>
    studioOwn(studioTargets,id) && studioObject(r) && Object.keys(r).length===2 &&
    typeof r.source==='string' && studioOwn(studioSources,r.source) &&
    Number.isInteger(r.amount) && Math.abs(r.amount)<=100);
}
// Reaction sets contain only audio bindings. Scene, palette and effects stay intact.
const reactionSets=[
  ['Без привязок','Оставляет основную пульсацию и движение сцены.',{}],
  ['Мягкое течение','Спокойные изменения скорости и света без сдвига цвета.',{speed:['energy',9],brightness:['voice',10]}],
  ['Басовый импульс','Саб-бас усиливает пульсацию, бас расширяет форму.',{pulse:['sub',32],scale:['bass',16],brightness:['beat',20]}],
  ['Вокал','Голос меняет оттенок и подсвечивает эквалайзер.',{hue:['voice',9],brightness:['voice',32],smooth:['mid',14]}],
  ['Ударные','Атаки ускоряют фон и выделяют каждый удар.',{speed:['percussion',28],pulse:['beat',21],brightness:['high',24]}],
  ['Цвет в ритме','Верхи ускоряют фон, бит меняет оттенок.',{speed:['high',25],pulse:['sub',25],smooth:['voice',25],hue:['beat',25]}],
  ['Киносвет','Свечение и виньетка следуют за динамикой. Включите эффекты на всё окно.',{bloom:['contrast',26],vignette:['bass',20],soften:['beat',-12]}]
].map(([name,info,bindings])=>({name,info,routes:Object.fromEntries(
  Object.entries(bindings).map(([key,[source,amount]])=>[key,{source,amount}]))}));
function sameRoutes(a,b) {
  return Object.keys(a).length===Object.keys(b).length && Object.entries(a).every(([id,r])=>
    b[id]?.source===r.source && b[id].amount===r.amount);
}
function createModulation(storage) {
  const key='tidelight.routes.v1', signals=Object.keys(studioSources);
  let routes={}, entries=[], offsets={};
  function apply(next,save=true) {
    routes=validRoutes(next)?next:{};
    entries=Object.entries(routes);
    offsets={};
    if(save) storage.setItem(key,JSON.stringify(routes));
  }
  try {apply(JSON.parse(storage.getItem(key)),false);} catch {}
  function advance(dt,bands,features,reduced) {
    for(const [id,r] of entries) {
      const i=signals.indexOf(r.source);
      const raw=i<7?bands[i]:features[r.source];
      const signal=Math.min(1,Math.max(0,raw||0));
      const target=signal*r.amount/100;
      const old=offsets[id]||0;
      const value=old+(target-old)*(1-Math.exp(-dt*(Math.abs(target)>Math.abs(old)?24:6)));
      offsets[id]=reduced || Math.abs(value)<.00001?0:value;
    }
  }
  function value(id,base) {
    if(!offsets[id]) return base;
    const [min,max]=studioTargets[id];
    const v=base+offsets[id]*(max-min);
    return id==='hue'?(v+1)%1:Math.min(max,Math.max(min,v));
  }
  return {apply,advance,value,factor:(id,base)=>value(id,base*100)/100,get routes(){return routes;}};
}
const modulation=createModulation(sceneStorage);

function parseSceneFile(text) {
  const fail=()=>{throw Error('Некорректный пресет Tidelight');};
  if(text.length>65536 || new TextEncoder().encode(text).length>65536) fail();
  let doc;
  try {doc=JSON.parse(text);} catch {fail();}
  function fields(obj,keys) {
    if(!studioObject(obj) || keys.length!==Object.keys(obj).length || !keys.every(k=>studioOwn(obj,k))) fail();
  }
  fields(doc,['format','version','preset']);
  if(doc.format!=='tidelight'||doc.version!==1) fail();
  const p=doc.preset;
  fields(p,['name','scene','mode','overlay','hue','sensitivity','pulse','smooth','speed','appearance','glass','effects','routes']);
  if(typeof p.name!=='string'||!p.name.trim()||p.name.length>40||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(p.name)) fail();
  p.name=p.name.trim().normalize();
  if(p.name.length>40 || !validRoutes(p.routes)) fail();
  for(const [id,max] of Object.entries({scene:11,mode:6,overlay:10,sensitivity:100}))
    if(!Number.isInteger(p[id]) || p[id]<0 || p[id]>max) fail();
  const {appearance:a,glass:g,effects:e}=p;
  fields(a,['ink','colors','brightness','opacity','scale','rotation']);
  fields(g,['mode','clarity','frost','bend','response']);
  fields(e,['enabled','liquid','soften','bloom','grain','prism','vignette']);
  if(typeof e.enabled!=='boolean'||!['clear','regular','tinted','adaptive'].includes(g.mode)||
    !['sync','ice','fire','neon','gold','prism','custom'].includes(a.ink)||
    !Array.isArray(a.colors)||a.colors.length!==3||!a.colors.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c))) fail();
  for(const [id,[min,max]] of Object.entries(studioTargets)) {
    const v=[p,a,g,e].find(obj=>studioOwn(obj,id))[id];
    const step=['speed','pulse','brightness','opacity','scale','rotation','bend','response'].includes(id)?5:1;
    if(!Number.isFinite(v)||v<min||v>max||(id!=='hue'&&v%step!==0)) fail();
  }
  return p;
}
function uniqueSceneName(name,items) {
  const used=new Set(items.map(i=>i.name.toLowerCase()));
  let next=name;
  for(let i=2;used.has(next.toLowerCase());i++) {
    const suffix=' ('+i+')';
    next=name.slice(0,40-suffix.length).replace(/[\ud800-\udbff]$/,'')+suffix;
  }
  return next;
}
function randomScene(base) {
  const pick=n=>Math.floor(Math.random()*n);
  return {...base,mode:pick(7),scene:pick(11),hue:Math.random(),overlay:1+pick(10),
    pulse:45+5*pick(21),speed:40+5*pick(30),smooth:25+pick(66),
    appearance:{...base.appearance,ink:'sync',scale:70+5*pick(12),rotation:5*pick(31)},
    effects:{...base.effects,enabled:true,bloom:15+pick(50),grain:pick(20),liquid:pick(36),prism:pick(20)},
    routes:{bloom:{source:'beat',amount:30},scale:{source:'bass',amount:15}}};
}
const ruleKey=value=>String(value??'').normalize().trim().toLowerCase();
function matchingRule(track,extra,rules) {
  const meta=track.metadata||{};
  const values={album:[track.album,extra?.album],artist:[track.artist,extra?.artist,extra?.artists],
    genre:[meta['xesam:genre'],meta.genre,meta.genres,meta['Жанр'],track.genre,extra?.genre,extra?.genres]};
  for(const [field,raw] of Object.entries(values)) {
    const terms=raw.flat().filter(v=>typeof v==='string').map(ruleKey);
    const match=rules.find(r=>r.field===field && terms.includes(ruleKey(r.value)));
    if(match) return match;
  }
}
