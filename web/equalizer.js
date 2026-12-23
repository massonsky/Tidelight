// A transparent, independent layer for both WebGL and Canvas backgrounds.
const equalizer = (() => {
  const styles = ['Выкл.', 'Столбцы', 'Зеркало', 'Орбита', 'Волна', 'Эхо',
    '3D · Сфера', '3D · Спираль', '3D · Тоннель', '4D · Тессеракт', '4D · Тор Клиффорда'];
  const select = document.getElementById('overlay');
  styles.forEach((name,i)=>select.add(new Option(name,String(i))));
  const canvas = document.createElement('canvas');
  canvas.id = 'equalizer';
  canvas.setAttribute('aria-hidden','true');
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  const bins = new Float32Array(32), values = new Float32Array(32);
  const trails = [];
  let age = 0, style = 0, spin = 0;
  function set(index) {
    if (!style) values.fill(0);
    style = Number.isInteger(index) && styles[index] ? index : 0;
    select.value = String(style);
    canvas.hidden = !style;
    localStorage.setItem('tidelight.overlay',style);
    trails.length = 0;
  }
  set(Number(localStorage.getItem('tidelight.overlay')));
  function change(index) {
    set(index);
    refreshPreset();
    render();
    const hint = style && !selected ? ' · M — подключить звук' : '';
    if (settings.open) saved.textContent = hint ? 'M — подключить звук' : 'Сохранено';
    else announce('Эквалайзер · '+styles[style]+hint);
  }
  select.onchange = ()=>change(Number(select.value));
  function advance(dt) {
    if (!style) return;
    for (let i=0;i<values.length;i++) {
      const tau = motion.matches ? .23 : (bins[i]>values[i] ? .036 : .16);
      values[i] += (bins[i]-values[i])*(1-Math.exp(-dt/tau));
    }
    if (style>=6) {
      spin += dt * appearance.current.rotation/100 * (motion.matches ? .18 : 1) * (.85+.55*values[1]);
    }
    if (style===5) {
      age += dt;
      if (age>=.065) {
        age %= .065;
        trails.unshift(values.slice());
        if (trails.length>12) trails.pop();
      }
    }
  }
  // Interpolate adjacent bands for the denser radial and mirrored layouts.
  function sample(data,t) {
    const x = Math.max(0,Math.min(1,t))*(data.length-1);
    const i = Math.floor(x);
    return data[i]+((data[i+1]??data[i])-data[i])*(x-i);
  }
  function ribbon(data,baseline,height,width,mirror) {
    ctx.beginPath();
    ctx.moveTo(0,baseline);
    let previousY = baseline;
    for (let i=0;i<=96;i++) {
      const u = i/96;
      const t = mirror ? Math.abs(2*u-1) : u;
      const v = sample(data,t)*Math.sin(Math.PI*u)**.5;
      const x = u*width, y = baseline-height*v;
      if (i) ctx.bezierCurveTo(x-width/192,previousY,x-width/192,y,x,y);
      previousY = y;
    }
    ctx.stroke();
  }
  function paint() {
    if (!style) return;
    const w=innerWidth, h=innerHeight, s=Math.min(w,h);
    const ratio = Math.min(devicePixelRatio,2);
    const width=Math.round(w*ratio), height=Math.round(h*ratio);
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width=width;
      canvas.height=height;
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w,h);
    const peak = Math.max(...values,...trails.map(row=>Math.max(...row)));
    if (peak<.002 && style<6) return;
    const look=appearance.current;
    const filter='brightness('+look.brightness+'%) drop-shadow(0 1px 2px #01152080)';
    if (canvas.dataset.brightness!==String(look.brightness)) {
      canvas.style.filter=filter;
      canvas.dataset.brightness=look.brightness;
    }
    ctx.save();
    const tint = 187+360*colorState()[1];
    ctx.strokeStyle=ctx.fillStyle=appearance.gradient(ctx,w,h,style,tint);
    ctx.lineCap=ctx.lineJoin='round';
    const opacity = look.opacity/100 * (style>=6 ? 1 : Math.min(.92,peak*6));
    ctx.globalAlpha=opacity;
    if (style>=6) {
      paintSpatial(ctx,style,w,h,values,spin,opacity,look.scale/100);
    } else if (style===1) {
      const step=w*.84/32;
      ctx.lineWidth=Math.min(13,step*.54);
      for (let i=0;i<32;i++) {
        const x=w*.08+step*(i+.5), y=h*.91;
        ctx.beginPath();
        ctx.moveTo(x,y);
        ctx.lineTo(x,y-1-values[i]*s*.28);
        ctx.stroke();
      }
    } else if (style===2) {
      const step=w*.88/88;
      ctx.lineWidth=Math.max(1,step*.36);
      for (let i=0;i<88;i++) {
        const x=(i-43.5)*step;
        const length=1+sample(values,Math.abs(i-43.5)/44)*s*.17;
        ctx.beginPath();
        ctx.moveTo(w/2+x,h/2-length);
        ctx.lineTo(w/2+x,h/2+length);
        ctx.stroke();
      }
    } else if (style===3) {
      const r=s*(.176+.025*values[1]);
      ctx.lineWidth=Math.max(1,s*.004);
      ctx.beginPath();
      for (let i=0;i<144;i++) {
        const a=i*Math.PI/72;
        const v=sample(values,Math.abs(1-i/72));
        const end=r+s*(.008+.18*v);
        const x=Math.sin(a),y=Math.cos(a);
        ctx.moveTo(w/2+r*x,h/2+r*y);
        ctx.lineTo(w/2+end*x,h/2+end*y);
      }
      ctx.stroke();
    } else if (style===4) {
      for (let i=1;i<=7;i++) {
        ctx.globalAlpha=opacity*(i===7 ? 1 : .22);
        ctx.lineWidth=i===7 ? 2.5 : 1;
        ribbon(values,h*.68,s*.036*i,w,true);
        ribbon(values,h*.68,-s*.019*i,w,true);
      }
    } else {
      [...trails].reverse().concat([values]).forEach((row,i,stack)=>{
        const depth=stack.length-1-i;
        ctx.globalAlpha=opacity*(1-depth/14);
        ctx.lineWidth=depth ? 1.4 : 2.8;
        ctx.save();
        ctx.translate(w*(.06+depth*.014),0);
        ribbon(row,h*.87-s*.026*depth,s*.21,w*(.88-depth*.028),false);
        ctx.restore();
      });
    }
    ctx.restore();
  }
  return {set,advance,paint, bins,get style(){return style;},
    next:()=>change((style+1)%styles.length),
    clear(){bins.fill(0);values.fill(0);trails.length=0;}};
})();
