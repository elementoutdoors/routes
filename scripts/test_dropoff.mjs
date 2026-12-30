// Rides made-up trips through the real app in a phone-sized browser and checks the drop-off ticks (30/12/2026).
// The page and route come from the live site, with this folder's app.js in place; ticks go to a stand-in counter, never the real one.
// Usage: [ONLY=part of a trip's name] node scripts/test_dropoff.mjs <route key of an up and back ride> [ticks.json]
import fs from 'fs';
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const key = process.argv[2], base = 'https://elementoutdoors.github.io/routes/';
const app = fs.readFileSync(new URL('../site/app.js', import.meta.url), 'utf8').replaceAll('__COUNT_URL__', 'https://counter.test/exec').replaceAll('__BUILD__', 'test');
const proxy = process.env.HTTPS_PROXY;
const b = await chromium.launch({ proxy: proxy ? { server: proxy } : undefined, args: ['--ignore-certificate-errors'] });
const INIT = `(()=>{ const N=Date.now.bind(Date); window.__skew=+(localStorage.getItem('t.skew')||0); Date.now=()=>N()+window.__skew;
 window.__skip=(ms)=>{window.__skew+=ms;localStorage.setItem('t.skew',window.__skew)};
 let cb=null; Object.defineProperty(navigator,'geolocation',{value:{watchPosition:(f)=>{cb=f;return 1},clearWatch:()=>{cb=null},getCurrentPosition:()=>{}}});
 window.__fix=(la,ln)=>cb&&cb({coords:{latitude:la,longitude:ln,accuracy:8,heading:null,speed:5}});
 let vis='visible'; Object.defineProperty(document,'visibilityState',{get:()=>vis}); Object.defineProperty(document,'hidden',{get:()=>vis==='hidden'});
 window.__vis=(v)=>{vis=v;document.dispatchEvent(new Event('visibilitychange'))};
 Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak(){},cancel(){},getVoices(){return[]}}});
 localStorage.setItem('rg.welcomed','1');localStorage.setItem('rg.noticeWaited','1'); })()`;
const all = [], trips = []; let failed = 0;
async function trip(name, want, fn, hash = '') {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  const ticks = [], errs = []; let down = false;
  await ctx.route(/script\.google/, (r) => r.abort());
  await ctx.route(/app\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: app }));
  await ctx.route('https://counter.test/**', (r) => { if (down) return r.abort(); JSON.parse(r.request().postData()).forEach((t) => ticks.push(t)); return r.fulfill({ body: '"ok"' }); });
  await ctx.addInitScript(INIT);
  let page;
  const h = {
    ticks, down: (v) => { down = v; },
    open: async () => { page = await ctx.newPage(); h.page = page; page.on('pageerror', (e) => errs.push(String(e))); await page.goto(base + hash + '#' + key); await page.waitForSelector('body.view-route', { timeout: 30000 }); page.setDefaultTimeout(15000);
      // the opening screen, the notice and the Do Good card, in whatever order they come
      for (let quiet = 0; quiet < 4;) { await page.waitForTimeout(400); const did = await page.evaluate(() => { const v = (e) => e && !e.hidden && e.getClientRects().length; const i = document.getElementById('intro'); if (v(i) && !i.classList.contains('gone')) { i.click(); return true; } const n = document.querySelector('.notice-ok'); if (v(n)) { n.click(); return true; } const s = document.getElementById('sheet'); if (v(s)) { document.getElementById('sheet-close').click(); return true; } return false; }); quiet = did ? 0 : quiet + 1; }
      h.T = h.T || await page.evaluate((k) => fetch('r/' + k + '.json').then((r) => r.json()).then((r) => ({ ...r.track, dist: r.distance, slug: r.slug })), key); },
    start: async () => { await page.click('#start-btn'); for (const s of ['text=I understand', '.lock-ok']) { await page.waitForTimeout(500); if (await page.isVisible(s)) await page.click(s).catch(() => {}); } },
    // ride from one share of the route to another, a reading each 60 m, 12 seconds apart
    ride: (from, to) => page.evaluate(async ({ T, from, to }) => { const at = (d) => { let i = T.d.findIndex((x) => x >= d); if (i < 1) i = i < 0 ? T.d.length - 1 : 1; const f = Math.min(1, Math.max(0, (d - T.d[i - 1]) / ((T.d[i] - T.d[i - 1]) || 1))); return [T.lat[i - 1] + f * (T.lat[i] - T.lat[i - 1]), T.lng[i - 1] + f * (T.lng[i] - T.lng[i - 1])]; };
      const D = T.dist, dir = to >= from ? 1 : -1; for (let d = from * D; dir * (to * D - d) > 0; d += dir * 60) { __skip(12000); __fix(...at(d)); const s = document.querySelector('#sheet'); if (s && !s.hidden && d < D * 0.9) document.querySelector('#sheet-close').click(); await 0; } __skip(12000); __fix(...at(to * D)); }, { T: h.T, from, to }),
    hide: () => page.evaluate(() => __vis('hidden')), show: () => page.evaluate(() => __vis('visible')), skip: (min) => page.evaluate((m) => __skip(m * 60000), min),
    end: async () => { await page.mouse.click(195, 420); await page.waitForTimeout(400);   /* battery saver may be on */ if (await page.isVisible('#sheet-close')) await page.click('#sheet-close').catch(() => {}); await page.click('#end-btn'); await page.waitForTimeout(400); await page.click('#sheet .btn.primary'); },
    close: async () => { await page.close({ runBeforeUnload: false }); }, wait: (ms) => page.waitForTimeout(ms)
  };
  await h.open(); await fn(h); await h.wait(700);
  const got = ticks.map((t) => t.e + (/^[lk]/.test(t.id) ? t.id.split('-')[1] : '')).filter((e) => e !== 'open').join(' ');
  const ids = new Set(ticks.filter((t) => t.e !== 'open').map((t) => t.id.slice(1).split('-')[0]));
  const extra = ticks.some((t) => Object.keys(t).sort().join() !== 'd,e,id,s');
  const ok = got === want && ids.size <= 1 && !extra && !errs.length; if (!ok) failed++;
  console.log((ok ? 'ok    ' : 'FAILED') + ' ' + name + '\n         ' + (got || '(nothing)') + (ok ? '' : '\n   want: ' + want + '  rides: ' + ids.size + ' ' + errs.join(' | ')));
  all.push(...ticks); await ctx.close();
}
trips.push(() => trip('whole ride', 'start track pass25 pass50 pass75 finish', async (h) => { await h.start(); await h.ride(0, 1); }));
trips.push(() => trip('phone locked twice, never back the second time', 'start track pass25 leave1 back1 leave2', async (h) => { await h.start(); await h.ride(0, 0.4); await h.hide(); await h.skip(3); await h.show(); await h.ride(0.4, 0.45); await h.hide(); }));
trips.push(() => trip('locked from 20% to 60%', 'start track leave1 back1 pass25 pass50', async (h) => { await h.start(); await h.ride(0, 0.2); await h.hide(); await h.skip(60); await h.show(); await h.ride(0.6, 0.65); }));
trips.push(() => trip('app closed at 20%, carried on at 60%', 'start track leave1 back1 pass25 pass50', async (h) => { await h.start(); await h.ride(0, 0.2); await h.hide(); await h.close(); await h.open(); await h.skip(60); await h.start(); await h.ride(0.6, 0.65); }));
trips.push(() => trip('two hour stop at 15%, then ended', 'start track leave1 back1 end', async (h) => { await h.start(); await h.ride(0, 0.15); await h.hide(); await h.skip(120); await h.show(); await h.ride(0.15, 0.17); await h.end(); }));
trips.push(() => trip('turned back at 30%', 'start track pass25 end', async (h) => { await h.start(); await h.ride(0, 0.3); await h.ride(0.3, 0.06); await h.end(); }));
trips.push(() => trip('no signal the whole way, back in signal at the end', 'start track pass25 leave1 back1 pass50 pass75 finish', async (h) => { h.down(true); await h.start(); await h.ride(0, 0.3); await h.hide(); await h.show(); await h.ride(0.3, 1); await h.wait(500); h.down(false); await h.page.evaluate(() => window.dispatchEvent(new Event('online'))); }));
trips.push(() => trip('left before riding 50 m', '', async (h) => { await h.start(); await h.ride(0, 0.001); await h.hide(); await h.show(); }));
trips.push(() => trip('left after the finish', 'start track pass25 pass50 pass75 finish', async (h) => { await h.start(); await h.ride(0, 1); await h.hide(); await h.show(); }));
trips.push(() => trip('250 waiting ticks: leave and back dropped first', 'start track pass25', async (h) => {
  await h.page.evaluate(() => { const q = []; for (let i = 0; i < 250; i++) q.push({ s: 'x', e: i % 2 ? 'back' : 'leave', d: '2026-12-30', id: (i % 2 ? 'k' : 'l') + 'seedseed-' + i }); q.unshift({ s: 'x', e: 'finish', d: '2026-12-30', id: 'fseedseed' }); localStorage.setItem('rg.countq', JSON.stringify(q)); });
  h.down(true); await h.start(); await h.ride(0, 0.3); await h.wait(300);
  const q = await h.page.evaluate(() => JSON.parse(localStorage.getItem('rg.countq'))); if (q.length > 200 || !q.some((t) => t.id === 'fseedseed')) { failed++; console.log('FAILED queue', q.length); }
  await h.page.evaluate(() => localStorage.setItem('rg.countq', JSON.stringify(JSON.parse(localStorage.getItem('rg.countq')).filter((t) => t.s !== 'x')))); h.down(false); await h.page.evaluate(() => window.dispatchEvent(new Event('online'))); }));
trips.push(() => trip('staff check link', '', async (h) => { await h.hide(); await h.show(); }, '?check'));
// four at a time
await Promise.all([0, 1, 2, 3].map(async () => { while (trips.length) await trips.shift()(); }));
await b.close();
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(all));
console.log(failed ? failed + ' failed' : 'all trips passed'); process.exit(failed ? 1 : 0);
