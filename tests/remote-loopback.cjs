// The Rust test owns a short-lived listener on IPv4 loopback. Run the
// served controller with a mock DOM and real HTTP, without a WebView.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {once}=require('node:events');
const origin=process.argv[2];
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const watchdog=setTimeout(()=>process.exit(1),15000);
async function exercise(){
  const page=await fetch(origin,{redirect:'error'});
  assert.equal(page.status,200);
  const html=await page.text();
  const nodes={},requests=[];
  const get=id=>nodes[id]??={add(){}};
  const keys=[...html.matchAll(/data-act="([^"]+)"/g)].map(m=>({dataset:{act:m[1]}}));
  const play=keys.find(button=>button.dataset.act==='media:play');
  const timers=new Map();
  const advance=delay=>{
    const [[fn,ms]]=timers;
    assert.equal(ms,delay);
    timers.delete(fn);
    return fn();
  };
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],{
    document:{getElementById:get,querySelectorAll:()=>keys},Option:function(){},
    crypto,AbortController,
    setTimeout(fn,delay){timers.set(fn,delay);return fn;},
    clearTimeout(fn){timers.delete(fn);},
    async fetch(path,options) {
      requests.push(path);
      const reply=await fetch(origin+path,{...options,headers:{...options.headers,Origin:origin}});
      assert.equal(reply.status,200);
      if(path.startsWith('/control/')) {
        // The server dispatched the action. Only its response is lost.
        await reply.arrayBuffer();
        throw Error('Response lost');
      }
      return reply;
    }
  });
  await get('pair').onclick();
  assert.match(get('code').textContent,/^\d{6}$/);
  const approval=once(process.stdin,'data');
  process.stdout.write(get('code').textContent+'\n');
  assert.equal(String((await approval)[0]).trim(),'approved');
  await advance(900);
  assert.equal(get('controls').hidden,false);
  await play.onclick();
  assert.equal(get('controls').hidden,true);
  await advance(1000);
  assert.equal(get('controls').hidden,false);
  await get('stop').onclick();
  assert.equal(get('stop').hidden,true);
  assert.equal(timers.size,0);
  assert.deepEqual(requests,['/pair','/status','/control/media:play@42','/status','/stop']);
}
exercise().then(()=>clearTimeout(watchdog)).catch(error=>{console.error(error);process.exit(1);});
