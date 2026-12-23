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
  const peaks = new Float32Array(32);
  const morph=createSpectrumMorph();
  let age = 0, style = 0, spin = 0;
  function set(index,animate=true) {
    const next=Number.isInteger(index) && styles[index] ? index : 0;
    const previous=style;
    if(!previous && !morph.active) {values.fill(0);peaks.fill(0);}
    if(next!==previous && animate && !paused && !motion.matches) {
      morph.start(previous,geometry(previous),geometry(next));
    } else if(!animate || paused || motion.matches) morph.cancel();
    if(previous!==next && next===5) {
      trails.length=0;
      age=0;
    }
    style=next;
    select.value=String(style);
    canvas.hidden=!style && !morph.active;
    sceneStorage.setItem('tidelight.overlay',style);
  }
  set(Number(sceneStorage.getItem('tidelight.overlay')),false);
  function change(index) {
    set(index);
    refreshPreset();
    render();
    const hint = style && !selected ? (touchApp ? ' · Подключите звук' : ' · M — подключить звук') : '';
    if (settings.open) saved.textContent = hint ? 'M — подключить звук' : 'Сохранено';
    else announce('Эквалайзер · '+styles[style]+hint);
  }
  select.onchange = ()=>change(Number(select.value));
  function advance(dt) {
    if(motion.matches) morph.cancel();
    morph.advance(dt,levels[6]);
    if(!style && !morph.active) {
      if(!canvas.hidden) canvas.hidden=true;
      return;
    }
    for (let i=0;i<values.length;i++) {
      const tau = motion.matches ? .23 : (bins[i]>values[i] ? .036 : .16);
      values[i] += (bins[i]-values[i])*(1-Math.exp(-dt/tau));
      peaks[i]=Math.max(values[i],peaks[i]-dt*.68);
    }
    if (style>=6 || morph.active?.from>=6) {
      spin += dt * appearance.current.rotation/100 * (motion.matches ? .18 : 1) * (.85+.55*values[1]);
    }
    if (style===5 || morph.active?.from===5) {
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
  function ribbon(ctx,data,baseline,height,width,mirror,offset=0) {
    ctx.beginPath();
    ctx.moveTo(offset,baseline);
    // Midpoint splines keep a continuous tangent across FFT bands.
    const count=mirror?62:31;
    const dx=width/count;
    let y=baseline;
    for(let i=1;i<=count;i++) {
      const u=i/count;
      const t=mirror?Math.abs(2*u-1):u;
      const next=baseline-height*sample(data,t)*Math.sqrt(Math.sin(Math.PI*u));
      ctx.quadraticCurveTo(offset+(i-1)*dx,y,offset+(i-.5)*dx,(y+next)/2);
      y=next;
    }
    ctx.lineTo(offset+width,baseline);
    ctx.stroke();
  }
  function intensity(style) {
    if(!style) return 0;
    if(style>=6) return 1;
    let peak=Math.max(...values);
    if(style===5) for(const row of trails) peak=Math.max(peak,...row);
    return Math.min(.92,peak*6);
  }
  function geometry(style) {
    const lines=new SpectrumLines(intensity(style));
    if(style) shape(lines,style,innerWidth,innerHeight,lines.globalAlpha);
    else lines.segment(innerWidth/2,innerHeight/2,innerWidth/2,innerHeight/2,0,0);
    return lines.lines;
  }
  function paint() {
    if (!style && !morph.active) return;
    const w=innerWidth, h=innerHeight;
    const ratio = mobileBudget ? Math.min(devicePixelRatio,1.5,1440/Math.max(w,h))*mobileBudget.scale : Math.min(devicePixelRatio,2);
    const width=Math.round(w*ratio), height=Math.round(h*ratio);
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width=width;
      canvas.height=height;
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w,h);
    const transition=morph.active;
    if (!transition && !intensity(style)) return;
    const look=appearance.current;
    const filter='brightness('+look.brightness+'%) drop-shadow(0 1px 2px #01152080)';
    if (canvas.dataset.brightness!==String(look.brightness)) {
      canvas.style.filter=filter;
      canvas.dataset.brightness=look.brightness;
    }
    ctx.save();
    ctx.lineCap=ctx.lineJoin='round';
    const opacity=look.opacity/100;
    if(transition) {
      const {from,progress,frozen}=transition;
      const t=progress*progress*(3-2*progress);
      shade(from,w,h,intensity(from)*opacity*(1-t));
      shade(style,w,h,intensity(style)*opacity*t);
      ctx.strokeStyle=appearance.gradient(ctx,w,h,style,from,t);
      morph.draw(ctx,frozen || geometry(from),geometry(style),flow[6]*tuning.pulse,opacity);
    } else {
      const alpha=intensity(style)*opacity;
      shade(style,w,h,alpha);
      ctx.strokeStyle=ctx.fillStyle=appearance.gradient(ctx,w,h,style);
      ctx.globalAlpha=alpha;
      shape(ctx,style,w,h,alpha);
    }
    ctx.restore();
  }
  function shade(style,w,h,opacity) {
    if(!opacity) return;
    const s=Math.min(w,h),look=appearance.current;
    // Local contrast keeps fine lines legible over the luminous smoke.
    ctx.save();
    const spatial=style>=6;
    const centerY=h*([0,.86,.5,.5,.65,.7][style]??.5);
    const spread=spatial?s*.48*look.scale/100:s*(style===3 ? .43:.32);
    ctx.translate(w/2,centerY);
    if(!spatial && style!==3) ctx.scale(w*.7/spread,1);
    const shade=ctx.createRadialGradient(0,0,0,0,0,spread);
    shade.addColorStop(0,'#02112180');
    shade.addColorStop(.53,'#02112162');
    shade.addColorStop(1,'#02112100');
    ctx.globalAlpha=opacity;
    ctx.fillStyle=shade;
    ctx.fillRect(-spread,-spread,spread*2,spread*2);
    ctx.restore();
  }
  function shape(ctx,style,w,h,opacity) {
    const s=Math.min(w,h),look=appearance.current;
    if (style>=6) {
      paintSpatial(ctx,style,w,h,values,spin,opacity,look.scale/100);
    } else if (style===1) {
      const step=w*.84/32, y=h*.88;
      const thickness=Math.min(s*.019,step*.56);
      ctx.lineWidth=thickness;
      ctx.beginPath();
      for(let i=0;i<32;i++) {
        const x=w*.08+step*(i+.5);
        ctx.moveTo(x,y);
        ctx.lineTo(x,y-1-values[i]*s*.31);
      }
      ctx.stroke();
      // Detached caps linger at recent maxima. A quieter reflection sits below.
      ctx.lineWidth=Math.max(1,thickness*.22);
      ctx.beginPath();
      for(let i=0;i<32;i++) {
        const x=w*.08+step*(i+.5), top=y-thickness-peaks[i]*s*.31;
        ctx.moveTo(x-thickness*.36,top);
        ctx.lineTo(x+thickness*.36,top);
      }
      ctx.stroke();
      ctx.globalAlpha=opacity*.24;
      ctx.lineWidth=thickness*.78;
      ctx.beginPath();
      for(let i=0;i<32;i++) {
        const x=w*.08+step*(i+.5);
        ctx.moveTo(x,y+thickness*1.3);
        ctx.lineTo(x,y+thickness*1.3+values[i]*s*.065);
      }
      ctx.stroke();
    } else if (style===2) {
      const step=w*.88/88;
      for(const side of [-1,1]) {
        ctx.globalAlpha=opacity*(side<0?1:.52);
        ctx.lineWidth=Math.max(1,step*.46);
        ctx.beginPath();
        for(let i=0;i<88;i++) {
          const u=Math.abs(i-43.5)/44, x=w/2+(i-43.5)*step;
          const length=1+sample(values,u)*s*.23;
          ctx.moveTo(x,h/2+side*step*.46);
          ctx.lineTo(x,h/2+side*(step*.46+length));
        }
        ctx.stroke();
      }
    } else if (style===3) {
      const r=s*(.168+.025*values[1]);
      ctx.lineWidth=Math.max(1,s*.0016);
      ctx.globalAlpha=opacity*.65;
      ctx.beginPath();
      ctx.arc(w/2,h/2,r-s*.011,0,Math.PI*2);
      ctx.stroke();
      for(const markers of [false,true]) {
        ctx.lineWidth=Math.max(1,s*(markers ? .0036:.0048));
        ctx.globalAlpha=opacity*(markers ? .76:1);
        ctx.beginPath();
        for(let i=0;i<144;i+=markers?2:1) {
          const a=i*Math.PI/72, t=Math.abs(1-i/72);
          const end=r+s*((markers ? .02:.008)+.19*sample(markers?peaks:values,t));
          const x=Math.sin(a),y=Math.cos(a);
          const start=markers?end-.1:r;
          ctx.moveTo(w/2+start*x,h/2+start*y);
          ctx.lineTo(w/2+end*x,h/2+end*y);
        }
        ctx.stroke();
      }
    } else if (style===4) {
      for (let i=1;i<=7;i++) {
        ctx.globalAlpha=opacity*(i===7 ? 1 : .08+i*.042);
        ctx.lineWidth=i===7 ? 3 : 1.35;
        ribbon(ctx,values,h*.68,s*.036*i,w,true);
        ribbon(ctx,values,h*.68,-s*.019*i,w,true);
      }
    } else {
      for(let depth=12;depth>=0;depth--) {
        const row=depth ? trails[depth-1] : values;
        // Empty rows still occupy slots while the echo history fills in.
        ctx.globalAlpha=row ? opacity*(1-depth/14)**1.45 : 0;
        ctx.lineWidth=depth ? 1.1+(12-depth)*.095 : 3.2;
        ribbon(ctx,row || values,h*.87-s*.026*depth,s*.21,w*(.88-depth*.028),false,w*(.06+depth*.014));
      }
    }
  }
  return {set,advance,paint, bins,get style(){return style;},
    next:()=>change((style+1)%styles.length),
    clear(){morph.resetClock();bins.fill(0);values.fill(0);peaks.fill(0);trails.length=0;}};
})();
