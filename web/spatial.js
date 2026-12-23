// Camera looks down the Z axis. Four-dimensional models first pass through
// a second perspective camera on W, after independent XW and YW rotations.
function paintSpatial(ctx,style,w,h,bands,time,opacity,scale) {
  const {cos,sin,PI} = Math;
  const tau = 2*PI;
  const radius = Math.min(w,h)*.26*scale;
  const bass = (bands[0]+bands[1]+bands[2])/3;
  const primitives=[];
  function rotate(point,i,j,angle) {
    const a=point[i], b=point[j], c=cos(angle), s=sin(angle);
    point[i]=a*c-b*s;
    point[j]=a*s+b*c;
  }
  function project(p) {
    if (p.length===4) {
      rotate(p,0,3,time*.73+.45);
      rotate(p,1,3,time*.39+.22);
      rotate(p,1,2,time*.49);
      const zoom=3/(3-p[3]);
      for(let i=0;i<3;i++) p[i]*=zoom;
    }
    rotate(p,0,2,time*.56+.4);
    rotate(p,1,2,.38+.25*sin(time*.4));
    const k=radius*4/(4-p[2]);
    return [w/2+k*p[0],h/2+k*p[1],p[2]];
  }
  function line(a,b,size,alpha=1) {
    primitives.push({a,b,size,alpha,z:(a[2]+b[2])/2});
  }
  function dot(p,r,alpha=1) {line(p,p,r*2,alpha);}
  if(style===6) {
    // Latitude rings with a frequency-dependent radius.
    for(let j=0;j<32;j++) {
      const lat=PI*((j+.5)/32-.5);
      const amp=bands[j], r=.81+.33*amp;
      let prev;
      for(let i=0;i<=64;i++) {
        const t=tau*i/64;
        const p=project([r*cos(lat)*cos(t),r*sin(lat),r*cos(lat)*sin(t)]);
        if(prev) line(prev,p,1.5+amp*2.1,.96);
        if(i<64 && (i+j*2)%16===0) dot(p,1.55+amp*2.2);
        prev=p;
      }
    }
  } else if(style===7) {
    // Two antipodal strands, connected by one rung per FFT band.
    let left,right;
    for(let i=0;i<=124;i++) {
      const u=i/124, n=Math.floor(i/4);
      const amp=bands[n]+(bands[Math.min(n+1,31)]-bands[n])*(i%4)/4;
      const theta=u*tau*2.6+time*1.7;
      const r=.28+.28*amp, y=(u-.5)*2.64;
      const points=[-1,1].map(sign=>{
        const p=[sign*r*cos(theta),y,sign*r*sin(theta)];
        rotate(p,0,1,-1.04);
        return project(p);
      });
      if(i) {line(left,points[0],3);line(right,points[1],3);}
      [left,right]=points;
      if(i%4===0) {
        line(left,right,1+amp*3,.68);
        dot(left,2.6+amp*4);dot(right,2.6+amp*4);
      }
    }
  } else if(style===8) {
    // A receding stack of spectrum rings, interpolated through the camera.
    for(let j=0;j<16;j++) {
      const u=((j+time*1.6)%16)/16;
      const r=.09+1.55*u*u;
      let prev;
      for(let i=0;i<=64;i++) {
        const angle=i*tau/64+.25*sin(time+u*5);
        const amp=bands[Math.min(31,Math.abs(32-i))];
        const d=r*(1+.16*amp)*radius;
        const p=[w/2+d*cos(angle)+radius*.18*sin(u*6+time),
          h/2+d*sin(angle)+radius*.12*cos(u*7+time),u*2-1];
        if(prev) line(prev,p,1.55+3.2*amp,Math.min(1,(1-u)*9,u*12));
        if(i<64 && i%8===0) dot(p,1.6+amp*2.8,Math.min(1,(1-u)*9,u*12));
        prev=p;
      }
    }
  } else if(style===9) {
    // A tesseract has exactly 32 edges. Each carries its own frequency.
    const vertices=Array.from({length:16},(_,i)=>
      project([1,2,4,8].map(bit=>(i&bit?1:-1)*(.53+.085*bass))));
    let band=0;
    vertices.forEach((p,i)=>{
      dot(p,4.4);
      for(const bit of [1,2,4,8]) {
        if(i&bit) continue;
        const end=vertices[i|bit], level=bands[band++];
        line(p,end,2,.8);
        const tip=p.map((v,k)=>v+(end[k]-v)*level);
        line(p,tip,2.5+3*level);
        dot(tip,2.6+level*2);
      }
    });
  } else {
    // Clifford torus in S³. Audio shifts the angle between its two circles.
    for(let j=0;j<32;j++) {
      const v=tau*j/32;
      const angle=PI/4+.34*(bands[j]-.32);
      const a=1.21*cos(angle), b=1.21*sin(angle);
      let prev;
      for(let i=0;i<=72;i++) {
        const u=tau*i/72;
        const p=project([a*cos(u),a*sin(u),b*cos(v),b*sin(v)]);
        if(prev) line(prev,p,1.9+bands[j]*2,.94);
        if(i<72 && (i+2*j)%24===0) dot(p,1.6+bands[j]*2.1);
        prev=p;
      }
    }
  }
  if(!ctx.segment) primitives.sort((a,b)=>a.z-b.z);
  const unit=Math.max(.55,radius/210);
  // Only accent the foreground nodes, leaving the back of the mesh translucent.
  const ink=ctx.fillStyle;
  for(const {a,b,z,size,alpha} of primitives) {
    const near=Math.max(0,Math.min(1,.5+z*.43));
    ctx.globalAlpha=opacity*alpha*(.17+.83*near);
    if(ctx.segment) {
      const width=unit*size*(a===b ? .64+.64*near : .54+1.2*near);
      ctx.segment(a[0],a[1],b[0],b[1],width,ctx.globalAlpha);
      continue;
    }
    ctx.beginPath();
    if(a===b) {
      const radius=unit*size*(.32+.32*near);
      if(near>.45) {
        const intensity=ctx.globalAlpha;
        ctx.globalAlpha=intensity*.19;
        ctx.arc(a[0],a[1],radius*2.3,0,tau);
        ctx.fill();
        ctx.globalAlpha=intensity;
        ctx.beginPath();
      }
      ctx.arc(a[0],a[1],radius,0,tau);
      ctx.fill();
      if(near>.45) {
        ctx.fillStyle='#ffffffce';
        ctx.beginPath();
        ctx.arc(a[0],a[1],radius*.52,0,tau);
        ctx.fill();
        ctx.fillStyle=ink;
      }
    } else {
      ctx.lineWidth=unit*size*(.54+1.2*near);
      ctx.moveTo(a[0],a[1]);
      ctx.lineTo(b[0],b[1]);
      ctx.stroke();
    }
  }
}
