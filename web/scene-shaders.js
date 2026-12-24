// Each scene receives the same aspect-correct coordinates and audio envelope.
// Color grading and the final blend stay outside the individual scene functions.
const sceneShaders=`
uniform float idle;
uniform vec4 tile; // common desktop center and extent, normalized to its short edge
uniform vec4 sceneMix; // outgoing, incoming, eased progress, record rotation
uniform sampler2D sleeve;
uniform float hasSleeve;
const float TAU=6.28318530718;
mat2 turn(float a) {
  float c=cos(a),s=sin(a);
  return mat2(c,s,-s,c);
}
float noiseKey(vec2 v) {
  vec3 h=fract(v.xyx*vec3(.1031,.1030,.0973));
  h+=dot(h,h.yzx+33.33);
  return fract((h.x+h.y)*h.z);
}
float dust(vec2 p,float density) {
  vec2 cell=p*density;
  float id=noiseKey(floor(cell));
  vec2 d=fract(cell)-.22-.56*fract(vec2(id,id*67.));
  return smoothstep(.78,1.,id)*exp(-dot(d,d)*124.)*(.7+.3*sin(time+id*200.));
}
vec3 nebula(vec2 p) {
  vec3 col=vec3(.012,.008,.055);
  float transmission=1.;
#ifdef MOBILE
  const int steps=6;
#else
  const int steps=11;
#endif
  for(int j=0;j<steps;j++) {
    float z=float(j)/float(steps);
    vec2 q=turn(z*.8+.08*time)*p*(1.4-.75*z)+vec2(z*1.3,.11*time);
    float n=field(q,time*.2+z*2.);
    n+=.43*field(q*2.3+n*.52,time*.32-z*3.);
    float density=smoothstep(-.65,.76,n-length(q*vec2(.23,.52))+.48*bands.z);
    float alpha=density*3.5/float(steps);
    vec3 gas=mix(vec3(.17,.24,1.),vec3(1.,.28,.62),smoothstep(-.6,.7,n+z-.5));
    col+=transmission*alpha*gas*(.62+density+.4*accents.z);
    transmission*=1.-alpha;
  }
  return col+dust(p+time*.006,24.)*(.58+accents.x);
}
vec3 studio(vec3 r) {
  float y=r.y+.24*sin(r.x*4.+time*.34)+.18*r.z;
  vec3 c=mix(vec3(.02,.045,.086),vec3(.18,.58,.78),smoothstep(-.55,.5,y));
  c+=vec3(1.,.82,.6)*exp(-8.*abs(y+.24));
  c+=vec3(.73,.96,1.)*smoothstep(.78,.86,abs(r.x))*smoothstep(-.25,.36,r.z);
  return c+smoothstep(.43,.54,y)*(1.-smoothstep(.57,.78,y));
}
vec3 metal(vec2 p) {
  vec2 q=turn(.25*time)*p;
  q+=.15*sin(4.*q.yx+time*.8)+.11*cos(3.*q.xy-time*.54);
  vec2 g=sin(q*3.8+cos(q.yx*4.7-time))+.43*cos(q.yx*6.1+time*.7);
  vec3 n=normalize(vec3(g*(.78+bands.y*.35),.62+.22*sin(3.*q.x)));
  vec3 eye=normalize(vec3(p*.3,-1.));
  vec3 refl=reflect(eye,n),trans=refract(eye,n,.72);
  float fresnel=pow(1.-clamp(dot(-eye,n),0.,1.),3.);
  return mix(studio(trans)*.62,studio(refl),.6+.4*fresnel)+.24*fresnel;
}
vec3 aurora(vec2 p) {
  vec3 col=vec3(.012,.029,.092)+.32*dust(p,18.);
  for(int j=0;j<4;j++) {
    float i=float(j);
    float x=p.x*(1.1+.35*i)+.3*i+time*.16;
    float fold=sin(2.2*x+i)+.39*cos(4.6*x+time*.65);
    float y=p.y+.72-.32*i-.25*fold-.08*bands.z;
    float threads=.76+.24*sin(88.*x+fold*11.+time);
    float intensity=exp(-abs(y)*(y>0.?3.6:22.))*threads;
    col+=mix(vec3(.03,1.,.63),vec3(.38,.19,1.),clamp(.29*i+y,0.,1.))
      *intensity*(.54+.33*accents.y);
  }
  return col;
}
vec3 singularity(vec2 p) {
  p=turn(.24)*p;
  float r=max(.001,length(p));
  float horizon=.29+.045*accents.z;
  vec2 ray=p*(1.-horizon*horizon/(r*r));
  float a=atan(p.y,p.x);
  float disk=length(vec2(ray.x,ray.y*4.6));
  float arc=abs(r-horizon-.085-.042*sin(a));
  vec3 col=vec3(.014,.009,.042)+.41*dust(ray,16.);
  float plasma=.68+.32*sin(36.*disk+5.*a-time*2.+sin(a*7.+time));
  vec3 fire=mix(vec3(1.,.24,.04),vec3(1.,.87,.61),plasma);
  col+=fire*plasma*exp(-1.7*disk)*smoothstep(.12,.33,disk)*2.;
  col+=fire*(.64*exp(-27.*arc)+1.25*exp(-105.*abs(r-horizon)));
  return col*smoothstep(horizon-.016,horizon+.003,r);
}
vec3 ocean(vec2 p) {
  float horizon=.18;
  vec3 sky=mix(vec3(1.,.63,.46),vec3(.046,.13,.37),smoothstep(.1,1.,p.y));
  vec2 sun=p-vec2(.27,.31);
  float altitude=max(0.,p.y-horizon);
  // Thin wind-stretched clouds and a deepening zenith for tall displays.
  sky*=mix(vec3(1.),vec3(.34,.42,.64),smoothstep(.64,2.35,altitude));
  if(altitude>.045) {
    vec2 wind=vec2(p.x*.92-.045*time,altitude*3.4);
    float wisps=field(wind,time*.065);
    wisps+=.46*field(wind*2.43+wisps*.35,time*.12);
#ifndef MOBILE
    wisps+=.19*field(wind*5.9,time*.16);
#endif
    float cloud=smoothstep(.08,.98,wisps)*smoothstep(.045,.36,altitude);
    vec3 tint=mix(vec3(1.,.53,.39),vec3(.34,.44,.72),smoothstep(.12,1.5,altitude));
    sky=mix(sky,tint,cloud*(.28+.09*bands.z));
    sky+=dust(p,14.)*smoothstep(.82,1.67,altitude)*(.45+.32*accents.x);
  }
  sky+=vec3(.95,.85,.52)*exp(-9.*length(sun));
  sky+=vec3(.45,.52,.55)*(1.-smoothstep(.043,.052,length(sun)));
  if(p.y>=horizon) return sky;
  float z=1./max(.04,horizon-p.y);
  vec2 q=vec2(p.x*z,z-time*.6);
  float chop=field(q*1.13,time*.64)+.37*field(q*3.8,time);
  float wave=sin(q.y*7.+chop*(3.+bands.y)+q.x*.4);
  float glint=exp(-abs(p.x-.27+.18*chop)*5.)*pow(max(wave,0.),5.);
  vec3 water=mix(vec3(.002,.075,.13),vec3(.05,.54,.61),.35+.32*chop+.2*wave);
  water+=vec3(1.,.8,.6)*glint*(.95+.6*accents.x);
  return mix(water,sky,smoothstep(.0,1.,exp(-4.*(horizon-p.y))));
}
vec3 plasma(vec2 p) {
  vec3 col=vec3(.022,.003,.072);
  for(int j=0;j<5;j++) {
    float i=float(j);
    vec2 q=turn(i*.72+time*.1)*p;
    float n=field(vec2(q.x*1.4,i*7.),time*1.2);
    float y=q.y-n*(.53+.22*accents.z)-.085*field(vec2(q.x*7.,i),time*1.75);
    vec3 bolt=mix(vec3(.6,.08,1.),vec3(.07,.7,1.),.5+.5*sin(i));
    col+=bolt*(.37*exp(-10.*abs(y))+.8*exp(-110.*abs(y)))/(1.+dot(q,q));
  }
  return col;
}
vec3 particles(vec2 p) {
  vec3 col=vec3(.003,.017,.05);
  for(int j=0;j<6;j++) {
    float z=fract(float(j)/6.+time*.063);
    vec2 q=turn(time*.1+z*1.4)*p*(19.-14.*z);
    q.y+=2.7*sin(.37*q.x+time+z*6.);
    float seed=noiseKey(floor(q));
    vec2 d=fract(q)-.5+.27*sin(vec2(10.,24.)*seed+time);
    float v=dot(d,d);
    float depth=sin(z*3.14159);
    float shell=abs(length(p)-.54-.19*sin(5.*atan(p.y,p.x)+time)-.32*bands.y);
    float beam=exp(-4.2*shell);
    col+=mix(vec3(.02,.75,1.),vec3(1.,.52,.16),seed)*depth*(.08+beam)
      *(.22*exp(-9.*v)+exp(-v*(138.-72.*accents.x)));
  }
  return col;
}
vec3 silk(vec2 p) {
  vec3 col=vec3(.035,.007,.068);
  for(int j=0;j<7;j++) {
    float i=float(j);
    float theta=1.84*p.x+.64*time+i*.47;
    float mid=.48*sin(theta)+.19*cos(2.*theta+time*.25);
    float width=.018+(.21+.08*dynamics.x)*abs(cos(theta+i));
    float y=abs(p.y-mid)/width;
    vec3 thread=mix(vec3(.92,.18,.49),vec3(.21,.39,1.),i/6.);
    float alpha=(1.-smoothstep(.82,1.,y))*(.12+.26*y)+.41*exp(-22.*abs(y-1.));
    col=col*(1.-alpha*.45)+thread*alpha;
  }
  return col;
}
vec3 fractal(vec2 p) {
  vec3 col=vec3(.006,.023,.055);
  float radius=max(.0001,length(p));
  // Log-polar coordinates make successive zoom octaves meet continuously.
  vec2 q=vec2(log2(radius)-time*.24,atan(p.y,p.x)*8./TAU+time*.05);
  q=cos(TAU*q);
  float weight=.33;
  for(int j=0;j<6;j++) {
    q=abs(turn(.59+.1*sin(time*.3))*q)*1.61-vec2(.9,.84);
    float edge=abs(length(q)-.61-.12*bands.x);
    col+=(.56+.44*cos(vec3(0.,2.,4.)+float(j)*.72+time*.19))*weight*exp(-14.*edge);
    weight*=.86;
  }
  return col*smoothstep(.0,.06,radius);
}
vec3 vinyl(vec2 p) {
  float r=length(p);
  vec3 backdrop=vec3(.014,.052,.079)+vec3(.06,.44,.53)*exp(-1.25*r);
  float a=atan(p.y,p.x);
  float groove=.5+.5*sin(r*440.+.48*sin(21.*r));
  float beam=pow(abs(cos(a*2.+.28*sin(time*.7))),12.);
  vec3 disc=vec3(.015,.021,.031)+vec3(.43,.66,.77)*(.07+beam)*(.25+.35*groove);
  disc+=.23*exp(-240.*abs(r-.815));
  vec2 uv=turn(sceneMix.w)*p*vec2(1.,-1.)/.59+.5;
  vec3 label=mix(vec3(.93,.35,.14),vec3(1.,.86,.54),smoothstep(.2,.24,r));
  if(hasSleeve>.5) label=texture2D(sleeve,uv).rgb;
  disc=mix(label,disc,smoothstep(.287,.298,r));
  disc*=smoothstep(.013,.023,r);
  return mix(disc,backdrop,smoothstep(.817,.827,r));
}
vec3 scene(float id,vec2 p) {
  if(id<.5) return smoke(p);
  p/=1.+accents.w*(.074*bands.y+.08*accents.z+.065*dynamics.w);
  // Keep the record label rigid while the surrounding field rolls.
  float deform=id>9.5?smoothstep(.32,.82,length(p)):1.;
  p+=accents.w*deform*(.044*bands.x*sin(4.5*p.yx+time)
     +.035*bands.z*vec2(sin(p.y*3.-time),cos(p.x*4.+time))
     +.055*dynamics.x*sin(p.yx*3.6+time*.8));
  vec3 c;
  if(id<1.5) c=nebula(p);
  else if(id<2.5) c=metal(p);
  else if(id<3.5) c=aurora(p);
  else if(id<4.5) c=singularity(p);
  else if(id<5.5) c=ocean(p);
  else if(id<6.5) c=plasma(p);
  else if(id<7.5) c=particles(p);
  else if(id<8.5) c=silk(p);
  else if(id<9.5) c=fractal(p);
  else c=vinyl(p);
  if(id>9.5 && hasSleeve>.5 && length(p)<.287) return c;
  // With a steady camera, translate the same envelopes into light, not motion.
  c*=1.+(1.-accents.w)*(.12*bands.x+.09*bands.y+.05*bands.z+.08*dynamics.x+.14*accents.z+.08*dynamics.w);
  return grade(max(c,vec3(0.)),p,length(p),.3*sin(p.x+time),p*.2);
}
void main(){
  vec2 p=tile.xy+(2.*gl_FragCoord.xy/size-1.)*tile.zw;
  vec3 rgb;
  if(sceneMix.x!=sceneMix.y) {
    float t=sceneMix.z;
    float bend=accents.w*t*(1.-t)*.44;
    vec2 q=p+bend*sin(p.yx*3.+time);
    rgb=scene(sceneMix.x,q);
    vec3 next=scene(sceneMix.y,q);
    rgb=sqrt(mix(rgb*rgb,next*next,t));
  } else rgb=scene(sceneMix.x,p);
  gl_FragColor=vec4(rgb*(1.-.32*idle),1.);
}
`;
