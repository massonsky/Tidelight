// Scene controls are independent of the glass material used by the HUD.
const effects=(()=>{
  const key='tidelight.effects.v1';
  const sliders=[...document.querySelectorAll('#fx-page input')];
  const button=document.getElementById('fx-toggle');
  const reset=document.getElementById('fx-reset');
  const warning=document.getElementById('fx-warning');
  const defaults={enabled:false,...Object.fromEntries(sliders.map(s=>[s.id,Number(s.defaultValue)]))};
  let options, current, clock=0;
  function apply(data) {
    options={enabled:data?.enabled===true};
    for(const input of sliders) {
      const value=data?.[input.id];
      input.value=Number.isFinite(value)?value:input.defaultValue;
      options[input.id]=input.valueAsNumber;
      const text=input.value+(input.id==='soften'?' px':'%');
      input.previousElementSibling.textContent=text;
      input.setAttribute('aria-valuetext',text);
      paintRange(input);
    }
    if(!current) current=levelsFor(options);
    button.setAttribute('aria-checked',options.enabled);
    sceneStorage.setItem(key,JSON.stringify(options));
  }
  function update(data) {
    apply(data);
    refreshPreset();
    saved.textContent='Сохранено';
    render();
  }
  function toggle() {
    if(button.disabled) {announce(warning.textContent);return;}
    const enabled=!options.enabled;
    update({...options,enabled});
    if(!settings.open) announce(enabled?'Эффекты включены':'Эффекты выключены');
  }
  button.onclick=toggle;
  reset.onclick=()=>update(defaults);
  for(const s of sliders) s.oninput=()=>update({...options,enabled:true,[s.id]:s.valueAsNumber});
  let data;
  try {data=JSON.parse(sceneStorage.getItem(key));} catch {}
  apply(data);
  function available(ok) {
    if(warning.hidden===ok) return;
    warning.hidden=ok;
    for(const element of [button,reset,...sliders]) element.disabled=!ok;
  }
  function levelsFor(data) {
    return Object.fromEntries(sliders.map(({id})=>[id,data.enabled?data[id]:0]));
  }
  function advance(dt) {
    if(motion.matches) return;
    if(options.enabled || current.grain || current.liquid) clock+=dt;
    const weight=1-Math.exp(-dt/.075);
    for(const {id} of sliders) {
      const target=options.enabled?modulation.value(id,options[id]):0;
      const delta=target-current[id];
      current[id]=Math.abs(delta)<.12 ? target : current[id]+delta*weight;
    }
  }
  function uniforms(gl,u) {
    const {liquid,soften,bloom,grain,prism,vignette}=current;
    const t=wallLayout?.frame(innerWidth,innerHeight);
    if(t) gl.uniform4f(u.fxTile,t.x/t.width,t.y/t.height,t.w/t.width,t.h/t.height);
    else gl.uniform4f(u.fxTile,0,0,1,1);
    gl.uniform4f(u.fx,liquid/100,soften,bloom/100,grain/100);
    gl.uniform4f(u.fxExtra,prism/100,vignette/100,wallLayout?.clock?elapsed:clock,motion.matches?0:flow[6]*modulation.factor('pulse',tuning.pulse));
  }
  return {apply,toggle,available,advance,uniforms,defaults,get options(){return options;},
    get active(){
      if(paused || motion.matches) current=levelsFor(options);
      return sliders.some(s=>current[s.id]>0);
    }};

})();

// Reuse the two mip chains of the glass renderer. All distances are CSS pixels.
const sceneEffectsGLSL=`
  uniform vec4 fx, fxExtra, fxTile;
  vec3 processScene(vec2 pos) {
    vec2 uv=pos/viewport;
    vec2 center=fxTile.xy+uv*fxTile.zw-.5;
    // A displacement cannot sample the neighboring display. Ease it to
    // zero on interior edges instead of mirroring a second copy there.
    vec2 a=mix(vec2(1.),smoothstep(vec2(0.),vec2(.1),uv),step(vec2(.0001),fxTile.xy));
    vec2 b=mix(vec2(1.),smoothstep(vec2(0.),vec2(.1),1.-uv),step(fxTile.xy+fxTile.zw,vec2(.9999)));
    float edge=a.x*a.y*b.x*b.y;
    float size=min(viewport.x,viewport.y);
    float t=fxExtra.z;
    float beat=fxExtra.w;
    vec2 world=viewport/fxTile.zw;
    vec2 p=center*world/min(world.x,world.y);
    if(fx.x>0.) {
      vec2 flow=sin(p.yx*9.+vec2(.71,-.63)*t+sin(p*6.-t*.53));
      flow+=.38*cos(p*17.+flow.yx*2.1+t*.9);
      flow+=.18*sin(p.yx*28.+flow*2.-t*.54);
      pos+=flow*edge*fx.x*size*(.057+.018*beat);
    }
    // Mirror the boundaries to prevent streaks when a ripple crosses an edge.
    pos=viewport-abs(mod(pos,2.*viewport)-viewport);
    float blur=fx.y;
    vec3 rgb=scene(pos,blur);
    if(blur>0.) {
      vec2 d=vec2(.68*blur,0.);
      rgb=(rgb*2.+scene(pos+d,blur)+scene(pos-d,blur)
                +scene(pos+d.yx,blur)+scene(pos-d.yx,blur))/6.;
    }
    if(fxExtra.x>0.) {
      vec2 offset=(center+vec2(.13,.025))*size*.037*edge*fxExtra.x*(1.+.45*beat);
      rgb.r=scene(pos+offset,blur).r;
      rgb.b=scene(pos-offset,blur).b;
    }
    if(fx.z>0.) {
      vec3 light=.57*scene(pos,blur+size*.013)+.43*scene(pos,blur+size*.046);
      vec3 glow=max(light-.25,0.)*light;
      if(brightness>0.) {
        vec2 st=pos/viewport;
        float lod=log2(max(1.,(size*.015+blur)*float(textureSize(spectrum,0).x)/viewport.x));
        glow+=textureLod(spectrum,st,lod).rgb*brightness*1.8;
      }
      rgb+=glow*fx.z*(1.25+.38*beat)*(1.-clamp(rgb,0.,1.));
    }
    rgb*=1.-.94*fxExtra.y*smoothstep(.14,.69,length(center));
    if(fx.w>0.) {
      vec3 seed=fract(vec3(gl_FragCoord.xy,mod(floor(t*24.),4096.))*.1031);
      seed+=dot(seed,seed.yzx+33.33);
      rgb+=(fract((seed.x+seed.y)*seed.z)-.5)*.38*fx.w;
    }
    return rgb;
  }
`;
