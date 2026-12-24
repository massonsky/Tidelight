// RGB triples in [0,1], ordered from the ambient wash to the brightest folds.
const COVER_MODE = 6;
const oceanStops = [0,.52,.66, 0,.82,.88, .48,1,.94];

function hueOf([r,g,b]) {
  const peak=Math.max(r,g,b), span=peak-Math.min(r,g,b);
  return !span ? 0 : (peak===r ? (g-b)/span : peak===g ? 2+(b-r)/span : 4+(r-g)/span)/6;
}

function coverStops(pixels) {
  // Group shades of one hue together so shadows don't outvote the artwork.
  const bins=new Map();
  let visible=0;
  for(let i=0;i<pixels.length;i+=4) {
    if(pixels[i+3]<128) continue;
    visible++;
    const rgb=[pixels[i],pixels[i+1],pixels[i+2]];
    const peak=Math.max(...rgb), span=peak-Math.min(...rgb);
    if(peak<30 || span<15) continue;
    const key=Math.round(18*(1+hueOf(rgb)))%18;
    const bin=bins.get(key) || {weight:0,sum:[0,0,0]};
    const weight=span/255;
    bin.weight+=weight;
    rgb.forEach((v,j)=>bin.sum[j]+=weight*v/peak);
    bins.set(key,bin);
  }
  if(!visible) return oceanStops;
  const ranked=[...bins.values()].sort((a,b)=>b.weight-a.weight);
  if(!ranked.length || ranked[0].weight<visible*.003)
    return [.38,.4,.42, .76,.77,.78, 1,1,1];
  const tones=ranked.map(bin=>bin.sum.map(v=>v/bin.weight));
  const main=tones[0];
  const accent=tones.find((tone,i)=>ranked[i].weight>=ranked[0].weight*.08 &&
    tone.some((v,j)=>Math.abs(v-main[j])>.42)) || main;
  return [...accent.map(v=>v*.68), ...main.map(v=>v*.9), ...accent.map(v=>.42+.58*v)];
}

async function artworkPixels(src,size) {
  async function sample(url) {
    const img=new Image();
    img.referrerPolicy='no-referrer';
    if(url.startsWith('https:')) img.crossOrigin='anonymous';
    img.src=url;
    const timeout=setTimeout(()=>img.removeAttribute('src'),6000);
    try { await img.decode(); }
    finally { clearTimeout(timeout); }
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0,size,size);
    return ctx.getImageData(0,0,size,size).data;
  }
  try { return await sample(src); }
  catch(error) {
    // Some artwork CDNs allow display but deny canvas readback.
    if(!invoke || !src.startsWith('https:')) throw error;
    const data=await invoke('cover_data',{src});
    if(!data) throw error;
    return sample(data);
  }
}

async function readCover(src) {
  return coverStops(await artworkPixels(src,48));
}

function createCoverPalette(read) {
  let source='', revision=0, progress=1, turn=0;
  let current=oceanStops, start=current, target=current;
  const rgb=new Float32Array(current);
  const hex=()=>Array.from(rgb,v=>Math.round(255*v).toString(16).padStart(2,'0')).join('');
  function paint(offset) {
    turn=offset;
    rgb.set(current);
    if(!offset) return;
    for(let i=0;i<9;i+=3) {
      const tone=current.slice(i,i+3);
      const low=Math.min(...tone), range=Math.max(...tone)-low;
      const angle=hueOf(tone)+offset;
      [0,4,2].forEach((shift,j)=>{
        const k=(angle*6+shift+12)%6;
        rgb[i+j]=low+range*Math.min(1,Math.max(0,Math.abs(k-3)-1));
      });
    }
  }
  return {
    rgb,
    get target(){return target;},
    transitionTo(next) {
      if(next.every((v,i)=>v===target[i])) return;
      start=current;
      target=next;
      progress=0;
    },
    get colors() {
      const value=hex();
      return [0,6,12].map(i=>'#'+value.slice(i,i+6));
    },
    async load(src) {
      if(source===src) return;
      source=src;
      const token=++revision;
      let next=oceanStops;
      if(src) {
        try { next=await read(src); } catch { /* unavailable artwork */ }
      }
      if(token===revision) {
        this.transitionTo(next);
        globalThis.uiTheme?.cover(next);
      }
    },
    advance(dt,smooth,offset) {
      if(progress===1 && turn===offset) return false;
      progress=Math.min(1,progress+dt/(.45+3.6*smooth*smooth));
      const t=progress*progress*(3-2*progress);
      current=start.map((v,i)=>v+(target[i]-v)*t);
      paint(offset);
      return true;
    }
  };
}
const coverPalette=createCoverPalette(readCover);
