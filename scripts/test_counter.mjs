// Checks scripts/ride-counts.gs without Google: a stand-in sheet, real ticks in and the totals out (30/12/2026).
// Usage: node scripts/test_counter.mjs [ticks.json]   (ticks.json: extra ticks to run through it, as test_dropoff.mjs saves them)
import fs from 'fs';
import vm from 'vm';
import { execSync } from 'child_process';
import assert from 'assert';

export function counter(code, clock) {
  const sheets = {};
  const mk = () => { const rows = []; return { rows, getLastRow: () => rows.length, appendRow: (r) => rows.push(r), setFrozenRows() {}, clearContents() { rows.length = 0; },
    getRange: (r, c, n, w) => ({ getValues: () => rows.slice(r - 1, r - 1 + n).map((x) => x.slice(c - 1, c - 1 + w)), setValues: (v) => v.forEach((x, i) => { rows[r - 1 + i] = x; }) }) }; };
  const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = mk()) };
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } }
  const ctx = vm.createContext({ Date: D, SpreadsheetApp: { getActiveSpreadsheet: () => ss }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ setMimeType: () => t }) },
    Utilities: { formatDate: (d, tz, f) => { const s = new Date(+d + 10 * 3600000).toISOString(); return f === 'yyyy-MM' ? s.slice(0, 7) : f === 'MM' ? s.slice(5, 7) : s.slice(0, 10); } } });
  vm.runInContext(code, ctx);
  return { sheets, post: (list) => ctx.doPost({ postData: { contents: JSON.stringify(list) } }), get: () => JSON.parse(ctx.doGet({ parameter: {} })) };
}

const code = fs.readFileSync(new URL('./ride-counts.gs', import.meta.url), 'utf8');
const day = 86400000, T0 = Date.parse('2026-12-31T00:00:00Z');
const dstr = (t) => new Date(t + 10 * 3600000).toISOString().slice(0, 10);
const strip = (g) => { const r = JSON.parse(JSON.stringify(g.routes)); for (const k in r) delete r[k].progress; return r; };

if (process.argv[1] && process.argv[1].endsWith('test_counter.mjs')) {
  // made-up month: the old events only, then the same with the new events mixed in
  const evs = [];
  let n = 0;
  const ride = (slug, at, list) => { const id = 'mz' + String(1000000 + n++).toString(36) + 'abcd'; list.forEach(([e, l, sfx], i) => evs.push({ at: at + i * 600000, t: { s: slug, e, d: dstr(at), id: l + id + (sfx || '') } })); };
  const S = ['start', 'b'], K = ['track', 't'], P1 = ['pass25', 'q'], P2 = ['pass50', 'h'], P3 = ['pass75', 'r'], F = ['finish', 'f'], E = ['end', 'e'], L = (i) => ['leave', 'l', '-' + i], B = (i) => ['back', 'k', '-' + i];
  ride('aa', T0, [['open', 'o']]);
  ride('aa', T0, [S]);                                   // older app: not in progress
  ride('aa', T0, [S, K, P1, P2, P3, F]);                 // finished
  ride('aa', T0, [S, K, P1, E]);                         // ended early
  ride('aa', T0, [S, K]);                                // no ending, under 25%
  ride('aa', T0, [S, K, P1, L(1), B(1), L(2)]);          // no ending after 25%, left and never back
  ride('aa', T0, [S, K, P1, P2, L(1), B(1)]);            // no ending after 50%, came back
  ride('aa', T0, [S, K, P1, P2, P3, L(1), B(1), L(10), B(9)]);   // after 75%, left (numbers compared as numbers)
  ride('aa', T0 - 40 * day, [S, K, P1]);                 // too old for the 30 days
  ride('bb', T0, [F]);                                   // a finish with no start (before 24/12/2026)
  ride('cc', T0, [P1, L(1)]);                            // start never arrived
  ride('aa', T0 + 3 * day - 3600000, [S, K, P1]);        // still out
  const run = (src, list) => { const clock = { now: 0 }, c = counter(src, clock); list.forEach((x) => { clock.now = x.at; c.post([x.t]); c.post([x.t]); }); clock.now = T0 + 3 * day; return c; };
  const neu = run(code, evs), g = neu.get();
  assert.deepEqual(g.routes.aa.progress, { started: 7, finished: 1, ended: 1, out: 1, none: 4, at: [1, 1, 1, 1], left: 2 });
  assert.equal(g.routes.bb.progress, undefined);
  assert.equal(g.routes.cc, undefined);
  let old = null;
  try { old = execSync('git show 0781597:scripts/ride-counts.gs', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { console.log('(the counter before this change is not in this clone: comparison skipped)'); }
  if (old) {
    const o = run(old, evs);
    assert.deepEqual(strip(g), strip(o.get()));   // every present total, the same as the old counter gives
    const drops = o.sheets.Ticks.rows.filter((r) => /track|pass|leave|back/.test(r[3])).length;
    console.log('old counter keeps', drops, 'of the new events (0 = it must be updated before the app)');
  }
  // bad ticks are still refused
  const c = counter(code, { now: T0 });
  c.post([{ s: 'aa', e: 'pass25', d: '2026-12-31', id: 'zbadbadbad' }, { s: 'aa', e: 'pass30', d: '2026-12-31', id: 'qabcdefgh' }, { s: 'a b', e: 'track', d: '2026-12-31', id: 'tabcdefgh' }, { s: 'aa', e: 'leave', d: '2026-12-31', id: 'labcdefgh' }, { s: 'aa', e: 'constructor', d: '2026-12-31', id: 'labcdefgh' }]);
  assert.ok(!c.sheets.Ticks || c.sheets.Ticks.rows.length <= 1);
  if (process.argv[2]) {
    const clock = { now: T0 }, x = counter(code, clock); x.post([]);
    JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).forEach((t) => x.post([t]));
    clock.now = T0 + day; console.log(JSON.stringify(x.get().routes, null, 1));
  }
  console.log('counter: all checks passed');
}
