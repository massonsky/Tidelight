// Capture the same line work used for normal rendering. Segment order is
// stable across frames, even when an FFT band changes or a model rotates.
class SpectrumLines {
  constructor(opacity) {
    this.lines=[];
    this.globalAlpha=opacity;
  }
  segment(x,y,u,v,width,alpha) {
    this.lines.push({x,y,u,v,width,alpha});
  }
  beginPath() {}
  stroke() {}
  moveTo(x,y) {this.x=x;this.y=y;}
  lineTo(x,y) {
    this.segment(this.x,this.y,x,y,this.lineWidth,this.globalAlpha);
    this.moveTo(x,y);
  }
  quadraticCurveTo(cx,cy,x,y) {
    const {x:a,y:b}=this;
    for(let i=1;i<=3;i++) {
      const t=i/3,s=1-t;
      this.lineTo(s*s*a+2*s*t*cx+t*t*x,s*s*b+2*s*t*cy+t*t*y);
    }
  }
  arc(x,y,r) {
    this.moveTo(x+r,y);
    for(let i=1;i<=128;i++) {
      const t=i*Math.PI/64;
      this.lineTo(x+r*Math.cos(t),y+r*Math.sin(t));
    }
  }
}

function createSpectrumMorph() {
  let period=0, lastBeat=-Infinity, armed=true, active=null;
  function resetClock() {period=0; lastBeat=-Infinity; armed=true;}
  function advance(dt,kick) {
    const now=(globalThis.videoTime??performance.now())/1000;
    if(kick<.24) armed=true;
    const hit=armed && kick>.44;
    if(hit) {
      armed=false;
      const gap=now-lastBeat;
      if(gap>=.24 && gap<=1) {
        period=period && Math.abs(period-gap)<.12 ? period*.7+gap*.3 : gap;
      } else if(gap>1) period=0;
      lastBeat=now;
    }
    if(!active) return;
    // Ease into the actual onset when the estimate was slightly late.
    if(hit && active.progress>.68) active.speed=Math.max(active.speed,(1-active.progress)/.095);
    active.progress=Math.min(1,active.progress+dt*active.speed);
    if(active.progress===1) active=null;
  }

  // Split long strokes instead of copying entire bars to match a dense mesh.
  // Compute the split once so moving peaks never reorder the correspondences.
  function split(lines,count) {
    const lengths=lines.map(l=>Math.hypot(l.u-l.x,l.v-l.y)+.5);
    const total=lengths.reduce((a,b)=>a+b,0);
    let sum=0,used=0;
    const parts=[];
    lines.forEach((l,index)=>{
      sum+=lengths[index];
      const end=Math.round(sum/total*(count-lines.length));
      const n=1+end-used;
      used=end;
      for(let i=0;i<n;i++) {
        const a=i/n,b=(i+1)/n;
        parts.push({index,a,b,x:l.x+(l.u-l.x)*(a+b)/2,y:l.y+(l.v-l.y)*(a+b)/2});
      }
    });
    return parts;
  }
  // Match nearby regions recursively so adjacent strokes travel together.
  function match(a,b,axis='x') {
    if(a.length<2) return;
    const order=(p,q)=>p[axis]-q[axis];
    a.sort(order);
    b.sort(order);
    if(a.length<=6) return;
    const mid=a.length>>1,next=axis==='x'?'y':'x';
    for(const start of [0,mid]) {
      const end=start===0?mid:a.length;
      const left=a.slice(start,end),right=b.slice(start,end);
      match(left,right,next);
      for(let i=0;i<left.length;i++) {a[start+i]=left[i];b[start+i]=right[i];}
    }
  }
  function start(from,source,target) {
    // On rapid switching, continue from the geometry actually on screen.
    const frozen=active?.frame;
    if(frozen) source=frozen;
    const count=Math.max(900,source.length,target.length);
    const a=split(source,count),b=split(target,count);
    match(a,b);
    for(let i=0;i<count;i++) {
      const p=source[a[i].index],q=target[b[i].index];
      if((p.u-p.x)*(q.u-q.x)+(p.v-p.y)*(q.v-q.y)<0) {
        const part=b[i];
        [part.a,part.b]=[part.b,part.a];
      }
    }
    const since=(globalThis.videoTime??performance.now())/1000-lastBeat;
    let duration=.66;
    if(period && since<period*2) {
      const next=period-(since%period);
      duration=Math.min(.98,next+Math.ceil(Math.max(0,.43-next)/period)*period);
    }
    active={from,a,b,frozen,frame:source,progress:0,speed:1/duration};
  }
  function draw(ctx,source,target,kick,opacity) {
    const {a,b,progress:t}=active;
    const mix=t*t*(3-2*t), swell=4*mix*(1-mix);
    const bend=swell*(.15+.19*kick);
    const frame=active.frame=[];
    for(let i=0;i<a.length;i++) {
      const l=a[i],r=b[i],p=source[l.index],q=target[r.index];
      const px=p.x+(p.u-p.x)*l.a,py=p.y+(p.v-p.y)*l.a;
      const qx=q.x+(q.u-q.x)*r.a,qy=q.y+(q.v-q.y)*r.a;
      const dx=qx-px,dy=qy-py;
      const x=px+dx*mix-dy*bend,y=py+dy*mix+dx*bend;
      const u=x+(p.u-p.x)*(l.b-l.a)*(1-mix)+(q.u-q.x)*(r.b-r.a)*mix;
      const v=y+(p.v-p.y)*(l.b-l.a)*(1-mix)+(q.v-q.y)*(r.b-r.a)*mix;
      const width=(p.width+(q.width-p.width)*mix)*(1+swell*(.35*kick-.12));
      const alpha=p.alpha+(q.alpha-p.alpha)*mix;
      frame.push({x,y,u,v,width,alpha});
      if(alpha<.002) continue;
      ctx.globalAlpha=alpha*opacity;
      ctx.lineWidth=width;
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(u,v);
      ctx.stroke();
    }
  }
  return {start,advance,draw,resetClock,cancel(){active=null;},get active(){return active;}};
}
