// JavaScript for Automation, evaluated by macOS osascript.
function run(args) {
  if (args.length) {
    const [name,action,position,expected]=args;
    const app=Application(name);
    if(!app.running() || JSON.stringify(app.currentTrack.id())!==expected) throw Error('Track changed');
    switch(action) {
      case 'favorite': {
        if(name!=='Music' || expected==='null') throw Error('Unsupported command');
        const track=app.currentTrack;
        for(const field of ['favorited','loved']) {
          let state;
          try {state=track[field]();} catch (_) {continue;}
          if(typeof state==='boolean') {
            if(JSON.stringify(track.id())!==expected) throw Error('Track changed');
            track[field]=!state;
            return;
          }
        }
        throw Error('No favorite action');
      }
      case 'play': app.play(); break;
      case 'pause': app.pause(); break;
      case 'previous': app.previousTrack(); break;
      case 'next': app.nextTrack(); break;
      case 'seek': app.playerPosition=Number(position); break;
      default: throw Error('Unsupported command');
    }
    return;
  }
  const rows = [];
  let denied = false;
  for (const name of ['Music', 'Spotify']) {
    let app;
    try { app = Application(name); if (!app.running()) continue; } catch (_) { continue; }
    try {
      const state = app.playerState();
      if (state === 'stopped') continue;
      const track = app.currentTrack;
      const get = key => { try { return track[key](); } catch (_) { return null; } };
      const metadata = {};
      for (const key of ['id','albumArtist','trackNumber','discNumber','genre','year','composer',
        'duration','bitRate','sampleRate','spotifyUrl','artworkUrl','persistentID','popularity']) {
        metadata[key] = get(key);
      }
      const favorite=name==='Music' && metadata.id!=null ? ['favorited','loved'].map(get).find(v=>typeof v==='boolean') : null;
      const position=app.playerPosition(), sampled=Date.now();
      rows.push({favorite,controls:{favorite:typeof favorite==='boolean',play:true,pause:true,next:true,previous:true,seek:true},id:name,app:name,player:name,playing:state==='playing',title:get('name'),artist:get('artist'),
        album:get('album'),duration:metadata.duration/(name==='Spotify'?1000:1),position,sampled,
        url:metadata.spotifyUrl || get('address'),art:metadata.artworkUrl,metadata});
    } catch (_) { denied = true; }
  }
  if (denied && !rows.length) throw Error('Player automation unavailable');
  const now=Date.now();
  for(const row of rows) {
    row.positionAgeMs=Math.max(0,now-row.sampled);
    delete row.sampled;
  }
  return JSON.stringify(rows);
}
