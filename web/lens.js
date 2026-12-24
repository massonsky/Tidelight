// A transparent pass between the scene and the DOM. Both source textures
// are captured before the WebView discards the WebGL drawing buffer.
const lens = (() => {
  const vertex = `#version 300 es
  void main() {
    vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(p*2.-1.,0.,1.);
  }`;
  const fragment = `#version 300 es
  precision highp float;
  uniform sampler2D smoke, spectrum, processed;
  uniform int passKind; // 0 original glass, 1 scene effects, 2 glass over effects
  uniform vec2 viewport, resolution;
  uniform vec4 box, pointer, material, satellite;
  uniform vec3 tap;
  uniform vec4 finish, uiTint, grip, selection;
  uniform vec2 split;
  uniform float dock;
  uniform float radius, fade, brightness;
  out vec4 result;

  // Mip levels approximate a prefiltered cone of rays. The smoke canvas
  // extends 1.5% past each side, whereas the spectrum fills the viewport.
  vec3 scene(vec2 pos,float blur) {
    vec2 uv=pos/viewport;
    if(passKind==2) {
      float lod=log2(max(1.,blur*resolution.x/viewport.x));
      return textureLod(processed,vec2(uv.x,1.-uv.y),lod).rgb;
    }
    float lod=log2(max(1.,blur*float(textureSize(smoke,0).x)/viewport.x));
    vec3 rgb=textureLod(smoke,(uv-.5)/1.03+.5,lod).rgb;
    if(brightness>0.) {
      float detail=log2(max(1.,blur*float(textureSize(spectrum,0).x)/viewport.x));
      vec4 overlay=textureLod(spectrum,uv,detail);
      rgb=rgb*(1.-overlay.a)+overlay.rgb*brightness;
    }
    return rgb;
  }

  ${sceneEffectsGLSL}
  float depthOf(vec2 p,vec2 halfSize,float r) {
    vec2 q=abs(p)-halfSize+r;
    return r-length(max(q,0.))-min(max(q.x,q.y),0.);
  }
  // Positive-inside signed distance; the polynomial join shares normals
  // as the two skins approach each other.
  float join(float a,float b,float k) {
    float overlap=max(k-abs(a-b),0.);
    return max(a,b)+.25*overlap*overlap/k;
  }
  float skin(vec2 p) {
    if(dock<.5) return depthOf(p,box.zw,radius);
    // As the island opens, smoothly flatten its capsule into a rounded panel.
    float capsule=1.-smoothstep(0.,26.,box.w-radius);
    if(capsule<=0.) return depthOf(p,box.zw,radius);
    float r=box.w;
    vec2 center=vec2(box.z-r-.5*(split.x+split.y),r);
    float middle=depthOf(p-vec2((split.x-split.y)*.5,0.),center,r);
    float left=r-length(p+vec2(box.z-r,0.));
    float right=r-length(p-vec2(box.z-r,0.));
    return mix(depthOf(p,box.zw,radius),join(join(left,middle,23.),right,23.),capsule);
  }
  vec2 gradientOf(float d) {
    vec2 v=vec2(-dFdx(d),dFdy(d));
    return v/max(.001,length(v));
  }

  void main() {
    vec2 pos=vec2(gl_FragCoord.x,resolution.y-gl_FragCoord.y)*viewport/resolution;
    if(passKind==1) {
      result=vec4(processScene(pos),1.);
      return;
    }
    vec2 local=pos-box.xy;
    float depth=skin(local);
    vec2 offset=local/box.zw;
    float bevel=min(radius,30.);
    if(satellite.w>0.) {
      // Blend signed distances before taking derivatives so the neck has
      // continuous normals and refraction, even as it pinches apart.
      vec2 q=pos-satellite.xy;
      float other=depthOf(q,satellite.zw,satellite.w);
      float gap=satellite.x-satellite.z-box.x-box.z;
      float softness=mix(.1,30.,1.-smoothstep(7.,17.,gap));
      float weight=smoothstep(-softness,softness,other-depth);
      offset=mix(offset,q/satellite.zw,weight);
      bevel=mix(bevel,satellite.w,weight);
      depth=join(depth,other,softness);
    }
    vec2 outward=gradientOf(depth);
    float gripD=depthOf(pos-grip.xy,grip.zw,grip.w);
    float tabD=depthOf(pos-selection.xy,selection.zw,selection.w);
    float inner=max(gripD,tabD);
    vec2 innerNormal=gradientOf(inner);
    float lensMask=smoothstep(-1.,1.,inner);
    float innerRim=lensMask*(1.-smoothstep(0.,8.,inner));
    if(depth<-.6) discard;
    float u=clamp(1.-depth/bevel,0.,1.);
    float rim=u*u*(3.-2.*u);
    vec2 delta=pos-pointer.xy;
    float influence=exp(-dot(delta,delta)/16500.)*material.w;
    vec2 drift=pointer.zw;
    vec2 slope=outward*rim*.96 + .07*offset;
    slope+=influence*(delta/210.+drift*.16);
    slope+=outward*rim*influence*.14*sin(length(delta)*.055);
    vec2 wavePos=pos-tap.xy;
    float waveDistance=length(wavePos);
    float phase=waveDistance-tap.z*340.;
    float wave=exp(-abs(phase)*.05)*max(0.,1.-tap.z*1.5)*material.w;
    slope+=wavePos/max(1.,waveDistance)*wave*.45*sin(phase*.16);
    slope=mix(slope,innerNormal*(.16+.78*innerRim),lensMask);
    float tilt=length(slope);
    vec3 normal=normalize(vec3(slope,sqrt(max(.035,1.-tilt*tilt))));
    vec3 ray=refract(vec3(0.,0.,-1.),normal,1./1.46);
    vec2 travel=ray.xy/max(.25,-ray.z)*mix(bevel*2.14,19.,lensMask)*material.z;
    vec2 target=pos+travel;
    vec3 environment=scene(pos,42.);
    const vec3 luma=vec3(.2126,.7152,.0722);
    float lightness=dot(environment,luma);
    float autoTint=finish.w*smoothstep(.18,.86,lightness);
    float blur=material.y*finish.x*(1.+autoTint*.65)*(1.-rim*.88)*(1.-lensMask*.86);
    vec3 rgb=scene(target,blur);
    if(max(rim,innerRim)>.03 && material.z>0.) {
      rgb.r=scene(target+travel*.065,blur).r;
      rgb.b=scene(target-travel*.065,blur).b;
    }
    // Absorption grows through the middle, leaving a clear rounded lip.
    float transmission=clamp(material.x*finish.y*(.83+.17*rim),0.,1.);
    vec3 tint=mix(vec3(.026,.048,.073),environment*.26,finish.z);
    tint=mix(tint,uiTint.rgb,uiTint.w);
    rgb=mix(tint,rgb,transmission*(1.-autoTint*.28));
    // Sample the reflected scene on the opposite side of the curved edge.
    vec3 reflection=reflect(vec3(0.,0.,-1.),normal);
    float fresnel=.035+.965*pow(1.-normal.z,4.);
    vec3 reflected=scene(pos+reflection.xy*min(viewport.x,viewport.y)*.27,5.);
    rgb=mix(rgb,reflected,clamp(fresnel*.56+.12*innerRim,0.,.8));
    rgb+=.1*lensMask+.22*innerRim;
    vec3 light=normalize(vec3(-.52,-.75,.8));
    vec3 halfway=normalize(light+vec3(0.,0.,1.));
    float shine=pow(max(0.,dot(normal,halfway)),54.);
    float hairline=exp(-pow(abs(depth-1.3),2.)*.8);
    float glint=pow(max(0.,dot(normal,normalize(vec3(-delta/85.,1.)))),12.);
    rgb+=vec3(.86,.96,1.)*(.25*fresnel+.19*shine+.28*hairline+
      influence*(.18*glint+.21*rim+.08*length(drift)));
    rgb+=vec3(.75,.92,1.)*wave*.13;
    // Tone-map bright areas behind white controls, retaining edge sparkle.
    float lum=dot(rgb,luma);
    float ceiling=mix(.42,.35,finish.w);
    float excess=max(0.,lum-ceiling+.09);
    float compressed=lum-excess+.09*(1.-exp(-excess/.09));
    rgb*=mix(compressed/max(lum,.0001),1.,max(rim,innerRim));
    float alpha=fade*smoothstep(-.5,.65,depth);
    result=vec4(rgb*alpha,alpha);
  }`;

  const layer=document.createElement('canvas');
  layer.id='lens-layer';
  layer.setAttribute('aria-hidden','true');
  const surfaces=[...document.querySelectorAll('#hud,#titlebar,#help,#palette,#notice,dialog,#choices')];
  const controls=[...document.querySelectorAll('#glass-page input')];
  const status=document.getElementById('lens-state');
  // Blur, transmission, environmental tint and luminance adaptation.
  const finishes={
    clear:[.2,1.29,.03,0],
    regular:[1,.94,.18,0],
    tinted:[1.4,.56,.94,0],
    adaptive:[.85,1.12,.56,1]
  };
  // Smooth optical changes independently of the audio clock.
  let optical;
  const buttons=[...document.querySelectorAll('[data-material]')];
  const storage='tidelight.glass.v1';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const solid=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
  const tap={x:0,y:0,time:-2000};
  const pointer={x:-500,y:-500,tx:-500,ty:-500};
  let options, pipeline, last=0, cached=false, visible=false;
  function apply(data) {
    const mode=Object.prototype.hasOwnProperty.call(finishes,data?.mode)?data.mode:'adaptive';
    options={mode};
    optical??=finishes[mode].slice();
    buttons.forEach(button=>button.setAttribute('aria-pressed',button.dataset.material===mode));
    document.body.dataset.finish=mode;
    for (const input of controls) {
      input.value=Number.isFinite(data?.[input.id])?data[input.id]:input.defaultValue;
      options[input.id]=input.valueAsNumber;
      paintRange(input);
      const label=input.value+(input.id==='frost'?' px':'%');
      input.previousElementSibling.textContent=label;
      input.setAttribute('aria-valuetext',label);
    }
    document.documentElement.style.setProperty('--glass-blur',options.frost*finishes[mode][0]+'px');
    document.documentElement.style.setProperty('--glass-alpha',Math.max(.23,1-options.clarity*.007*finishes[mode][1]));
    try {sceneStorage.setItem(storage,JSON.stringify(options));}
    catch {status.textContent='Не удалось сохранить настройки';}
  }
  let stored;
  try {stored=JSON.parse(sceneStorage.getItem(storage));} catch {stored=null;}
  apply(stored);
  for(const button of buttons) button.onclick=()=>{
    apply({...options,mode:button.dataset.material});
    refreshPreset();
    saved.textContent='Сохранено';
    wake();
  };
  for(const input of controls) input.oninput=()=>{
    apply({...options,[input.id]:input.valueAsNumber});
    refreshPreset();
    saved.textContent="Сохранено";
  };
  document.getElementById('lens-reset').onclick=()=>{apply(null);refreshPreset();};

  function setup() {
    const gl=layer.getContext('webgl2',{alpha:true,antialias:false,depth:false});
    if(!gl) throw Error('WebGL 2 unavailable');
    const program=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const u={};
    for(const name of ['finish','uiTint','dock','satellite','split','grip','selection','viewport','resolution','box','pointer','tap','material','radius','fade','brightness','smoke','spectrum','processed','passKind','fx','fxExtra','fxTile'])
      u[name]=gl.getUniformLocation(program,name);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    const textures=[u.smoke,u.spectrum,u.processed].map((location,i)=>{
      gl.activeTexture(gl.TEXTURE0+i);
      const tex=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.uniform1i(location,i);
      return tex;
    });
    function upload(i,source) {
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,textures[i]);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    // Preserve the processed frame for refraction only when controls are visible.
    let width=0,height=0;
    function capture(w,h) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D,textures[2]);
      if(w!==width || h!==height) {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        width=w; height=h;
      }
      gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,w,h);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    return {gl,u,upload,capture};
  }
  function fallback(error) {
    if(error) console.warn('Glass fallback',error);
    pipeline=null;
    effects.available(false);
    if(document.body.classList.contains("optics")) document.body.classList.remove('optics');
    layer.hidden=true;
    status.textContent='Упрощённое стекло · CSS';
  }
  function init() {
    try {
      pipeline=setup();
      effects.available(true);
      document.body.append(layer);
      layer.hidden=false;
      cached=false;
    } catch(error) {fallback(error);}
  }
  layer.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback();});
  layer.addEventListener('webglcontextrestored',init);
  window.addEventListener('pointermove',e=>{
    pointer.tx=e.clientX; pointer.ty=e.clientY;
    if(pointer.x<0) {pointer.x=e.clientX;pointer.y=e.clientY;}
  },{passive:true});

  window.addEventListener('pointerdown',event=>{
    tap.x=event.clientX;
    tap.y=event.clientY;
    tap.time=performance.now();
  },{passive:true});
  const docks=new Map(['hud','titlebar'].map(id=>[
    document.getElementById(id),{left:{value:-22},right:{value:-22}}
  ]));
  const actions=document.getElementById('window-actions');
  const switcher=document.getElementById('switcher');
  let slider=null;
  // Exponential tracking follows the pointer without elastic overshoot.
  const grip={value:0};
  function follow(state,target,ms) {
    state.value+=(target-state.value)*(reduced.matches?1:1-Math.exp(-ms/66));
    return state.value;
  }
  document.addEventListener('pointerdown',e=>{
    if(e.target.matches('#settings input[type=range]')) slider=e.target;
  },true);
  function updateGeometry(gl,u,ms,element,opacity,rect) {
    const dock=docks.get(element);
    const isDock=dock && (element.id==='titlebar' || rect.width>=340);
    gl.uniform1f(u.dock,isDock?1:0);
    gl.uniform4f(u.grip,-200,-200,0,0);
    gl.uniform4f(u.selection,-200,-200,0,0);
    if(isDock) {
      const {left,right}=dock;
      const start=1-opacity;
      const pull=x=>Math.max(0,1-Math.hypot(pointer.x-x,pointer.y-rect.y-rect.height/2)/100);
      const distance=x=>reduced.matches?-22:
        -22+Math.max(start*38,Math.min(1,pull(x)*1.5*modulation.value('response',options.response)/100)*35);
      const a=follow(left,distance(rect.left+30),ms);
      const b=follow(right,distance(rect.right-30),ms);
      gl.uniform2f(u.split,Math.min(13,a),Math.min(13,b));
    }
    if(element.id!=='settings'||opacity<.85||Math.abs(rect.width-element.offsetWidth)>2) return;
    const bar=switcher.getBoundingClientRect();
    const indicator=getComputedStyle(switcher,'::before');
    if(indicator.display!=='none' && bar.top>=rect.top && bar.bottom<=rect.bottom) {
      const matrix=new DOMMatrixReadOnly(indicator.transform==='none'?undefined:indicator.transform);
      const half=(bar.width-8)/(2*switcher.childElementCount);
      const stretch=parseFloat(indicator.scale)||1;
      gl.uniform4f(u.selection,bar.left+4+half+matrix.m41,bar.top+bar.height/2,half*matrix.a*stretch,bar.height/2-4);
    }
    if(!slider) return;
    const held=slider.matches(':active');
    const lift=follow(grip,held?1:0,ms);
    if(!held && lift<.015) {slider=null;return;}
    const track=slider.getBoundingClientRect();
    const ratio=(slider.valueAsNumber-slider.min)/(slider.max-slider.min);
    if(track.width && track.top>=rect.top && track.bottom<=rect.bottom)
      gl.uniform4f(u.grip,track.left+13+ratio*(track.width-26),track.y+track.height/2,13+lift*12,8.5+lift*7);
  }
  // Both renderers finish here. Read the scene before drawing HUD glass,
  // while the WebGL drawing buffer still holds this frame.
  function sampleScene(processed) {
    window.lyricOverlay?.contrast(processed);
    window.sampleLighting?.(processed);
  }
  function paint(fresh=false) {
    const processed=drawLens(fresh);
    if(fresh && !processed) sampleScene(null);
  }
  function drawLens(fresh) {
    if(fresh) cached=false;
    const smoke=document.getElementById('smoke-scene');
    const post=effects.active;
    if(!smoke) effects.available(false);
    if(!smoke || (solid.matches && !post)) {
      if(visible) layer.hidden=true;
      if(document.body.classList.contains("optics")) document.body.classList.remove('optics');
      const label=solid.matches?'Уменьшена прозрачность':'Упрощённое стекло · CSS';
      if(status.textContent!==label) status.textContent=label;
      return;
    }
    const rects=[];
    if(!solid.matches && globalThis.videoTime===undefined) for(const element of surfaces) {
      const css=getComputedStyle(element);
      if(css.display==='none'||css.visibility==='hidden'||Number(css.opacity)<.005) continue;
      const rect=element.getBoundingClientRect();
      if(rect.width && rect.height) rects.push([rect,Number(css.opacity),parseFloat(css.borderTopLeftRadius),element]);
    }
    if(!rects.length && !post) {
      if(visible) layer.hidden=true;
      visible=false;
      return;
    }
    if(pipeline===undefined) init();
    if(!pipeline) return;
    const {gl,u,upload}=pipeline;
    const eq=document.getElementById('equalizer');
    if(fresh) {
      try {
        upload(0,smoke);
        if(!eq.hidden) upload(1,eq);
        cached=true;
      } catch(error) {fallback(error);return;}
    }
    // A paused frame may have been drawn while the HUD was hidden.
    if(!cached) {render();return;}
    if(!visible||layer.hidden) {
      layer.hidden=false;

      visible=true;
    }
    document.body.classList.toggle('optics',!solid.matches);
    const label=solid.matches?'Уменьшена прозрачность':'Преломление · WebGL 2';
    if(status.textContent!==label) status.textContent=label;
    const limit=mobileBudget ? 1440 : 1920;
    const dpr=globalThis.videoTime!==undefined?1:Math.min(1.5,devicePixelRatio,limit/Math.max(innerWidth,innerHeight))*(mobileBudget?.scale ?? 1);
    const w=Math.round(innerWidth*dpr),h=Math.round(innerHeight*dpr);
    if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h;}
    gl.viewport(0,0,w,h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    const now=performance.now();
    const ms=Math.min(100,now-last);
    const f=1-Math.exp(-ms/75);
    last=now;
    const dx=pointer.tx-pointer.x,dy=pointer.ty-pointer.y;
    pointer.x+=dx*f;pointer.y+=dy*f;
    gl.uniform2f(u.viewport,innerWidth,innerHeight);
    gl.uniform2f(u.resolution,w,h);
    gl.uniform3f(u.tap,tap.x,tap.y,Math.min(1,(now-tap.time)/1000));
    gl.uniform4f(u.pointer,pointer.x,pointer.y,Math.tanh(dx/100),Math.tanh(dy/100));
    gl.uniform4f(u.material,modulation.value('clarity',options.clarity)/100,
      modulation.value('frost',options.frost),modulation.value('bend',options.bend)/100,
      reduced.matches?0:modulation.value('response',options.response)/100);
    gl.uniform1f(u.brightness,eq.hidden?0:appearance.live.brightness/100);
    if(post) {
      gl.uniform1i(u.passKind,1);
      effects.uniforms(gl,u);
      gl.drawArrays(gl.TRIANGLES,0,3);
      if(fresh) sampleScene(layer);
      if(!rects.length) return true;
      pipeline.capture(w,h);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.uniform1i(u.passKind,post?2:0);
    gl.enable(gl.SCISSOR_TEST);
    const target=finishes[options.mode];
    const blend=reduced.matches?1:1-Math.exp(-ms/86);
    for(let i=0;i<4;i++) optical[i]+=(target[i]-optical[i])*blend;
    gl.uniform4fv(u.uiTint,globalThis.uiTheme?.tint??[0,0,0,0]);
    gl.uniform4fv(u.finish,optical);
    for(const [rect,opacity,r,element] of rects) {
      updateGeometry(gl,u,ms,element,opacity,rect);
      const {x,y,width,height}=rect;
      let right=rect.right;
      const child=element.id==='titlebar' && actions.getBoundingClientRect();
      if(child && child.height>1) {
        right=Math.max(right,child.right);
        gl.uniform4f(u.satellite,child.x+child.width/2,child.y+child.height/2,child.width/2,child.height/2);
      } else gl.uniform4f(u.satellite,0,0,0,0);
      // The smooth union bulges beyond the DOM box by at most k/4.
      const pad=docks.has(element)?Math.ceil(7*dpr)+1:1;
      gl.scissor(Math.floor(x*dpr)-pad,Math.floor(h-(y+height)*dpr)-pad,
        Math.ceil((right-x)*dpr)+2*pad+1,Math.ceil(height*dpr)+2*pad+1);
      gl.uniform4f(u.box,x+width/2,y+height/2,width/2,height/2);
      gl.uniform1f(u.radius,Math.min(r,width/2,height/2));
      gl.uniform1f(u.fade,opacity);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    return post;
  }
  // On pause, process only UI transients and reuse the cached textures.
  let animation=0,deadline=0;
  function wake() {
    if (!paused || document.hidden || window.wallpaperSuspended) return;
    deadline=performance.now()+760;
    if(!animation) animation=requestAnimationFrame(redraw);
  }
  function redraw(now) {
    animation=0;
    if(!paused||document.hidden||window.wallpaperSuspended) return;
    paint();
    if(now<deadline) animation=requestAnimationFrame(redraw);
  }
  for(const event of ['pointermove','pointerdown','pointerup','pointercancel','input','scroll','keydown','transitionrun','visibilitychange']) {
    document.addEventListener(event,wake,{capture:true,passive:true});
  }
  const observer=new MutationObserver(wake);
  for(const surface of [...surfaces,document.body]) {
    observer.observe(surface,{attributes:true,attributeFilter:['class','open','hidden']});
  }
  return {paint,apply,get options(){return options;}};
})();
