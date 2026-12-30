/**
 * Ride Guide ride counts (17/10/2026).
 *
 * Bound to the Google Sheet "Ride Guide ride counts" (admin@elementoutdoors.com.au) and deployed as a web app
 * (execute as me, anyone can call). This copy in the repo is for reference; the live code is in the sheet's
 * Extensions > Apps Script.
 *
 * @OnlyCurrentDoc  (the script can reach this one sheet and nothing else in Drive)
 *
 * POST: phones send a JSON list of ticks {s: route slug, e: "open" | "start" | "finish" | "end" (ended early), d: "YYYY-MM-DD", id}. Each valid tick is
 *       added as one row. Nothing else can be written, and nothing is ever read back through POST.
 * Where rides drop off (30/12/2026): a started ride also sends "track" (id "t..."), "pass25" ("q..."), "pass50" ("h...") and
 *       "pass75" ("r..."), and "leave" ("l...-1") and "back" ("k...-1") each time the rider leaves the app and comes back,
 *       numbered. After the first letter every id of one ride is the same random ride number (up to the dash).
 * Do Good Noosa (6/12/2026): phones also send {e: "deed", s, b brand, d, id "d...", ph phone id, fin finish id, k deed,
 *       p project, n note (optional, up to 80 characters)} and {e: "share", s, d, id "s..." or "u..."}. A deed is answered
 *       with paid, today, month or full (the caps below), decided here in the order deeds arrive. Deeds go on the
 *       "Good deeds" tab, share taps on "Ticks", and the "Do Good totals" tab is rewritten after each deed.
 *       GET ?dogood=1 gives the public totals per brand (good deeds, dollars, since) for the website tickers.
 *       GET also gives "progress" per route: how far the rides of the last 30 days got (progress_ below).
 * GET: the totals per route only (unique ids only, so resent ticks never count twice). Open on purpose (Ben, 17/10/2026):
 *      route names and ride numbers, nothing about any rider, and the sheet itself stays private.
 */
var SHEET = 'Ticks';

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET);
    sh.appendRow(['Received', 'Ride date', 'Route', 'Event', 'Id']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function out_(obj) {
  return ContentService.createTextOutput(typeof obj === 'string' ? obj : JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

var DG = { perDay: 1, perMonth: 5, monthlyCap: 300, start: '2026-12-06' };   // dollars; start = launch day (yyyy-MM-dd) for the tickers
var DEEDS = 'Good deeds';
var TZ = 'Australia/Brisbane';

function deedSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(DEEDS);
  if (!sh) {
    sh = ss.insertSheet(DEEDS);
    sh.appendRow(['Received', 'Date', 'Month', 'Route', 'Brand', 'Phone', 'Finish', 'Deed', 'Project', 'Note', 'Status', 'Paid $', 'Id']);
    sh.setFrozenRows(1);
  }
  return sh;
}

// one deed, decided under the lock: paid, today (this phone has had today's $1), month (this phone's $5), full ($300)
function deed_(t, now, rows) {
  var todayStr = Utilities.formatDate(now, TZ, 'yyyy-MM-dd'), month = todayStr.slice(0, 7);
  var d = /^\d{4}-\d{2}-\d{2}$/.test(t.d || '') && Math.abs(new Date(t.d) - now) < 3 * 86400000 ? t.d : todayStr;
  var m = d.slice(0, 7);
  var paidMonth = 0, phoneDay = 0, phoneMonth = 0, finishSeen = false, dup = null;
  rows.forEach(function (r) {
    if (String(r[12]) === t.id) dup = String(r[10]);
    if (String(r[6]) === t.fin) finishSeen = true;
    var rm = String(r[2]), rd = r[1] instanceof Date ? Utilities.formatDate(r[1], TZ, 'yyyy-MM-dd') : String(r[1]);
    if (rm === m && Number(r[11]) > 0) { paidMonth += Number(r[11]); if (String(r[5]) === t.ph) phoneMonth += Number(r[11]); }
    if (rd === d && String(r[5]) === t.ph && Number(r[11]) > 0) phoneDay++;
  });
  if (dup) return { status: dup, row: null };
  var status = 'paid';
  if (finishSeen || phoneDay >= 1) status = 'today';          // one $1 a day, and once per finished ride
  else if (phoneMonth >= DG.perMonth * DG.perDay) status = 'month';
  else if (paidMonth >= DG.monthlyCap) status = 'full';
  var row = [now, d, m, t.s, t.b || '', t.ph, t.fin, t.k, t.p, String(t.n || '').slice(0, 80), status, status === 'paid' ? DG.perDay : 0, t.id];
  rows.push(row);
  return { status: status, row: row };
}

function totals_(rows) {
  var by = {}, all = { deeds: 0, dollars: 0 };
  rows.forEach(function (r) {
    var b = String(r[4] || 'other');
    var c = by[b] || (by[b] = { deeds: 0, dollars: 0 });
    c.deeds++; c.dollars += Number(r[11]) || 0; all.deeds++; all.dollars += Number(r[11]) || 0;
  });
  return { brands: by, all: all };
}

// the "Do Good totals" tab: this month and all time, overall, by project, brand and deed type, and what is owed
function writeTotals_(rows) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Do Good totals') || ss.insertSheet('Do Good totals');
  var month = Utilities.formatDate(new Date(), TZ, 'yyyy-MM');
  function sum(f) {
    var o = {};
    rows.forEach(function (r) {
      var k = f(r); if (!k) return;
      var c = o[k] || (o[k] = { m: 0, md: 0, a: 0, ad: 0, riders: {} });
      var paid = Number(r[11]) || 0;
      if (String(r[2]) === month) { c.m++; c.md += paid; }
      c.a++; c.ad += paid; c.riders[String(r[5])] = 1;
    });
    return o;
  }
  var out = [['Do Good Noosa totals', 'Updated ' + Utilities.formatDate(new Date(), TZ, 'd MMM yyyy h:mm a'), '', '', '', ''],
             ['', 'Good deeds this month', '$ this month', 'Good deeds all time', '$ all time', 'Riders (phones)']];
  [['Overall', function () { return 'All'; }], ['By project', function (r) { return String(r[8]); }], ['By brand', function (r) { return String(r[4]); }],
   ['By deed', function (r) { return String(r[7]); }], ['By ride', function (r) { return String(r[3]); }]].forEach(function (g) {
    out.push([g[0], '', '', '', '', '']);
    var o = sum(g[1]);
    Object.keys(o).sort().forEach(function (k) { var c = o[k]; out.push(['  ' + k, c.m, c.md, c.a, c.ad, Object.keys(c.riders).length]); });
  });
  var shares = 0, tk = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET);
  if (tk && tk.getLastRow() > 1) tk.getRange(2, 4, tk.getLastRow() - 1, 1).getValues().forEach(function (r) { if (String(r[0]) === 'share') shares++; });
  out.push(['Share taps (taps on a share button, not posts)', '', '', shares, '', '']);
  sh.clearContents();
  sh.getRange(1, 1, out.length, 6).setValues(out);
}

// every 6 months: a monthly time trigger on the 1st runs this, and it only emails in January and July
function sixMonthReport() {
  var mm = Utilities.formatDate(new Date(), TZ, 'MM');
  if (mm !== '01' && mm !== '07') return;
  var now = new Date(), to = Utilities.formatDate(now, TZ, 'yyyy-MM'), from = Utilities.formatDate(new Date(now.getFullYear(), now.getMonth() - 6, 1), TZ, 'yyyy-MM');
  var sh = deedSheet_(), n = sh.getLastRow() - 1, rows = n > 0 ? sh.getRange(2, 1, n, 13).getValues() : [];
  var owed = {};
  rows.forEach(function (r) { var m = String(r[2]); if (m >= from && m < to && Number(r[11]) > 0) { var k = String(r[8]); owed[k] = owed[k] || { deeds: 0, dollars: 0 }; owed[k].deeds++; owed[k].dollars += Number(r[11]); } });
  var lines = Object.keys(owed).map(function (k) { return k + ': $' + owed[k].dollars + ' (' + owed[k].deeds + ' good deeds)'; });
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Do Good Noosa: owed to each project, ' + from + ' to ' + to,
    'Owed for ' + from + ' up to ' + to + ':\n\n' + (lines.join('\n') || 'Nothing this time.') + '\n\nRecord each payment on the Payments tab.');
}

// how far a ride got (30/12/2026): the events and the ids each may have
var PROGRESS = {
  track: /^t[a-z0-9]{6,30}$/, pass25: /^q[a-z0-9]{6,30}$/, pass50: /^h[a-z0-9]{6,30}$/, pass75: /^r[a-z0-9]{6,30}$/,
  leave: /^l[a-z0-9]{6,30}-\d{1,2}$/, back: /^k[a-z0-9]{6,30}-\d{1,2}$/
};
var STILL_OUT_MS = 12 * 3600000;   // a ride with no ending counts as dropped off once nothing has come from it for this long

// Per route, the rides started in the last 30 days on a phone whose app sends these ticks: finished, ended early, still
// out, or no ending. at = the no ending rides by the last quarter they passed (under 25%, 25%, 50%, 75%); left = those
// whose last word was leaving the app. Worked out apart from the totals, which never see these events.
function progress_(vals, since, tz) {
  var rides = {}, by = {}, now = Date.now();
  vals.forEach(function (r) {
    var ev = String(r[3]), id = String(r[4]);
    if (!PROGRESS.hasOwnProperty(ev) && ['start', 'finish', 'end'].indexOf(ev) < 0) return;
    var p = id.slice(1).split('-'), g = rides[p[0]] || (rides[p[0]] = { q: 0, leave: 0, back: 0, last: 0 });
    var got = r[0] instanceof Date ? r[0].getTime() : 0;
    if (got > g.last) g.last = got;
    if (ev === 'start') { g.slug = String(r[2]); g.day = got ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : ''; }
    else if (ev === 'track') g.track = true;
    else if (ev === 'finish') g.finish = true;
    else if (ev === 'end') g.end = true;
    else if (ev === 'leave' || ev === 'back') g[ev] = Math.max(g[ev], Number(p[1]) || 0);
    else g.q = Math.max(g.q, Number(ev.slice(4)) / 25);
  });
  Object.keys(rides).forEach(function (k) {
    var g = rides[k];
    if (!g.slug || !g.track || g.day < since) return;
    var c = by[g.slug] || (by[g.slug] = { started: 0, finished: 0, ended: 0, out: 0, none: 0, at: [0, 0, 0, 0], left: 0 });
    c.started++;
    if (g.finish) c.finished++;
    else if (g.end) c.ended++;
    else if (now - g.last < STILL_OUT_MS) c.out++;
    else { c.none++; c.at[g.q]++; if (g.leave > g.back) c.left++; }
  });
  return by;
}

function doPost(e) {
  var body = (e && e.postData && e.postData.contents) || '';
  if (!body || body.length > 20000) return out_('"ignored"');
  var list;
  try { list = JSON.parse(body); } catch (x) { return out_('"ignored"'); }
  if (!Array.isArray(list)) list = [list];
  var now = new Date(), rows = [], deeds = [];
  list.slice(0, 50).forEach(function (t) {
    if (!t || typeof t !== 'object') return;
    if (t.e === 'deed') {
      if (/^[a-z0-9-]{1,60}$/.test(t.s || '') && /^d[a-z0-9]{6,30}$/.test(t.id || '') && /^p[a-z0-9]{6,30}$/.test(t.ph || '') &&
          /^g[a-z0-9]{6,30}$/.test(t.fin || '') && /^[a-z]{2,20}$/.test(t.k || '') && /^[a-z]{2,20}$/.test(t.p || '')) deeds.push(t);
      return;
    }
    if (t.e === 'share') {
      if (/^[a-z0-9-]{1,60}$/.test(t.s || '') && /^\d{4}-\d{2}-\d{2}$/.test(t.d || '') && /^[su][a-z0-9]{6,30}$/.test(t.id || '')) rows.push([now, t.d, t.s, 'share', t.id]);
      return;
    }
    if (typeof t.e === 'string' && PROGRESS.hasOwnProperty(t.e)) {
      if (/^[a-z0-9-]{1,60}$/.test(t.s || '') && /^\d{4}-\d{2}-\d{2}$/.test(t.d || '') && PROGRESS[t.e].test(t.id || '')) rows.push([now, t.d, t.s, t.e, t.id]);
      return;
    }
    if (!/^[a-z0-9-]{1,60}$/.test(t.s || '')) return;
    if (['open', 'start', 'finish', 'end'].indexOf(t.e) < 0) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.d || '')) return;
    if (!/^[obfe][a-z0-9]{6,30}$/.test(t.id || '')) return;
    rows.push([now, t.d, t.s, t.e, t.id]);
  });
  if (!rows.length && !deeds.length) return out_('"ok"');
  var answer = { deeds: {}, month: 0 };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (rows.length) { var sh = sheet_(); sh.getRange(sh.getLastRow() + 1, 1, rows.length, 5).setValues(rows); }
    if (deeds.length) {
      var ds = deedSheet_(), n = ds.getLastRow() - 1, all = n > 0 ? ds.getRange(2, 1, n, 13).getValues() : [], add = [];
      deeds.forEach(function (t) { var r = deed_(t, now, all); answer.deeds[t.id] = r.status; if (r.row) add.push(r.row); });
      if (add.length) ds.getRange(ds.getLastRow() + 1, 1, add.length, 13).setValues(add);
      var m = Utilities.formatDate(now, TZ, 'yyyy-MM');
      answer.month = all.filter(function (r) { return String(r[2]) === m; }).length;
      writeTotals_(all);
    }
  } finally {
    lock.releaseLock();
  }
  return out_(deeds.length ? answer : '"ok"');
}

function doGet(e) {
  if (e && e.parameter && e.parameter.dogood) {
    // public totals for the website tickers: per brand and overall, nothing about any rider
    var ds = deedSheet_(), n0 = ds.getLastRow() - 1, t = totals_(n0 > 0 ? ds.getRange(2, 1, n0, 13).getValues() : []);
    return out_({ asOf: new Date().toISOString(), since: DG.start, brands: t.brands, all: t.all });
  }
  var tz = 'Australia/Brisbane';
  var todayStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var since = Utilities.formatDate(new Date(Date.now() - 30 * 86400000), tz, 'yyyy-MM-dd');
  var tomorrow = Utilities.formatDate(new Date(Date.now() + 86400000), tz, 'yyyy-MM-dd');
  var sh = sheet_();
  var n = sh.getLastRow() - 1;
  var vals = n > 0 ? sh.getRange(2, 1, n, 5).getValues() : [];
  var seen = {}, routes = {};
  vals.forEach(function (r) {
    var id = String(r[4]), ev = String(r[3]), slug = String(r[2]);
    if (PROGRESS.hasOwnProperty(ev)) return;   // how far rides got is worked out apart (progress_), so the totals stay as they were
    if (seen[id]) return;
    seen[id] = true;
    // the date the phone gave, unless it is clearly wrong (then the date it arrived)
    var d = String(r[1] instanceof Date ? Utilities.formatDate(r[1], tz, 'yyyy-MM-dd') : r[1]);
    var got = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : todayStr;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > tomorrow || d < '2026-10-01') d = got;
    var c = routes[slug] || (routes[slug] = { phones: 0, phones30: 0, starts: 0, starts30: 0, rides: 0, rides30: 0, ended: 0, ended30: 0, lastRide: '' });
    if (ev === 'open') { c.phones++; if (d >= since) c.phones30++; }
    if (ev === 'start') { c.starts++; if (d >= since) c.starts30++; }
    if (ev === 'end') { c.ended++; if (d >= since) c.ended30++; }
    if (ev === 'finish') { c.rides++; if (d >= since) c.rides30++; if (d > c.lastRide) c.lastRide = d; }
  });
  var prog = progress_(vals, since, tz);
  Object.keys(prog).forEach(function (s) { if (routes[s]) routes[s].progress = prog[s]; });
  return out_({ asOf: new Date().toISOString(), ticks: vals.length, routes: routes });
}
