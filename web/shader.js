// One full-screen pass. Noise gradients rotate in time so the surface flows
// continuously without scrolling a texture or replaying frames.
const fragment = `
precision highp float;
uniform vec2 size;
uniform vec3 palette;
uniform vec3 artwork[3];
uniform float time;
uniform vec4 bands;
uniform vec4 dynamics; // voice, percussion, wave radius, drop
uniform vec4 accents; // treble, loudness, kick, camera travel

vec2 gradient(vec2 cell, float phase) {
  vec3 h = fract(cell.xyx * vec3(.1031,.1030,.0973));
  h += dot(h,h.yzx+33.33);
  float angle = 6.2831853 * fract((h.x+h.y)*h.z) + phase;
  return vec2(cos(angle),sin(angle));
}

// Simplex interpolation on a triangular lattice.
float field(vec2 p, float phase) {
  vec2 base = floor(p + (p.x+p.y)*.3660254);
  vec2 a = p-base+(base.x+base.y)*.21132487;
  vec2 side = a.x>a.y ? vec2(1,0) : vec2(0,1);
  vec2 b = a-side+.21132487;
  vec2 c = a-.57735027;
  vec3 w = max(vec3(0),.5-vec3(dot(a,a),dot(b,b),dot(c,c)));
  w *= w;
  return 70.*dot(w*w,vec3(dot(a,gradient(base,phase)),
    dot(b,gradient(base+side,phase)), dot(c,gradient(base+1.,phase))));
}

float triangle(float x) { return abs(fract(x)*2.-1.); }

// Integer frequencies close the seam where atan jumps by a full turn.
float rays(float angle) {
  float turn = angle/6.2831853;
  float warp = .22*triangle(5.*turn-.11*time);
  float v = triangle(9.*turn + warp + .16*time)
          + .43*triangle(17.*turn-.24*time)
          + .16*triangle(29.*turn+.17*time);
  return .41*pow(v/1.59,3.3);
}

vec3 grade(vec3 color, vec2 p, float radius, float haze, vec2 flow) {
  // A short traveling highlight follows a broadband attack.
  float ring = abs(radius - dynamics.z*(1.38+.11*haze));
  color += vec3(.26,.48,.51)*dynamics.y*exp(-24.*ring);
  // Energy at the top of the spectrum reveals drifting points in the haze.
  vec2 grid = (p + .04*flow)*18. - vec2(.18,.95)*time;
  vec2 seed = gradient(floor(grid),0.);
  vec2 offset = fract(grid)-.5-.32*seed;
  float spark = max(0.,1.-dot(offset,offset)*48.);
  color += vec3(.66,.95,1.)*spark*spark*smoothstep(.62,1.,seed.x)
           *smoothstep(.08,.86,accents.x)*(1.-smoothstep(.3,1.5,radius));
  // Map the brightness of the smoke to a spatial hue field.
  float mode = palette.x;
  float hue = .519 + palette.y;
  if (mode == 2.) hue += .17*p.x + .13*p.y + .08*haze;
  if (mode == 3.) hue += .14*sin(2.6*p.x+palette.z+flow.y*4.)+.06*p.y;
  if (mode == 4.) hue += .12*p.y-.10*radius+.05*haze;
  if (mode == 5.) hue += .35*radius+.19*bands.x-.25*bands.z+.32*bands.w+.1*haze;
  vec3 wheel = clamp(abs(fract(hue+vec3(0.,.666667,.333333))*6.-3.)-1.,0.,1.);
  float dark = min(color.r,min(color.g,color.b));
  float peak = max(color.r,max(color.g,color.b));
  if (mode == 6.) {
    float depth = peak + .13*haze + .09*flow.x;
    vec3 ink = mix(artwork[0],artwork[1],smoothstep(.46,.86,depth));
    ink = mix(ink,artwork[2],smoothstep(.84,1.18,depth));
    color = ink * min(1.18,peak*1.25) + .24*max(0.,peak-.94);
  } else if (mode != 0. || palette.y != 0.) {
    color = mix(vec3(dark),vec3(peak),wheel);
    color += .14*pow(peak,3.)*(1.-wheel);
  }
  return color;
}

vec3 smoke(vec2 p) {
  p -= vec2(.12,.19);
  float breath = sin(1.9*time)*.032;
  float kick = accents.z;
  p -= accents.w*.095*vec2(sin(.72*time),cos(.94*time)-1.);
  p /= 1. + breath + .075*bands.y + .055*bands.x + .23*kick + .08*dynamics.w;
  p += .045*bands.x*sin(p.yx*4.5+time);
  p.x += .07*dynamics.x*sin(p.y*3.6+time*.8);
  // Advect two scales of noise upwards. The second samples the warped
  // coordinates of the first, rolling long folds into smaller wisps.
  vec2 drift = p*vec2(.94,.65) - vec2(.04,.29)*time;
  vec2 current = vec2(field(drift,time*.52),field(drift+3.7,time*.64));
  vec2 eddy = 2.18*drift + .64*current;
  vec2 curl = vec2(field(eddy+7.,time*.79),field(eddy.yx,time*.91));
  vec2 flow = current*(.21+.09*bands.z) + curl*(.072+.04*bands.w);
  p += flow;
  p.x += .11*sin(p.y*3.1-time);
#ifdef MOBILE
  // Reuse the eddy field for fine detail on mobile.
  float haze = .65*curl.x + .35*curl.y;
  const int layers = 2;
#else
  const int layers = 3;
  float haze = field(p*vec2(3.4,1.9)+flow-vec2(0.,time*.35),time);

#endif
  float radius = length(p);
  float edge = .92 + .095*bands.y + (.21+.13*bands.z)*field(p*1.16+vec2(.13,.4),time*.71)
             + (.48+.7*bands.w+.75*kick)*rays(atan(p.y,p.x)+.16*bands.w);
  vec3 color = vec3(.0,.064,.071)+vec3(.0,.63,.71)*smoothstep(-1.0,1.32,p.x+.08*p.y);
  for(int k=0;k<layers;k++){
    float i = float(k)*2./float(layers-1);
    float phase = .48*bands.z + 2.13*i + time*(.41+.15*i);
    vec2 q = p + (.26*i-.28)*flow + vec2(cos(phase),sin(phase))*(.19+.035*i);
    float noise = field(1.23*q+vec2(i*2.7,1.2+i),time*.84+i);
    float delta = length(q)-(.49+.41*noise+.05*haze);
    float visibility = 1.-smoothstep(.37, max(.42,edge-.068*i),radius);
    visibility *= 1.-smoothstep(0.,1.04+.67*sin(time+1.57*i),delta);
    float light = (.19+.18*accents.x+.07*accents.z+.05*cos(phase+time))/(1.+14.*abs(delta));
    vec3 pigment = mix(vec3(.0,.58,.70),vec3(.0,.80,.83),i*.5);
    pigment += vec3(.056,.038,-.04)*sin(3.*q.y+phase);
    float density = .82 + .12*haze + .06*noise;
    color = mix(color,pigment*(1.+.13*accents.y)+light,visibility*density);
    color += vec3(.015,.09,.10)*exp(-12.*abs(delta))*visibility;

  }
  float mist = exp(-4.*abs(radius-edge+.18))*(.55+.45*haze);
  color += vec3(.025,.13,.14)*mist;
  return grade(color,p,radius,haze,flow);
}

${sceneShaders}`;

function createRenderer(preview=null) {
  const canvas = preview || document.createElement('canvas');
  canvas.id = "smoke-scene";
  const gl = canvas.getContext('webgl', {alpha:false, antialias:false, depth:false});
  if (!gl) return null;
  const program = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}');
  attach(gl.FRAGMENT_SHADER, mobileBudget ? '#define MOBILE\n'+fragment : fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(program,'p');
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
  const size = gl.getUniformLocation(program,'size');
  const idle=gl.getUniformLocation(program,'idle');
  const tile=gl.getUniformLocation(program,'tile');
  const paletteLocation = gl.getUniformLocation(program,'palette');
  const time = gl.getUniformLocation(program,'time');
  canvas.style.cssText = 'inset:0;width:100%;height:100%;filter:blur(.48vmin);transform:scale(1.03)';
  if(!preview) document.body.append(canvas);
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => preview ? preview.invalidate() : location.reload());
  const art = gl.getUniformLocation(program,'artwork[0]');
  const bands = gl.getUniformLocation(program,'bands');
  const dynamics = gl.getUniformLocation(program,'dynamics');
  const accents = gl.getUniformLocation(program,'accents');
  const mix=gl.getUniformLocation(program,'sceneMix');
  const hasSleeve=gl.getUniformLocation(program,'hasSleeve');
  const sleeve=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,sleeve);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  let lastCover=null,lastBlur=-1;
  return (seconds, audio, preset) => {
    const id=preset?.scene===11?1:preset?.scene;
    const blend=preset?[id,id,1,seconds]:scenes.cycle.mix;
    const pixels=blend[0]===10 || blend[1]===10 ? scenes.texture() : null;
    if(pixels!==lastCover) {
      if(pixels) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      lastCover=pixels;
    }
    const blur=blend[0]===0 ? (blend[1]===0 ? 1 : 1-blend[2]) : blend[1]===0 ? blend[2] : 0;
    const t=preview?null:wallLayout?.frame(innerWidth,innerHeight);
    const radius=t?.blurUnit ? (.0048*blur*t.blurUnit*Math.min(innerWidth/t.w,innerHeight/t.h))+'px'
      : (.48*blur)+'vmin';
    if(!preview && lastBlur!==radius) {
      canvas.style.filter=blur?'blur('+radius+')':'none';
      lastBlur=radius;
    }
    if(!preview && wallLayout?.clock) blend[3]=wallLayout.rotation*(motion.matches?.15:1);
    gl.uniform4fv(mix,blend);
    gl.uniform1f(hasSleeve,pixels?1:0);
    const scale = globalThis.videoTime!==undefined?1:Math.min(.65, 850/Math.max(innerWidth,innerHeight))*(mobileBudget?.scale ?? 1);
    const w = preview?144:Math.max(1,Math.round(innerWidth*scale));
    const h = preview?80:Math.max(1,Math.round(innerHeight*scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0,0,w,h);
    gl.uniform2f(size,w,h);
    const zoom=preview?1:globalThis.cinema?.zoom??1;
    if(t) {
      const unit=Math.min(t.width,t.height)*zoom;
      gl.uniform4f(tile,(2*t.x+t.w-t.width+2*t.dx)/unit,(t.height-2*t.y-t.h-2*t.dy)/unit,
        1.03*t.w/unit,1.03*t.h/unit);
    } else gl.uniform4f(tile,0,0,w/Math.min(w,h)/zoom,h/Math.min(w,h)/zoom);
    // The shader multiplies RGB by (1 - .32 * idle).
    const light=(1-.32*Math.max(wallLayout?.idle||0,rhythm.quiet||0))*(globalThis.cinema?.light??1);
    gl.uniform1f(idle,preview?0:(1-light)/.32);
    gl.uniform1f(time,seconds);
    if(preset) gl.uniform3f(paletteLocation,preset.mode,preset.hue+[0,seconds*.15,seconds*.135,.025,-.49,seconds*.05,0][preset.mode],seconds);
    else gl.uniform3f(paletteLocation,...colorState(),colorTime);
    if(preset?preset.mode===6:coverActive()) gl.uniform3fv(art,coverPalette.rgb);
    gl.uniform4f(bands,...audio.slice(0,4));
    gl.uniform4f(accents,...audio.slice(4),Number(!preview && !motion.matches && !!globalThis.cinema?.camera));
    gl.uniform4f(dynamics,...rhythm.uniforms(motion.matches,preset?preset.pulse/100:modulation.factor('pulse',tuning.pulse)));
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}
