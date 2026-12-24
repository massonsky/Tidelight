// All timestamps are in milliseconds. Keep the source text out of storage,
// media IPC and wallpaper snapshots.
function parseLrc(source) {
  const lines=[];
  const timestamp=(minutes,seconds,fraction='')=>
    (Number(minutes)*60+Number(seconds))*1000+Number(fraction.padEnd(3,'0'));
  const offset=Number(source.match(/^\s*\[offset:([+-]?\d{1,7})\]/im)?.[1]||0);
  let expanded=0;
  for(const raw of source.split(/\r\n?|\n/)) {
    const line=raw.trim();
    const starts=[];
    const stamp=/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]\s*/y;
    let match,end=0;
    while((match=stamp.exec(line))) {
      starts.push(timestamp(...match.slice(1)));
      end=stamp.lastIndex;
    }
    if(!starts.length) continue;
    const body=line.slice(end);
    expanded+=starts.length*(1+body.length);
    if(expanded>1000000 || lines.length+starts.length>10000 || body.length>4096)
      throw Error('Слишком большой файл LRC');
    const words=[];
    let at=starts[0],cursor=0;
    for(const token of body.matchAll(/<(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?>/g)) {
      if(token.index>cursor) words.push({at,text:body.slice(cursor,token.index)});
      at=Math.max(at,timestamp(...token.slice(1)));
      cursor=token.index+token[0].length;
    }
    if(cursor<body.length) words.push({at,text:body.slice(cursor)});
    else if(cursor) words.push({at,text:''});
    for(const start of starts) {
      lines.push({at:start-offset,words:words.map(w=>({
        at:w.at+start-starts[0]-offset,text:w.text
      }))});
    }
  }
  if(!lines.some(line=>line.words.some(word=>word.text.trim()))) throw Error('В LRC нет строк с таймкодами');
  return lines.sort((a,b)=>a.at-b.at);
}

// Upper bound also handles a backwards seek, blank instrumental cues and
// repeated timestamps without walking the song on every frame.
function cueIndex(cues,position) {
  let lo=0,hi=cues.length;
  while(lo<hi) {
    const mid=(lo+hi)>>1;
    if(cues[mid].at<=position) lo=mid+1;
    else hi=mid;
  }
  return lo-1;
}

// The session query and audio application discovery run concurrently.
// Artwork and slower players may have delayed even the first response.
function sessionStamp(track,received) {
  const age=track?.positionAgeMs;
  return received-(Number.isFinite(age)?Math.max(0,age):0);
}
// The timeline and LRC share an anchor. Stop projecting after two missed
// session scans instead of silently advancing through an unknown track.
const sessionHorizon=3000;
function sessionPosition(track,sampled,now) {
  if(!Number.isFinite(track?.position) || track.position<0) return null;
  const rate=Number.isFinite(track.rate)?track.rate:1;
  const elapsed=track.playing ? Math.max(0,Math.min(now-sampled,sessionHorizon))*rate : 0;
  const ms=Math.max(0,track.position*1000+elapsed);
  return track.duration>0 ? Math.min(ms,track.duration*1000) : ms;
}
function lyricTime(track,sampled,now) {
  const ms=sessionPosition(track,sampled,now);
  if(ms===null) return null;
  return track.duration>0 && ms>=track.duration*1000 ? null : ms;
}
