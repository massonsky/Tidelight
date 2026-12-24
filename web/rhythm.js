// Same compact feature order as tidelight_core::Features. Project phase onto
// the next display frame, but never extrapolate across a stalled audio stream.
const rhythm=(()=>{
  const sections=['Тишина','Вступление','Куплет','Нарастание','Дроп','Припев','Затухание'];
  let bpm=0,phase=0,confidence=0,energy=0,contrast=0,voice=0,percussion=0,section=0;
  let connected=false,silent=0,quiet=0;
  let sampled=0,frameMs=16.67;
  let wave=1,strength=0,drop=0,armed=true;
  function receive(features,when=(globalThis.videoTime??performance.now())) {
    if(!features || features.length!==8 || !features.every(Number.isFinite)) {
      connected=false;
      wave=1;
      strength=drop=0;
      armed=true;
      bpm=phase=confidence=energy=contrast=voice=percussion=section=0;
      return;
    }
    [bpm,phase,confidence,energy,contrast,voice,percussion,section]=features;
    if(percussion<.16) armed=true;
    if(armed && percussion>.36 && wave>.28) {
      armed=false;
      wave=0;
      strength=percussion;
    }
    connected=true;
    sampled=when;
  }
  function advance(dt,now=(globalThis.videoTime??performance.now())) {
    if(dt>0 && dt<.09) frameMs+=(dt*1000-frameMs)*.12;
    if(now-sampled>200) receive(null,now);
    // Fade only an active stream reporting silence. Ambient mode and
    // disconnected sources return to their original brightness.
    silent=connected && section===0 ? silent+dt : 0;
    const dim=silent>1.5;
    quiet+=((dim?1:0)-quiet)*(1-Math.exp(-dt*(dim?.85:5)));
    wave=Math.min(1,wave+dt*2.2);
    drop+=((section===4?1:0)-drop)*(1-Math.exp(-dt*5));
  }
  function uniforms(reduced,power) {
    return reduced ? [0,0,0,0] : [voice,strength*(1-wave)*power,wave,drop*power];
  }
  function pulse(raw,now=(globalThis.videoTime??performance.now())) {
    if(!bpm || confidence<.6 || energy<.025 || !section || now-sampled>200) return raw;
    // The FFT is centered 1024 samples behind the capture head. Allow for
    // display and attack smoothing, then blend into the measured kick.
    const period=60000/bpm;
    const until=(1-phase)*period-(now-sampled)-1024/48-frameMs-12;
    if(until>25 || until< -65) return raw;
    const weight=Math.min(1,(25-until)/25,(65+until)/65);
    return Math.max(raw,weight*confidence*.8);
  }
  function label() {
    if(!section) return 'Ожидание звука…';
    const tempo=bpm && confidence>=.6 ? ' · '+Math.round(bpm)+' BPM' : '';
    return (sections[section] || 'Есть сигнал')+tempo;
  }
  return {receive,advance,pulse,label,uniforms,
    get quiet(){return quiet;},get section(){return section;},get bpm(){return bpm;},get phase(){return phase;},get confidence(){return confidence;},
    get energy(){return energy;},get contrast(){return contrast;},get voice(){return voice;},
    get percussion(){return percussion;}};
})();
