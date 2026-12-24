// One reference is a sequence of quantized 16-band envelopes at 5 Hz.
// Legacy 12 s entries remain readable. Longer tracks use one byte per band.
function createRecognition(storage,report) {
  const key='tidelight.references.v1', width=16, length=60, query=30, max=3000;
  const sum=new Float64Array(width), previous=new Float64Array(width);
  let refs=[], index=[], frames=[], last=-1, boundary=0;
  let listening=false, learning=null, long=false, found='', epoch, misses=0;
  // Keep the previous 100 ms of live readings to check both grid phases.
  let half=null, stale=false;
  function unpack(ref) {
    if(typeof ref?.name!=='string'||!ref.name.trim()||ref.name.length>120) return;
    if(Array.isArray(ref.data)&&ref.data.length===width*length&&
        ref.data.every(v=>Number.isInteger(v)&&v>=0&&v<=255)) return ref.data;
    if(typeof ref.packed!=='string'||ref.packed.length>max*width*4/3) return;
    try {
      const raw=atob(ref.packed);
      if(raw.length<length*width||raw.length>max*width||raw.length%width!==0) return;
      const bytes=new Uint8Array(raw.length);
      for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
      return bytes;
    } catch {} // One broken reference must not hide the rest.
  }
  function pack(name,data) {
    if(data.length===length*width) return {name,data:Array.from(data)};
    let raw='';
    for(let i=0;i<data.length;i+=4096) raw+=String.fromCharCode(...data.slice(i,i+4096));
    return {name,packed:btoa(raw)};
  }
  function signs(delta) {
    const words=new Uint16Array(delta.length/width);
    for(let i=0;i<delta.length;i++) if(delta[i]>0) words[i>>4]|=1<<(i&15);
    return words;
  }
  // Two adjacent time slices per word, allowing matches on odd starts.
  function pairs(words) {
    const out=new Uint32Array(words.length-1);
    for(let i=0;i<out.length;i++) out[i]=words[i]|(words[i+1]<<16);
    return out;
  }
  function bits(x) {
    x-=(x>>>1)&0x55555555;
    x=(x&0x33333333)+((x>>>2)&0x33333333);
    return (((x+(x>>>4))&0x0f0f0f0f)*0x01010101)>>>24;
  }
  function buildIndex(data) {
    const delta=changes(data);
    const energy=new Float64Array(delta.length/width+1);
    for(let i=1;i<energy.length;i++) {
      let total=energy[i-1];
      for(let k=(i-1)*width;k<i*width;k++) total+=delta[k]*delta[k];
      energy[i]=total;
    }
    return {delta,energy,sign:pairs(signs(delta))};
  }
  try {
    const data=JSON.parse(storage.getItem(key));
    if(Array.isArray(data)) for(const ref of data.slice(-32)) {
      const bytes=unpack(ref);
      if(bytes) {
        refs.push(ref.packed&&!ref.data?{name:ref.name,packed:ref.packed}:pack(ref.name,bytes));
        index.push(buildIndex(bytes));
      }
    }
  } catch {}
  function status(message='') {
    report({found,count:refs.length,learning:!!learning,long,seconds:Math.floor(frames.length/5),message});
  }
  function reset(message='') {
    sum.fill(0);
    frames=[]; half=null; stale=false; misses=0; last=-1; learning=null; long=false; found='';
    status(message);
  }
  function commit(next,nextIndex,message) {
    try {storage.setItem(key,JSON.stringify(next));}
    catch {reset('Не удалось сохранить библиотеку');return false;}
    refs=next;
    index=nextIndex;
    reset(message);
    return true;
  }
  function changes(data) {
    const out=new Int16Array(data.length-width*2);
    // Attenuate broadband changes (volume, gaps between words) while
    // preserving the relative motion of the individual frequency bands.
    for(let i=0;i<out.length;i+=width) {
      let total=0;
      for(let j=i;j<i+width;j++) {
        out[j]=data[j+width*2]-data[j];
        total+=out[j];
      }
      const common=Math.round(.75*total/width);
      for(let j=i;j<i+width;j++) out[j]-=common;
    }
    return out;
  }
  function power(a) {
    let total=0;
    for(const x of a) total+=x*x;
    return total;
  }
  function informative(delta) {
    // One click surrounded by silence would otherwise correlate perfectly.
    let active=0;
    for(let i=0;i<delta.length;i+=width)
      if(power(delta.subarray(i,i+width))>=width*36) active++;
    return active>=delta.length/width*.45;
  }
  function store(name,data) {
    if(!listening || !name?.trim() || data.length<length*width || data.length>max*width)
      return reset('Нужно от 12 секунд до 10 минут звука');
    const entry=buildIndex(data);
    if(!informative(entry.delta)) return reset('Слишком мало изменений звука');
    const ref=pack(name.trim().slice(0,120),data);
    return commit([...refs,ref].slice(-32),[...index,entry].slice(-32),
      'Сохранено · '+ref.name+' · '+Math.floor(data.length/width/5)+' с');
  }
  // Compare signs of large changes in parallel. Only promising offsets
  // need the full 448-component normalized comparison. Small changes and
  // quantization noise are excluded from the sign mask.
  function match() {
    const slices=frames.filter((_,i)=>!(i%2));
    const x=changes(slices.flat()), omitted=[];
    // A gap affects both differences that touch the missing observation.
    // Exclude them symmetrically from query and reference correlation.
    const skip=new Uint8Array(query-2);
    for(let i=0;i<query-2;i++) if(slices[i].stale||slices[i+2].stale) {
      skip[i]=1;
      omitted.push(i);
      x.fill(0,i*width,(i+1)*width);
    }
    if(omitted.length>(query-2)/4) return '';
    const norm=power(x);
    if(!informative(x)) return '';
    const sign=pairs(signs(x)), selected=new Uint16Array(x.length/width);
    const threshold=Math.sqrt(norm/(x.length-omitted.length*width))*.8;
    let active=0;
    for(let i=0;i<x.length;i++) if(Math.abs(x[i])>=threshold) {
      selected[i>>4]|=1<<(i&15);
      active++;
    }
    const mask=pairs(selected),limit=active*.30;
    const scores=new Map();
    for(let n=0;n<index.length;n++) {
      const {delta:y,energy,sign:target}=index[n];
      let best=0;
      search:for(let start=0;start<=target.length-sign.length;start++) {
        let errors=0;
        for(let i=0;i<sign.length;i+=2) {
          errors+=bits((sign[i]^target[start+i])&mask[i]);
          if(errors>limit) continue search;
        }
        const offset=start*width;
        let yy=energy[start+query-2]-energy[start];
        for(const i of omitted) yy-=energy[start+i+1]-energy[start+i];
        let dot=0;
        for(let i=0;i<x.length;i++) dot+=x[i]*y[offset+i];
        if(!yy) continue;
        const direct=dot/Math.sqrt(norm*yy);
        best=Math.max(best,direct);
        if(direct<.70||best>.98) continue;
        // Refine promising candidates by a quarter bin in either direction.
        for(const step of [-width,width]) {
          if(offset+step<0||offset+step+x.length>y.length) continue;
          let cross=0,power=0;
          for(let j=0;j<x.length;j++) {
            if(skip[j>>4]) continue;
            const v=3*y[offset+j]+y[offset+j+step];
            cross+=x[j]*v;
            power+=v*v;
          }
          if(power) best=Math.max(best,cross/Math.sqrt(norm*power));
        }
      }
      const name=refs[n].name;
      scores.set(name,Math.max(best,scores.get(name)||0));
    }
    const [a,b]=[...scores].sort((a,b)=>b[1]-a[1]);
    return a&&a[1]>.89&&a[1]-(b?.[1]||0)>.1?a[0]:'';
  }
  function finish() {
    if(learning) return store(learning,frames.flat());
  }
  function feed(bins,now,source) {
    if(!listening||(!learning&&!refs.length)) return;
    if(!Number.isFinite(now)||now<0||now>Number.MAX_SAFE_INTEGER||
        (last>=0&&(epoch!==source||now-last>350||now<last))) {
      reset('Захват прерван');
      return;
    }
    const interval=learning?200:100;
    // A delayed WebView poll can span several boundaries within the 350 ms
    // capture limit. Charge each window only its share of the last reading.
    if(last<0) {last=now;boundary=now+interval;}
    epoch=source;
    const validUntil=last+100;
    while(now>=boundary) {
      for(let i=0;i<width;i++) sum[i]+=previous[i]*(boundary-last);
      last=boundary;
      boundary+=interval;
      if(learning) {
        frames.push(Array.from(sum,v=>Math.round(v/interval)));
        if(frames.length===(long?max:length)) return finish();
        if(frames.length%5===0) status();
      } else {
        const missing=stale||last>validUntil;
        if(half) {
          const pair=Array.from(sum,(v,i)=>Math.round((v+half[i])/(2*interval)));
          pair.stale=half.stale||missing;
          frames.push(pair);
          if(frames.length===2*query-1) {
            const name=match();
            frames.shift();
            if(name) misses=0;
            if(name!==found&&(name||++misses>=8)) {found=name;status();}
          }
        }
        half=sum.slice();
        half.stale=missing;
        stale=false;
      }
      sum.fill(0);
    }
    if(!learning&&now>validUntil&&now>last) stale=true;
    for(let i=0;i<width;i++) sum[i]+=previous[i]*(now-last);
    last=now;
    for(let i=0;i<width;i++) previous[i]=127.5*(bins[2*i]+bins[2*i+1]);
  }
  return {
    feed,reset,finish,get found(){return found;},get learning(){return !!learning;},get long(){return long;},
    enable(value){listening=value;reset();},
    learn(name,whole=false){reset();if(listening&&name.trim()){long=whole;learning=name.trim().slice(0,120);status();}},
    importTrack(ref){
      const data=unpack(ref);
      if(!data) return reset('Не удалось прочитать отпечаток');
      return store(ref.name,data);
    },
    entries(){return refs.map((ref,i)=>({name:ref.name,seconds:(index[i].energy.length+1)/5}));},
    remove(i){
      if(!Number.isInteger(i)||i<0||i>=refs.length||learning) return false;
      return commit(refs.filter((_,j)=>j!==i),index.filter((_,j)=>j!==i),'Запись удалена');
    },
    clear(){commit([],[],'Библиотека очищена');}
  };
}

if(!wallpaperView) {
  const enable=byId('recognize'),name=byId('reference-name'),save=byId('reference-save');
  const whole=byId('reference-long'),file=byId('reference-import');
  const note=byId('reference-state'),clear=byId('reference-clear'),key='tidelight.recognize.v1';
  const list=byId('reference-list'),remove=byId('reference-remove');
  let previous='',timer,busy=false,current,confirmation,items='';
  file.hidden=touchApp||!invoke;
  function show(state) {
    current=state;
    save.textContent=state.learning?'Отменить':'Запомнить 12 с';
    whole.hidden=state.learning&&!state.long;
    whole.textContent=state.long?'Сохранить трек':'Запомнить трек';
    whole.disabled=!enable.checked||busy||(state.long&&state.seconds<12);
    name.disabled=file.disabled=!enable.checked||state.learning||busy;
    save.disabled=!enable.checked||busy;
    enable.disabled=busy;
    clear.hidden=byId('reference-library').hidden=!state.count||state.learning||busy;
    if(!clear.hidden) {
      const entries=engine.entries(),signature=JSON.stringify(entries);
      if(items!==signature) {
        items=signature;
        list.replaceChildren(...entries.map(({name,seconds},i)=>
          new Option(name+' · '+Math.floor(seconds)+' с',String(i))).reverse());
        list.dispatchEvent(new Event('sync'));
      }
    }
    clearTimeout(confirmation);
    delete clear.dataset.confirm;
    clear.textContent='Очистить · '+state.count;
    note.textContent=busy?'Чтение аудиофайла…':state.message||(state.learning?
      'Анализ · '+state.seconds+' с / '+(state.long?'10 мин':'12 с'):
      state.found?'Совпадение · '+state.found:'Сохранено '+state.count+' из 32');
    if(previous!==state.found) {
      previous=state.found;
      document.dispatchEvent(new Event('recognized'));
    }
  }
  const engine=createRecognition(sceneStorage,show);
  try {enable.checked=sceneStorage.getItem(key)==='1';} catch {}
  enable.onchange=()=>{
    engine.enable(enable.checked);
    try {sceneStorage.setItem(key,enable.checked?'1':'0');} catch {}
  };
  engine.enable(enable.checked);
  function monitor() {
    clearTimeout(timer);
    timer=setTimeout(()=>{if(engine.learning) engine.reset('Нет данных от источника');},2500);
  }
  function start(long) {
    if(!selected||captureError) {note.textContent='Сначала выберите источник звука';return;}
    const label=name.value.trim()||name.dataset.track;
    if(!label) {name.focus();note.textContent='Введите название трека';return;}
    engine.learn(label,long);
    monitor();
  }
  save.onclick=()=>engine.learning?engine.reset():start(false);
  whole.onclick=()=>engine.long?engine.finish():start(true);
  file.onclick=async()=>{
    if(busy||!enable.checked||engine.learning) return;
    busy=true;
    show(current);
    try {
      const ref=await invoke('reference_import');
      if(ref) engine.importTrack({name:name.value.trim()||ref.name.slice(0,120),packed:ref.packed});
    } catch(error) {engine.reset(String(error));}
    finally {busy=false;show(current);}
  };
  remove.onclick=()=>{
    if(list.value!==''&&!busy) engine.remove(Number(list.value));
  };
  clear.onclick=()=>{
    if(clear.dataset.confirm) {engine.clear();return;}
    clear.dataset.confirm='yes';clear.textContent='Удалить все?';
    confirmation=setTimeout(()=>show(current),3500);
  };
  globalThis.recognition={
    get found(){return engine.found;},
    feed(bins,now,epoch){
      if(!enable.checked||busy) return;
      engine.feed(bins,now,epoch);
      if(engine.learning) monitor();
    },
    reset(){if(enable.checked&&!busy) engine.reset();},
    session(track){
      const title=track?.title?[track.artist,track.title].filter(Boolean).join(' — ').slice(0,120):'';
      if(title!==name.dataset.track&&engine.learning) {
        if(engine.long&&current.seconds>=12) engine.finish();
        else engine.reset('Трек сменился');
      }
      name.dataset.track=title;
      name.placeholder=title||'Исполнитель — название';
    }
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden) globalThis.recognition.reset();});
}
