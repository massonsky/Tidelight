function createFallback() {
  function layer(blur) {
    const canvas = document.createElement('canvas');
    canvas.width = 912;
    canvas.height = 744;
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(.5, 0, 0, .5, 76, 62);
    ctx.lineJoin = ctx.lineCap = 'round';
    window.addEventListener('resize', resize);
    function resize() {
      canvas.style.filter = 'blur(' + blur * Math.min(innerWidth/1520, innerHeight/1240) + 'px) hue-rotate(var(--turn,0deg))';
    }
    resize();
    return ctx;
  }

  const haze = layer(62), silk = layer(17), glints = layer(7);
  function wash(ctx, x, y, w, h, color, angle = 0) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(angle);
    ctx.scale(w,h);
    const gradient = ctx.createRadialGradient(0,0,0,0,0,1);
    gradient.addColorStop(0,color);
    gradient.addColorStop(1,color.slice(0,7)+'00');
    ctx.fillStyle = gradient;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }

  function draw(time, audio) {
    const [sub,bass,mid,high,air,volume,kick] = audio;
    const [mode, base] = colorState();
    const art=coverActive() ? coverPalette.colors : null;
    if(art) document.body.style.setProperty('--cover-wash','linear-gradient(96deg,#080a10,'+art[0]+')');
    else document.body.style.removeProperty('--cover-wash');
    for (const [i,ctx] of [haze,silk,glints].entries()) {
      const angle = art ? 0 : base + (mode>=2 ? .13*Math.sin(colorTime+i+mid*2) : 0);
      ctx.canvas.style.setProperty('--turn',angle*360+'deg');
      ctx.canvas.style.transform = 'scale('+(globalThis.cinema?.camera && !motion.matches?1+.1*sub+.08*bass+.08*kick:1)*(globalThis.cinema?.zoom??1)+')';
      ctx.canvas.style.opacity = (1 - .08*volume + .08*air)*(1-.32*Math.max(wallLayout?.idle||0,rhythm.quiet||0))*(globalThis.cinema?.light??1);
    }
    const t = time + .55*mid + .19*high;
    const a = 68*Math.sin(t), b = 65*Math.sin(1.37*t), c = 48*Math.sin(.83*t);
    for (const ctx of [haze,silk,glints]) ctx.clearRect(-152,-124,1824,1488);

    const veil = new Path2D(`
      M ${730+a} -220 Q 735 145 ${526+b} 233
      Q 516 336 ${390+a} 455 L 493 ${639+c}
      L ${310+b} 848 L 541 708 L ${525+a} 895
      Q 763 704 ${585+b} 1097 L 843 ${932+c} L ${929+a} 1100
      Q 867 864 ${1104+c} 750 L 1084 ${615+b}
      Q 1439 510 ${1207+a} 268 Q 903 204 ${1192+b} -185 Z`);
    haze.fillStyle = '#00cede';
    haze.fill(veil);
    wash(haze,790+a,510,470,590,'#00daec');
    wash(haze,555+b,678,478,86,'#16d1de',-.55);
    wash(haze,1470,0,350,290,'#00bbd2');
    silk.fillStyle = '#19d4dc73';
    silk.fill(veil);
    glints.fillStyle = '#2ddcde35';
    glints.fill(veil);
    wash(silk,795+b,755,370,181,'#1ce0da');
    wash(silk,825,637+c,215,122,'#00aecaac');
    wash(silk,1280+a,351,96,311,'#65847c94',-.32);
    wash(silk,940,25,330,192,'#829983a1',-.57);
    wash(silk,685,207+b,297,74,'#7fe0ce9a',-.95);
    wash(silk,515+a,615,208,82,'#59d8d8ad',.85);

    // Wide diffuse light and a narrow highlight share each curved fold.
    function fold(path, strength) {
      const curve = new Path2D(path);
      for (const ctx of [silk,glints]) {
        ctx.globalAlpha = Math.min(1,strength + air*.4 + volume*.2) * (ctx === silk ? 1 : .58);
        ctx.lineWidth = ctx === silk ? 76 : 10;
        ctx.strokeStyle = ctx === silk ? '#72fff983' : '#adfff96b';
        ctx.stroke(curve);
        ctx.globalAlpha = 1;
        ctx.globalAlpha = 1;
      }
    }
    fold(`M ${1195+a} -155 C 1065 55 ${835+b} 221 971 ${439+c}
          S 1063 684 ${1095+a} 768`,.85);
    fold(`M 1060 ${470+c} C 842 538 648 ${410+a} 614 653
          C 600 ${752+b} 982 664 ${813+b} 843`,.48);
    fold(`M 1080 ${580+c} Q ${1310+a} 551 1305 ${426+b}`,.68);
    fold(`M ${729+c} -135 Q 703 93 ${769+b} 209`,.52);
    fold(`M ${612+b} 1057 L 690 ${859+c} Q 839 775 ${896+a} 1008`,.31);
    wash(silk,964+a,484,232,166,'#48efef');
    wash(silk,1232,745,173,245,'#006f85');
    if(art) [haze,silk,glints].forEach((ctx,i)=>{
      ctx.save();
      ctx.globalCompositeOperation='source-in';
      ctx.fillStyle=art[i];
      ctx.fillRect(-152,-124,1824,1488);
      ctx.restore();
    });
  }

  return draw;
}
