// Route health check, run weekly by the Element Outdoors drift check.
// Reads the live health.json, then checks that the site was rebuilt recently, every route opens,
// every stop and offer link still works, every photo loads, and nothing is untranslated.
// Prints a JSON report. Exit code 0 = all good, 1 = something needs attention.
// Version 7 (11/10/2026): also checks stories-voice.json (every full story published for the EO Crew staff app, with its recordings loading).
// Version 8 (11/10/2026): the Story Library (library/) is the master. Every live blog section or pin that differs from it is listed in "push" (from scripts/library.mjs plan) for the run to put back; house rule findings in the library are listed in "houseRules" for Ben.
// Version 6 (11/10/2026): also checks the places record (health.json "places"): every blog section and stop summary that differs from the agreed text, with before and after in "placeChanges" for the weekly check to decide; a story whose blog change is waiting on Ben is a note, not an issue.
// Version 5 (11/10/2026): also checks the full stories (every linked place has one, none out of step with its blog section, the blogs can be read) and listen.html.
// Version 4 (10/10/2026): also checks the natural voice (recording running, inside the monthly cap, recordings load). v3: every typed route code. v2: real browser user agent, redirects to another page count as broken, 403 noted not failed.
// Version 9 (17/10/2026): also checks the ride counter is built into the app and answering.
// Version 10 (18/10/2026): also checks the build could open the Ride Desk's sealed staff section and published desk.json. The
// Ride Desk's own checks (empty fields, no photo, new rides left hidden, desk data the build did not publish) need the page's
// data and run as `node scripts/ride-desk.mjs check <db dir>` (Drift Check Register, Ride Guide routes tab).
// Version 11 (19/10/2026): the Ride Guide manual in EO Crew (EO-HI-10; one document since 20/10/2026). Their pictures retake themselves, so
// this checks the screenshots are fresh and that the code still matches what the words were written against
// (scripts/manual_facts.mjs); "manual" in the output lists what changed and the EO Crew sections to rewrite.
// Version 12 (13/11/2026): the screenshots must also still be being retaken. The build's screenshot step failed for a day
// (GitHub's runner moved to a Python the pinned Playwright cannot install on) and nothing said so, because a failure keeps
// the last set. The build now publishes staff-screens.json (when the set was taken); older than SCREENS_MAX_DAYS is an issue.
// Usage: node scripts/check.mjs [siteBase]   (route links are read from qr/links.json when present)
import fs from 'node:fs';
import { loadLibrary, plan as libraryPlan } from './library.mjs';
import { fileURLToPath } from 'node:url';
import { loadDesk } from './ride-desk.mjs';
import { execFileSync } from 'node:child_process';

const BASE = (process.argv[2] || 'https://elementoutdoors.github.io/routes/').replace(/\/?$/, '/');
const issues = [], notes = [];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';
const norm = u => { const x = new URL(u); return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase(); };
// status code, plus where the link really lands (a page that now redirects somewhere else is a dead link)
async function status(url, method = 'HEAD') {
  try {
    let r = await fetch(url, { method, redirect: 'follow', headers: { 'User-Agent': UA } });
    if ((r.status === 405 || r.status === 403 || r.status === 404) && method === 'HEAD') r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA } });
    return { code: r.status, moved: r.url && norm(r.url) !== norm(url) ? r.url : null };
  } catch (e) { return { code: 0, moved: null }; }
}

const res = await fetch(BASE + 'health.json', { cache: 'no-store' });
if (!res.ok) { console.log(JSON.stringify({ ok: false, issues: ['health.json not reachable: ' + res.status] })); process.exit(1); }
const h = await res.json();

const ageH = (Date.now() - new Date(h.built).getTime()) / 3600000;
if (ageH > 50) issues.push(`site last rebuilt ${Math.round(ageH)} hours ago (nightly rebuild may be failing)`);
h.problems.forEach(p => issues.push(p));
h.routes.forEach(r => r.warnings.filter(w => /from the route/.test(w)).forEach(w => notes.push(`${r.slug}: ${w}`)));
Object.entries(h.untranslatedTotal || {}).forEach(([l, n]) => { if (n) issues.push(`${n} strings not yet translated into ${l}`); });
(h.cueWording || []).forEach(c => issues.push(`direction still reads like cue sheet shorthand, add a rule or fix in config/cue-wording.json: "${c}"`));
// Version 9 (16/10/2026): direction check. Every flagged direction (away from the turn, a repeat, or bare) that Ben has not
// ruled on goes to the Directions Review page as a card; "bare" ones only where a named road or path is there (the run
// looks it up). Rulings he has made but Claude has not applied yet are listed as issues.
const dirs = h.directions || [];
const unruled = dirs.filter(x => !x.ruled);
if (unruled.length) notes.push(`directions: ${unruled.length} flagged directions without a ruling (${['offTurn', 'noTurn', 'repeat', 'bare'].map(k => `${unruled.filter(x => x.issue === k).length} ${k}`).join(', ')}); add cards to the Directions Review page, https://claude.ai/artifact/N62KfoVeKyuq4DLfZ114qw (cards collection; a map picture per card uploaded as an asset; bare ones only where a named road or path is there and it differs from the road before the turn), and apply Ben's rulings from its rulings collection: move, reword or remove in Ride with GPS through Ben's session, republish the Experiences, record keep rulings in config/direction-rulings.json, then set applied on the card`);
dirs.filter(x => x.ruled && x.ruled !== 'keep').forEach(x => issues.push(`direction ruled "${x.ruled}" but not applied yet: ${x.slug} at ${x.d} m, "${x.n}"`));
const directionFlags = unruled;

// Version 12 (13/11/2026): public toilet icons. The 3am build refreshes config/toilets.json from the base map tiles
// flag it if that has stopped (file over 60 days old) or a live ride shows none at all.
const tl = h.toilets;
if (!tl || !tl.inArea) issues.push('toilets: no public toilets in the build (config/toilets.json missing or empty); run node scripts/toilets.mjs and push');
else {
  const tAge = (Date.now() - new Date(tl.fetched).getTime()) / 86400000;
  if (tAge > 60) issues.push(`toilets: config/toilets.json last refreshed ${Math.round(tAge)} days ago (the 3am "Refresh public toilets" step may be failing); run node scripts/toilets.mjs and push`);
  const none = h.routes.filter(r => r.ok && r.toilets === 0).map(r => r.slug);
  if (none.length) notes.push(`toilets: no public toilet within ${tl.nearMetres} m of ${none.join(', ')}`);
}

// natural voice: the build records new lines each night; check it is running, inside its cap, and the recordings load
const v = h.voice;
if (!v) issues.push('natural voice: no voice report in health.json (voice step not running)');
else {
  if ((v.notes || []).some(n => /GOOGLE_TTS_KEY not set/.test(n))) issues.push('natural voice: the Google key is missing from the build (GitHub secret GOOGLE_TTS_KEY)');
  if (v.charsThisMonth > v.cap) issues.push(`natural voice: ${v.charsThisMonth} characters used this month, over the ${v.cap} cap`);
  if (v.credit && v.credit.usedUsd > v.credit.usd + 1) issues.push(`natural voice: about US$${v.credit.usedUsd} of Google Cloud credit used, over the US$${v.credit.usd} allowance`);
  if (v.waiting) notes.push(`natural voice: ${v.waiting} of ${v.lines} lines still to record (phone voice covers them until then)`);
  if (v.failed) notes.push(`natural voice: ${v.failed} recordings failed in the last build`);
  try {
    const m = await (await fetch(BASE + 'voice.json', { cache: 'no-store' })).json();
    for (const [l, x] of Object.entries(m)) {
      if (l.startsWith('_')) continue;   // _say: speech rules, not recordings
      const sample = (x.pre || x.h || [])[0];
      if (!sample) { notes.push(`natural voice: no recordings yet for ${l}`); continue; }
      const s = await status(`${BASE}v/${x.tag}/${sample}.mp3`, 'GET');
      if (s.code !== 200) issues.push(`natural voice: ${l} recordings not loading (${s.code})`);
    }
  } catch (e) { issues.push('natural voice: voice.json not reachable'); }
}

// full stories: every stop linked to a blog place has a story, and each story still matches its blog section
const st = h.stories;
if (!st) issues.push('full stories: no stories report in health.json');
else {
  (st.missing || []).forEach(k => issues.push(`full stories: no story for ${k} (write one in its library entry, see config/STORY_BRIEF.md)`));
  (st.stale || []).forEach(k => notes.push(`full stories: live blog section ${k} differs from the library (put back by the push step)`));
  (st.unchecked || []).forEach(k => issues.push(`full stories: ${k} has no blog fingerprint (the library entry has a story but no blog section for that brand)`));
  (st.noSection || []).forEach(k => issues.push(`full stories: a stop links to ${k} but the blog has no such section`));
  (st.unread || []).forEach(k => notes.push(`full stories: could not read blog (${k})`));
}
// stories-voice.json: every full story (linked to a ride or not) with its recordings, read by the EO Crew staff app (Know Noosa)
try {
  const sv = await (await fetch(BASE + 'stories-voice.json', { cache: 'no-store' })).json();
  const all = Object.entries(sv.stories || {});
  if (!all.length) issues.push('stories-voice.json: no stories published');
  const waitingParas = all.reduce((n, [, x]) => n + (x.paras || []).filter(p => !p.a).length, 0);
  if (waitingParas) notes.push(`stories-voice.json: ${waitingParas} story paragraphs still to record (EO Crew uses the phone voice until then)`);
  const sample = all.flatMap(([, x]) => x.paras || []).find(p => p.a);
  if (sample) { const s = await status(BASE + sample.a, 'GET'); if (s.code !== 200) issues.push(`stories-voice.json: story recordings not loading (${s.code})`); }
} catch (e) { issues.push('stories-voice.json not reachable (EO Crew Know Noosa reads it)'); }
// Story Library: the live blogs and Ride with GPS pins must say what the library says (library/README.md).
const placeChanges = [];   // kept for older runbooks; the push list replaces it
let push = { blog: [], pins: [], notInLibrary: [], gone: [] }, houseRules = [];
const pl = h.places;
if (!pl) issues.push('story library: no places report in health.json');
else {
  try {
    push = libraryPlan(loadLibrary(), pl, loadDesk(fileURLToPath(new URL('..', import.meta.url))).entries);
    push.blog.forEach(b => issues.push(`story library: ${b.brand} blog section ${b.key} differs from the library, push it (scripts/push/blog.js)`));
    push.pins.forEach(p => issues.push(`story library: ${p.brand} pin "${p.name}" differs from the library, push it (scripts/push/pins.js)`));
    push.notInLibrary.forEach(n => issues.push(`story library: ${n.what} ${n.id} is live but not in the library (add it to the library if Ben meant it, else remove it)`));
    push.gone.forEach(g => issues.push(`story library: ${g.what === 'stop' ? 'pin' : 'blog section'} ${g.id} is in the library but on no ride or blog`));
  } catch (e) { issues.push('story library: could not be read (' + (e.message || e) + ')'); }
}
houseRules = (h.library || {}).houseRules || [];
if (!h.library) issues.push('story library: not built (health.json has no "library" report)');
houseRules.forEach(r => issues.push(`story library house rule: ${r.key} (${r.where}): ${r.why}`));
{ const s = await status(BASE + 'listen.html', 'GET'); if (s.code !== 200) issues.push(`voice check page listen.html not loading (${s.code})`); }

// old ride copies a POI Library pin has replaced: harmless (the app leaves them out), listed so they can be deleted in Ride with GPS
{ const n = h.routes.reduce((a, r) => a + ((r.pinsToDelete || []).length), 0); if (n) notes.push(`${n} old Ride with GPS pins can be deleted (replaced by POI Library pins; list in the project doc "Ride Guide pins to delete")`); }

const links = new Set(), photos = new Set();
h.routes.forEach(r => { (r.links || []).forEach(u => links.add(u)); (r.photos || []).forEach(u => photos.add(u)); });
for (const u of links) {
  const s = await status(u);
  if (s.code === 403 || s.code === 429) notes.push(`could not check (site blocks checkers, ${s.code}): ${u}`);
  else if (s.code === 0 || s.code >= 400) issues.push(`link not working (${s.code || 'no answer'}): ${u}`);
  else if (s.moved && !/\/(r|review)\b|g\.page|google\./.test(u + s.moved)) issues.push(`link now goes somewhere else: ${u} lands on ${s.moved}`);
}
for (const u of photos) { const s = await status(u, 'GET'); if (s.code === 0 || s.code >= 400) issues.push(`photo not loading (${s.code || 'no answer'}): ${u}`); }

// every QR link opens its route (only possible where the private link list is available)
if (fs.existsSync('qr/links.json')) {
  const q = JSON.parse(fs.readFileSync('qr/links.json', 'utf8'));
  for (const [slug, url] of Object.entries(q)) {
    const key = url.split('#')[1];
    const s = await status(`${BASE}r/${key}.json`, 'GET');
    if (s.code !== 200) issues.push(`QR code for ${slug} does not open its route (${s.code})`);
  }
}

// every ride pack link opens its pack, and every ride in it opens (7/12/2026)
if (fs.existsSync('qr/packs.json')) {
  for (const [id, url] of Object.entries(JSON.parse(fs.readFileSync('qr/packs.json', 'utf8')))) {
    const key = url.split('#pack=')[1];
    try {
      const r = await fetch(`${BASE}p/${key}.json`, { cache: 'no-store' });
      if (!r.ok) { issues.push(`ride pack ${id} link does not open (${r.status})`); continue; }
      for (const x of (await r.json()).rides || []) {
        const s = await status(`${BASE}r/${x.k}.json`, 'GET');
        if (s.code !== 200) issues.push(`ride pack ${id}: ${x.name} does not open (${s.code})`);
      }
    } catch (e) { issues.push(`ride pack ${id} could not be checked`); }
  }
}

// every typed route code opens the same route as its QR code
if (fs.existsSync('qr/codes.json') && fs.existsSync('qr/links.json')) {
  const q = JSON.parse(fs.readFileSync('qr/links.json', 'utf8'));
  const c = JSON.parse(fs.readFileSync('qr/codes.json', 'utf8'));
  for (const [slug, code] of Object.entries(c)) {
    try {
      const r = await fetch(`${BASE}c/${code}.json`, { cache: 'no-store' });
      const k = r.ok ? (await r.json()).k : null;
      if (!q[slug] || k !== q[slug].split('#')[1]) issues.push(`route code ${code} for ${slug} does not open its route`);
    } catch (e) { issues.push(`route code ${code} for ${slug} could not be checked`); }
  }
}
// Ride Desk (18/10/2026): the build opened the sealed staff section and published what the Ride Desk reads
// Version 13 (18/11/2026): trip ideas. health.json "ideas" from the build (config/experiences.json): every card built, tour
// prices read live from Checkfront, every tour's booking items covered by the rider discount. Here: ideas.json is published,
// each card's photo or logo loads, each tour page and Book now link answers, the page still has its #check booking section
// and a Promo box for the code (Book now opens the tour page's widget since the second pass, 18/11/2026).
// The discount itself (Checkfront discount 465, RIDEAPP10) can only be seen signed in; the build reads prices only.
{
  const ir = h.ideas;
  if (!ir) issues.push('trip ideas: health.json has no "ideas" report (the build is not reading config/experiences.json)');
  else {
    (ir.cards || []).filter(c => c.note).forEach(c => notes.push(`trip ideas: ${c.id} ${c.note}; update the fallback price in config/experiences.json`));
    (ir.cards || []).filter(c => c.anchorUnread).forEach(c => notes.push(`trip ideas: the last build could not read the ${c.id} tour page (${c.anchorUnread}); Book now keeps the usual booking link`));
    try {
      const ideas = await (await fetch(BASE + 'ideas.json', { cache: 'no-store' })).json();
      if (!ideas.cards || !ideas.cards.length) issues.push('trip ideas: ideas.json has no cards');
      for (const c of ideas.cards || []) {
        for (const u of [c.photo, c.logo].filter(Boolean)) { const st = await status(BASE + u); if (st.code !== 200) issues.push(`trip ideas: ${c.id} image ${u} answers ${st.code}`); }
        if (c.page) { const st = await status(c.page); if (st.code >= 400 || st.code === 0 || st.moved) issues.push(`trip ideas: ${c.id} page ${c.page} answers ${st.code}${st.moved ? ' and moved to ' + st.moved : ''}`); }
        if (c.type === 'tour') {
          if (!ideas.code) issues.push('trip ideas: ideas.json has no rider code');
          const st = await status(c.book.split('#')[0]); if (st.code >= 400 || st.code === 0) issues.push(`trip ideas: ${c.id} Book now page answers ${st.code}`);
          const html = await (await fetch(c.page, { headers: { 'User-Agent': UA } })).text().catch(() => '');
          if (html && !/id="(book|check)"/.test(html)) issues.push(`trip ideas: ${c.id} tour page has no #book or #check booking anchor any more (Book now lands at the top of the page); see bookAnchors in config/experiences.json`);
          else if (html && !/id="book"/.test(html)) notes.push(`trip ideas: ${c.id} tour page has no #book CSS ID on its phone calendar, so Book now lands at the top of the booking section, not the calendar (see bookAnchors in config/experiences.json)`);
          if (html && !/promo/i.test(html)) issues.push(`trip ideas: ${c.id} tour page booking widget shows no Promo box; riders cannot use ${ideas.code}`);
        }
      }
    } catch (e) { issues.push('trip ideas: ideas.json not readable: ' + e.message); }
  }
}
if (!h.desk) issues.push('ride desk: health.json has no Ride Desk report (the build is not reading config/ride-desk.json)');
else {
  if (h.desk.staffOk === false) issues.push('ride desk: the build could not open the staff section (config/ride-desk-private.enc.json): ' + (h.desk.problems || []).join('; '));
  try { const d = await fetch(BASE + 'desk.json', { cache: 'no-store' }); if (!d.ok) issues.push(`ride desk: desk.json not published (${d.status})`); } catch (e) { issues.push('ride desk: desk.json could not be read'); }
  const miss = Object.entries(h.desk.missing || {}); if (miss.length) notes.push(`ride desk: ${miss.length} live rides have empty fields on the Ride Desk (${miss.map(([s, m]) => s + ': ' + m.join(', ')).join('; ')})`);
}
// ride counts (17/10/2026): the build put the counter address in the app, and the counter answers
if (!(h.counter && h.counter.on)) issues.push('ride counts: the app has no counter address, so rides are not being counted (config/counter.json)');
else {
  try {
    const cu = JSON.parse(fs.readFileSync('config/counter.json', 'utf8')).url;
    const r = await fetch(cu, { redirect: 'follow' });
    const j = r.ok ? await r.json().catch(() => null) : null;
    if (!j || typeof j.routes !== 'object') issues.push(`ride counts: the counter is not answering as expected (${r.status})`);
    else notes.push(`ride counts: ${Object.values(j.routes).reduce((a, c) => a + (c.rides || 0), 0)} rides counted so far`);
  } catch (e) { issues.push('ride counts: the counter could not be reached (' + (e.message || e) + ')'); }
}
if (h.problems.some(p => /^settings:/.test(p))) notes.push('a value in config/settings.json was out of range and the default was used');

// the manual (19/10/2026): the words were written against the code as it was; anything changed since is listed with the
// EO Crew sections it feeds, to be rewritten and then accepted (node scripts/manual_facts.mjs --accept)
let manual = null;
try {
  manual = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('./manual_facts.mjs', import.meta.url)), '--check'], { encoding: 'utf8' }));
  manual.changed.forEach(c => issues.push(`manual: ${c.fact} changed since the Ride Guide manuals were written (${c.added.length} added, ${c.removed.length} removed); rewrite ${c.sections.join('; ')}`));
} catch (e) { issues.push('manual: could not compare the code with the manual (' + (e.message || e).toString().slice(0, 200) + ')'); }
try {
  const sh = await fetch(BASE + 'staff-screens.enc.json', { method: 'HEAD', cache: 'no-store' });
  if (!sh.ok) issues.push(`manual: the screenshots for EO Crew are not published (${sh.status})`);
} catch (e) { issues.push('manual: the screenshots for EO Crew could not be checked'); }
// still being retaken? (they are retaken on every change and once a night; see .github/workflows/build.yml)
const SCREENS_MAX_DAYS = 3;
try {
  const r = await fetch(BASE + 'staff-screens.json?t=' + Date.now(), { cache: 'no-store' });
  if (r.ok) {
    const s = await r.json(), days = (Date.now() - Date.parse(s.taken)) / 86400000;
    if (!(days < SCREENS_MAX_DAYS)) issues.push(`manual: the screenshots for EO Crew were last taken ${Math.round(days)} days ago (${String(s.taken).slice(0, 10)}): the "Take staff screenshots" step of the build is failing`);
  } else notes.push('manual: the build has not published when the staff screenshots were taken yet (it does after the next screenshot run)');
} catch (e) { notes.push('manual: when the staff screenshots were taken could not be read'); }

console.log(JSON.stringify({ ok: !issues.length, built: h.built, routes: h.routes.map(r => `${r.slug}: ${r.source}, ${r.cues} cues, ${r.stops} stops`), issues, notes, push, houseRules, placeChanges, directionFlags, manual }, null, 1));
process.exit(issues.length ? 1 : 0);
