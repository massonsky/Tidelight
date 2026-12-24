// Exclude process IDs, session tokens, links and artwork from persistent keys.
function songIdentity(song,includeAlbum=true) {
  const clean=value=>(Array.isArray(value)?value.join(', '):typeof value==='string'?value:'')
    .normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
  const parts=[song?.title,song?.artist,includeAlbum?song?.album:null].map(clean);
  if(!parts[0] || !parts[1] || parts.some(s=>s.length>512 || /:\/\//.test(s))) return '';
  return JSON.stringify(parts);
}

// Playback boundaries need more detail than the portable scene-memory key.
// Keep identifiers in memory, scoped to one player. A tag arriving late or
// disappearing for a poll provides no evidence of a new recording.
function createPlaybackTracker() {
  let previous=null,revision=0;
  const identifier=value=>{
    if(Number.isSafeInteger(value) && value>0) return String(value);
    if(typeof value!=='string') return '';
    const id=value.trim();
    return !id || id.length>2048 || ['0','/','/org/mpris/MediaPlayer2/TrackList/NoTrack'].includes(id)?'':id;
  };
  return session=>{
    if(!session) return {changed:false,key:''};
    const song=songIdentity(session,false);
    const m=session.metadata??{};
    const player=JSON.stringify([session.app,session.id]);
    const native=[session.recordingId,m['mpris:trackid'],m.persistentID,m.id,m.contentItemIdentifier];
    const ids=[...native,m.discNumber,m.trackNumber,m['xesam:trackNumber']].map(identifier);
    // An incomplete title/artist pair must not erase the last known song.
    if(!song && !ids.some(Boolean)) return {changed:false,key:''};
    const samePlayer=previous?.player===player;
    const renamed=!!(song && previous?.song && song!==previous.song);
    let changed=renamed;
    if(samePlayer && !renamed) {
      // Prefer a stable native ID over corrections to the track number.
      const shared=ids.findIndex((value,i)=>value && previous.ids[i]);
      if(shared!==-1 && shared<native.length) changed=ids[shared]!==previous.ids[shared];
      else changed=ids.some((value,i)=>value && previous.ids[i] && value!==previous.ids[i]);
    }
    if(changed || !samePlayer) revision++;
    else for(let i=0;i<ids.length;i++) ids[i] ||= previous.ids[i];
    previous={player,ids,song:song||(!changed && samePlayer?previous.song:'')};
    return {changed,key:String(revision)};
  };
}

function createTrackMemory(storage) {
  const name='tidelight.song-scenes.v1';
  let items=new Map();
  try {
    const entries=JSON.parse(storage.getItem(name));
    if(Array.isArray(entries)) for(const [key,value] of entries.slice(-128)) {
      if(typeof key!=='string' || key.length>4096 || typeof value?.cinematic!=='boolean') continue;
      try {
        const preset=parseSceneFile(JSON.stringify({format:'tidelight',version:1,preset:value.preset}));
        items.set(key,{preset,cinematic:value.cinematic});
      } catch {} // Preserve other songs if one entry is damaged.
    }
  } catch {}
  function commit(next) {
    storage.setItem(name,JSON.stringify([...next]));
    items=next;
  }
  function put(key,value,provisional) {
    if(!key) return;
    const next=new Map(items);
    if(provisional) next.delete(provisional);
    next.delete(key);
    if(value) next.set(key,JSON.parse(JSON.stringify(value)));
    if(next.size>128) next.delete(next.keys().next().value);
    commit(next);
  }
  return {put,get:key=>items.get(key),clear:()=>commit(new Map()),get size(){return items.size;}};
}

// All automatic changes share one guard. Switching palette may synchronously
// dispatch covermode and ask for the same track again.
function createRecall(memory,read,restore,rule,status) {
  let key='',baseline='',busy=false,enabled=false,edited=false,waiting=false;
  let pending=null,timer,recording='',manual=null,provisional='';
  function commitPending() {
    clearTimeout(timer);
    if(!pending) return;
    const entry=pending;
    pending=null;
    try {memory.put(entry.key,entry.value,entry.provisional);}
    catch {return 'Не удалось сохранить настройки трека';}
  }
  function flush() {
    if(pending) status(commitPending());
  }
  function edit(force=false) {
    if(!recording || busy || (force && (!enabled || !key))) return;
    const value=read(),json=JSON.stringify(value);
    if(!force && json===baseline) return;
    baseline=json;
    edited=true;
    if(!enabled || !key) return;
    manual=JSON.parse(json);
    pending={key,value:manual};
    clearTimeout(timer);
    if(force) flush();
    else timer=setTimeout(flush,350);
  }
  function track(song,extra,playbackId,editing) {
    if(busy) return;
    let next=songIdentity(song);
    const same=!!playbackId && recording===playbackId;
    const generic=songIdentity(song,false);
    // Keep the most complete identity if a player temporarily omits its album.
    if(same && key && generic && next===generic) next=key;
    if(recording!==playbackId || next!==key) {
      const carry=same && edited;
      if(carry && manual && next && enabled) {
        // Replace an unsaved debounce or promote our own provisional entry in
        // one storage write. Never delete a pre-existing albumless preset.
        pending={key:next,value:manual,provisional};
      }
      const error=commitPending();
      // Two recordings may share a portable scene key. Keep the already
      // restored scene while allowing the next recording's rules to run.
      waiting ||= next!==key;
      key=next;
      recording=playbackId;
      provisional=key && key===generic && !memory.get(key)?key:'';
      edited=carry;
      if(!carry) manual=null;
      baseline=JSON.stringify(read());
      status(error);
    }
    if(editing || edited) return;
    const item=enabled && memory.get(key);
    if(item && !waiting) return;
    busy=true;
    try {
      if(item) restore(item);
      else if(rule(song,extra,playbackId)) waiting=true;
      if(waiting) baseline=JSON.stringify(read());
      waiting=false;
    } finally {busy=false;}
  }
  function enable(value) {
    const error=commitPending();
    enabled=value;
    manual=null;
    waiting=true;
    edited=false;
    baseline=JSON.stringify(read());
    status(error);
  }
  function forget(all=false) {
    clearTimeout(timer);
    pending=null;
    try {
      if(all) memory.clear();
      else memory.put(key,null);
      edited=true;
      manual=null;
      status();
    } catch {status('Не удалось удалить настройки трека');}
  }
  return {edit,track,enable,forget,flush,get key(){return key;}};
}
