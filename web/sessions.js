// Keep capture IDs separate from media session IDs. Browsers often route
// playback through a child audio process with a different PID.
function playerKey(name) {
  const normalized=(name||'').toLowerCase();
  if(/яндекс[ .-]*музыка/.test(normalized)) return 'yandexmusic';
  const key=normalized.replace(/\.exe$/,'').replace(/[^a-z0-9]/g,'');
  for(const [pattern,label] of [
    [/spotify/,'spotify'], [/yandexmusic/,'yandexmusic'], [/yandexbrowser|^browser$/,'yandexbrowser'],
    [/msedge|microsoftedge/,'edge'], [/chromium/,'chromium'], [/chrome/,'chrome'],
    [/firefox/,'firefox'], [/brave/,'brave'], [/vlc/,'vlc'], [/comapplemusic|^music$/,'music']
  ]) if(pattern.test(key)) return label;
  return key;
}
// Session matching is heuristic. Capture must be stricter: the logical ID
// includes the process generation, and a restart needs a unique replacement.
function resolveCapture(app,sources) {
  const exact=sources.find(s=>s.id===app.id);
  if(exact) return {source:exact};
  const matches=sources.filter(s=>{
    if(app.app && s.app!==app.app) return false;
    if(app.app && !s.matchName) return true;
    return app.name && app.name!=='Приложение' && s.name===app.name;
  });
  return {source:matches.length===1?matches[0]:null,ambiguous:matches.length>1};
}
function matchPlayer(session,source) {
  if(!source) return 0;
  if(session.pid && session.pid===source.pid) return 3;
  if(session.app && source.app && session.app===source.app) return 2;
  const names=[source.name,source.app].map(playerKey).filter(Boolean);
  return [session.player,session.app].some(s=>names.includes(playerKey(s)))?1:0;
}
function chooseSession(sessions,sources,mode,last,preferred,pinned) {
  // An explicit transport selection must never change a manual capture or
  // bind volume to an unrelated audio stream.
  if(pinned) {
    const match=sessions.filter(s=>s.id===pinned);
    if(match.length===1) {
      const result=chooseSession(match,sources,mode==='auto'?'auto':'system',last,preferred);
      if(mode!=='auto') result.capture=mode;
      return result;
    }
  }
  const manual=sources.find(s=>s.id===mode);
  // Paused apps can release their audio stream while keeping the media session.
  // A missing manual stream must never hand its controls to another app.
  if(mode!=='auto' && mode!=='system' && !manual)
    return {session:sessions.find(s=>s.id===last) || null,capture:mode};
  const candidates=[];
  for(const session of sessions) {
    const matches=(manual?[manual]:sources).map(source=>({source,score:matchPlayer(session,source)}))
      .filter(m=>m.score).sort((a,b)=>b.score-a.score);
    if(mode!=='auto' && mode!=='system' && !matches.length) continue;
    // Avoid assigning an arbitrary tab or process when names collide.
    const source=matches.length && matches[0].score!==matches[1]?.score ? matches[0].source : null;
    const rank=(session.playing?100:0)+(session.app===preferred?40:0)+(session.preferred?20:0)
      +(source?8:0)+(session.id===last?4:0)+(session.artist?.length?2:0)+(session.title?1:0);
    candidates.push({session,source,rank});
  }
  candidates.sort((a,b)=>b.rank-a.rank);
  const current=candidates[0];
  return {session:current?.session || null,source:manual || current?.source || null,
    capture:mode==='auto' ? (current?.source?.id || 'system') : mode};
}
function publicTrackLink(raw) {
  if(!raw) return '';
  const spotify=/^spotify:track:([a-zA-Z0-9]+)$/.exec(raw);
  if(spotify) return 'https://open.spotify.com/track/'+spotify[1];
  try {
    const url=new URL(raw);
    if(['http:','https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  return '';
}
