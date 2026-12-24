// All coordinates here are in the host desktop's coordinate space. Each view
// renders only its tile, even when the virtual desktop is larger than a GPU texture.
function wallTile(displays,index,panorama) {
  const valid=d=>d && [d.x,d.y,d.w,d.h].every(Number.isFinite) && d.w>0 && d.h>0;
  const screen=displays[index];
  if(!valid(screen)) return null;
  const screens=panorama?displays.filter(valid):[screen];
  const left=Math.min(...screens.map(d=>d.x)),top=Math.min(...screens.map(d=>d.y));
  const width=Math.max(...screens.map(d=>d.x+d.w))-left;
  const height=Math.max(...screens.map(d=>d.y+d.h))-top;
  // One blur radius in desktop coordinates. Keep its 3-sigma support
  // inside the 1.5% overscan margin on the smallest monitor.
  const blurUnit=Math.min(...screens.map(d=>Math.min(d.w,d.h)));
  return {x:screen.x-left,y:screen.y-top,w:screen.w,h:screen.h,width,height,blurUnit};
}

function wallScreen(displays,host) {
  if(!host) return 0;
  const named=displays.findIndex(d=>d.name && d.name===host.name);
  if(named>=0 && displays.filter(d=>d.name===host.name).length===1) return named;
  const exact=displays.findIndex(d=>d.x===host.x && d.y===host.y);
  return exact>=0?exact:host.index;
}

function createWallMotion() {
  let x=0,y=0,tx=0,ty=0,quiet=0,idle=0,next=0;
  function point(u,v) {
    tx=Math.min(1,Math.max(-1,2*u-1));
    ty=Math.min(1,Math.max(-1,2*v-1));
  }
  function advance(dt,energy,depth,reduced) {
    quiet=energy<.02?quiet+dt:0;
    idle+=((quiet>2?1:0)-idle)*(1-Math.exp(-dt*(quiet>2?.65:4)));
    const weight=1-Math.exp(-dt*5);
    x+=(tx*depth-x)*weight;
    y+=(ty*depth-y)*weight;
    if(reduced) x=y=0;
  }
  function due(now,covered,battery,reduced) {
    const fps=covered?6:battery||reduced?15:idle>.9?18:30;
    if(now+.75<next && next-now<=1000/fps) return false;
    next=(next && Math.abs(now-next)<1000/fps?next:now)+1000/fps;
    return true;
  }
  return {point,advance,due,get x(){return x;},get y(){return y;},get idle(){return idle;}};
}

function createWallLayout() {
  const movement=createWallMotion();
  let settings={},host=null,tile=null,covered=false,battery=false,blocked=false,locked=false;
  let clock=null;
  // Only normalized visual offsets cross Plasma views. The native desktop
  // obtains coordinates in the frame response, and Android has one surface.
  let channel;
  if(!desktopLabel && !androidWallpaper && typeof BroadcastChannel==='function') {
    try {channel=new BroadcastChannel('tidelight-parallax');} catch {} // opaque local origin
  }
  if(channel) channel.onmessage=({data})=>{
    if(tile && Array.isArray(data) && data.length===2 && data.every(Number.isFinite)) movement.point(...data);
  };
  const nativeIndex=Number(desktopLabel?.split('-')[1]||0);
  const screens=()=>settings.displays||[];
  const index=()=>host?wallScreen(screens(),host):nativeIndex;
  function layout() {
    tile=settings.layout==='span'?wallTile(host?.screens||screens(),host?host.index:index(),true):null;
  }
  function power() {
    const stop=!!locked || (!!blocked && settings.suspend!==false);
    if(window.wallpaperSuspended!==stop) {
      window.wallpaperSuspended=stop;
      if(!stop) window.wallpaperWake?.();
      resume();
    }
  }
  function receive(data) {
    const s=data.scene;
    settings=s.desktop||{};
    layout();
    if(data.power) {
      battery=data.power.battery;
      locked=data.power.locked;
      if(!host) {covered=data.power.covered;blocked=data.power.full;}
      power();
    }
    clock=tile?data.clock:null;
    if(data.pointer) point(...data.pointer);
    const override=settings.layout==='individual'?screens()[index()]?.preset:null;
    return override?{...s,...override,cinematic:false,tuning:Object.fromEntries(['pulse','smooth','speed','sensitivity'].map(k=>[k,override[k]/100]))}:s;
  }
  function point(u,v) {
    if(tile) {
      const p=[(tile.x+u*tile.w)/tile.width,(tile.y+v*tile.h)/tile.height];
      movement.point(...p);
      if(channel && settings.depth!==0 && !motion.matches) channel?.postMessage(p);
    }
    else movement.point(u,v);
  }
  function advance(dt,energy,reduced) {
    movement.advance(dt,energy,(settings.depth??35)/100,reduced);
  }
  function clockDelay() {return Math.min(.25,Math.max(0,(Date.now()-clock.at)/1000));}
  function sync(reduced) {
    if(!clock) return;
    const ahead=clockDelay();
    const factor=reduced?.2:1;
    elapsed=(clock.seconds+clock.speed*ahead)*factor;
    colorTime=(clock.color+clock.colorRate*ahead)*factor;
    beat=targetBeat=clock.turn;
    if(clock.cue) globalThis.cinema?.follow(clock.cue,ahead,reduced);
  }
  function frame(w,h) {
    const t=tile||{x:0,y:0,w,h,width:w,height:h};
    const unit=Math.min(t.width,t.height);
    return {...t,dx:movement.x*unit*.035,dy:movement.y*unit*.035};
  }
  if(wallpaperView && !islandsView) {
    window.wallpaperHost=(info,full,occluded)=>{
      const changed=JSON.stringify(host)!==JSON.stringify(info);
      host=info;
      blocked=full;
      covered=occluded;
      layout();
      power();
      if(changed) window.invalidateWallpaper?.();
    };
    window.wallpaperPoint=point;
  }
  return {receive,advance,frame,point,sync,get clock(){return clock;},
    get spin(){return clock.angle+clock.angular*clockDelay();},
    get rotation(){return clock.record+clock.rpm*clockDelay();},
    get idle(){return movement.idle;},get covered(){return covered;},
    get conserve(){return settings.eco!==false && battery;},
    due:(now,reduced)=>movement.due(now,covered,settings.eco!==false && battery,reduced)};
}
const wallLayout=wallpaperView&&!islandsView&&!videoView?createWallLayout():null;
