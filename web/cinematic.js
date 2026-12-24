// Section IDs match tidelight-core. Only direct the live layers, never the preset.
function createDirector(cycle,overlay,onCue=()=>{},onWait=()=>{}) {
  // scene, spectrum shape, camera magnification, background light, spectrum opacity
  const cues=[
    [0,0,1,.78,0], [0,0,1.03,.92,0], [8,3,1.06,1,.65],
    [7,7,1.12,1,.85], [4,8,1.28,1,1], [3,6,1.11,1,1], [0,0,1,.24,0]
  ];
  let enabled=false,current=-1,pending=-1,held=0,phase=null;
  let zoom=1,light=1,opacity=1;
  let revision=0,interval=16,camera=false,age=0,waiting=0,shown=-1;
  function options(settings={}) {
    if(Number.isSafeInteger(settings?.revision) && revision!==settings.revision) {
      revision=settings.revision;
      if(enabled) resetCue();
    }
    interval=[8,16,32].includes(settings?.interval)?settings.interval:16;
    camera=settings?.camera===true;
    if(!camera) zoom=1;
    shown=-1;
  }
  function resetCue() {
    current=pending=-1;
    age=waiting=0;
    shown=-1;
    held=0;
    phase=null;
    onCue(current,cues[current]);
  }
  function restart() {
    // Keep the outgoing layers for the next crossfade, never their timing.
    revision++;
    if(enabled) resetCue();
  }
  function configure(value,animate=true) {
    if(enabled===value) return;
    enabled=value;
    resetCue();
    if(!enabled) {
      cycle.direct(null,animate);
      overlay.direct(null,animate);
      zoom=light=opacity=1;
    }
  }
  // Panoramic wallpaper uses the host's section history and transport.
  // Compute the blend from absolute time so a sleeping tile can rejoin.
  function follow(cue,ahead,reduced) {
    if(!enabled) return;
    const a=cues[cue.from],b=cues[cue.to];
    if(!a || !b || !(cue.duration>0)) return;
    const t=reduced?1:Math.min(1,(cue.elapsed+(cue.paused?0:ahead))/cue.duration);
    const mix=t*t*(3-2*t);
    const blend=i=>a[i]+(b[i]-a[i])*mix;
    cycle.follow(a[0],b[0],t,cue.duration);
    overlay.follow(a[1],b[1],t);
    zoom=reduced || !camera?1:blend(2)+cue.kick*(.018+.062*((cue.from===4?1-mix:0)+(cue.to===4?mix:0)));
    light=blend(3);
    opacity=blend(4);
    if(current!==cue.to) {
      current=pending=cue.to;
      held=0;
      phase=null;
      onCue(current,cues[current]);
    }
  }
  function advance(dt,audio,kick,reduced) {
    if(!enabled) return;
    const next=cues[audio.section]?audio.section:0;
    if(current<0 && next===0) return; // Opening in silence should not consume the first cue.
    age+=dt;
    if(pending!==next) {pending=next;held=waiting=0;}
    held+=dt;
    const locked=audio.confidence>=.6 && audio.bpm>0;
    const beat=locked && phase!==null && phase-audio.phase>.5;
    phase=locked?audio.phase:null;
    // A drop must settle too. Once eligible, wait up to one beat for a cut.
    // Silence has no spectrum. Finish its fade, then let sustained music return.
    const hold=current===0?3:interval;
    const ready=current!==next && age>=hold && held>=(next===0?3:1.25);
    waiting=ready?waiting+dt:0;
    if(current<0 || (ready && (!locked || beat || waiting>=Math.min(1.5,60/audio.bpm)))) {
      current=next;
      age=waiting=0;
      const fade=locked?Math.max(1.6,Math.min(3,240/audio.bpm)):2.4;
      cycle.direct(cues[current][0],!reduced,locked?audio.bpm:0,fade);
      overlay.direct(cues[current][1],!reduced);
      onCue(current,cues[current]);
    }
    const remaining=Math.max(0,Math.ceil((current===0?3:interval)-age));
    if(remaining!==shown) {shown=remaining;onWait(remaining);}
    const [,,size,brightness,alpha]=cues[current];
    const amount=1-Math.exp(-dt*(current===6?.65:current===4?7:2));
    zoom=reduced || !camera?1:zoom+(size+kick*(current===4?.08:.018)-zoom)*amount;
    light+=(brightness-light)*amount;
    opacity+=(alpha-opacity)*amount;
  }
  return {configure,advance,follow,options,cues,restart,get camera(){return camera;},
    get settings(){return {interval,camera,revision};},get enabled(){return enabled;},get zoom(){return zoom;},
    get opacity(){return opacity;},get light(){return light;},get section(){return current;}};
}
