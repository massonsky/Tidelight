// Sample delivered frames, including GPU stalls. Preserve the fractional
// deadline on high-refresh displays instead of rounding to whole vsyncs.
function createFrameBudget(wallpaper) {
  const rates = wallpaper ? [30,24,20] : [60,40,30];
  let tier=0, floor=0, deadline=0, start=null, frames=0, stable=0;
  function reset() {
    deadline=frames=stable=0;
    start=null;
  }
  function due(now, conserve) {
    const minimum=conserve ? 2 : 0;
    if (floor!==minimum) {
      floor=minimum;
      reset();
    }
    if (now+.75<deadline) return false;
    if (start===null) start=now;
    else {
      frames++;
      const duration=now-start;
      if (duration>=2000) {
        const delivery=frames*1000/(rates[Math.max(tier,floor)]*duration);
        if (!floor && delivery<.85) tier=Math.min(2,tier+1);
        stable=!floor && delivery>.96 ? stable+1 : 0;
        if (stable>=4) {
          tier=Math.max(0,tier-1);
          stable=0;
        }
        frames=0;
        start=now;
      }
    }
    const interval=1000/rates[Math.max(tier,floor)];
    deadline=(deadline && now-deadline<interval ? deadline : now)+interval;
    return true;
  }
  return {due,reset,get scale() {
    return (wallpaper ? .85 : 1)*[1,.83,.68][Math.max(tier,floor)];
  }};
}
const touchApp = !!window.tidelightAndroid;
const mobileBudget = touchApp || androidWallpaper ? createFrameBudget(androidWallpaper) : null;
