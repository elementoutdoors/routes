/* Ride Guide: public route viewer for Element Outdoors.
   Plain JS, no build step. Route data comes from r/<key>.json, made by scripts/build.mjs. */
(function () {
  'use strict';

  var BUILD = '__BUILD__';
  var LS = window.localStorage;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- storage (never throws) ----------
  function lsGet(k, d) { try { var v = LS.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { LS.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { LS.removeItem(k); } catch (e) {} }

  // ---------- settings ----------
  var LANGS = [
    ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['it', 'Italiano'],
    ['nl', 'Nederlands'], ['zh', '中文'], ['ja', '日本語'], ['ko', '한국어']
  ];
  var SPEECH_LANG = { en: 'en-AU', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', nl: 'nl-NL', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR' };
  function defaultLang() {
    var l = ((navigator.language || 'en') + '').slice(0, 2).toLowerCase();
    return SPEECH_LANG[l] ? l : 'en';
  }
  function defaultUnits() {
    // phones in Australia and New Zealand often run US English; they still get kilometres
    var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    if (/^(Australia|Pacific\/Auckland)/.test(tz)) return 'metric';
    return /^en-(US|GB|LR|MM)/i.test(navigator.language || '') ? 'imperial' : 'metric';
  }
  // Only the settings a rider changed are stored; everything else follows the business defaults in each route.
  var touched = lsGet('rg.touched', null);
  var savedS = lsGet('rg.settings', {});
  if (!touched) touched = Object.keys(savedS);
  // Point of interest stories are chosen per ride (Ben, 15/10/2026): each ride has its own default, and a rider's own
  // switch is kept for that ride only. An older phone-wide choice no longer applies.
  touched = touched.filter(function (k) { return k !== 'stories'; });
  var storyPick = lsGet('rg.stories', {});
  var S = Object.assign({ units: defaultUnits(), lang: defaultLang(), voice: true, natural: true, chime: true, stories: true, wake: true, saver: true, sat: false, mapUp: 'travel' }, savedS);
  if (S.mapUp !== 'north') S.mapUp = 'travel';
  function saveSettings(key) {
    if (key && touched.indexOf(key) < 0) touched.push(key);
    var out = {}; touched.forEach(function (k) { out[k] = S[k]; });
    lsSet('rg.settings', out); lsSet('rg.touched', touched);
  }
  // business settings (config/settings.json), with the same defaults the build uses
  var CFG = { announce: { firstWarningMetres: 160, turnMetres: 35, cautionWarningMetres: 120, skipFirstWarningIfCuesCloserThanMetres: 110, mergeNextCueWithinMetres: 90 },
    offRoute: { metres: 50, readings: 3, repeatSeconds: 60 }, stops: { triggerMetres: 60, cautionWarningMetres: 90 },
    screen: { wakeBeforeTurnMetres: 250, blackoutAfterSeconds: 20 } };
  function applyRouteSettings() {
    var rs = R.settings || {};
    ['announce', 'offRoute', 'stops', 'screen'].forEach(function (g) { if (rs[g]) Object.keys(CFG[g]).forEach(function (k) { if (typeof rs[g][k] === 'number') CFG[g][k] = rs[g][k]; }); });
    if (rs.speeds) Object.keys(rs.speeds).forEach(function (k) { SPEED[k] = rs.speeds[k] / 3.6; });
    var sc = rs.screen || {};
    [['wake', 'keepScreenOn'], ['saver', 'batterySaver']].forEach(function (p) {
      if (touched.indexOf(p[0]) < 0 && typeof sc[p[1]] === 'boolean') S[p[0]] = sc[p[1]];
    });
    var def = typeof R.stories === 'boolean' ? R.stories : typeof sc.readStoriesAloud === 'boolean' ? sc.readStoriesAloud : true;
    S.stories = typeof storyPick[R.slug] === 'boolean' ? storyPick[R.slug] : def;
  }
  function saveStoryPick() { if (!R) return; storyPick[R.slug] = S.stories; lsSet('rg.stories', storyPick); }

  // ---------- translation ----------
  var UI = {};        // { lang: { english: translated } }
  var PHOTOS = null;  // ride card photos by slug (ride-sheets/photos.json), Ben 6/12/2026
  var IDEAS = null;   // trip ideas (ideas.json): the experiences list, Ben 18/11/2026
  var R = null;       // current route
  function tu(s) { var m = UI[S.lang]; return (m && m[s]) || s; }
  function tc(s) { if (!s) return s; var m = R && R.i18n && R.i18n[S.lang]; return (m && m[s]) || s; }
  function fmt(s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k] != null ? o[k] : ''; }); }
  function applyStaticText() {
    document.documentElement.lang = S.lang;
    Array.prototype.forEach.call(document.querySelectorAll('[data-t]'), function (el) { el.textContent = tu(el.getAttribute('data-t')); });
  }

  // ---------- units ----------
  function distParts(m) {
    if (S.units === 'imperial') {
      var mi = m / 1609.344;
      if (mi < 0.1) { var ft = Math.max(10, Math.round(m * 3.28084 / 10) * 10); return { v: ft, u: 'ft', say: fmt(tu('{n} feet'), { n: ft }) }; }
      var v = mi < 10 ? (Math.round(mi * 10) / 10) : Math.round(mi);
      return { v: v, u: 'mi', say: fmt(tu(v === 1 ? '{n} mile' : '{n} miles'), { n: v }) };
    }
    if (m < 1000) {
      var r = m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50;
      if (r >= 1000) return { v: 1, u: 'km', say: fmt(tu('{n} kilometre'), { n: 1 }) };
      return { v: r, u: 'm', say: fmt(tu('{n} metres'), { n: r }) };
    }
    var k = m < 10000 ? Math.round(m / 100) / 10 : Math.round(m / 1000);
    return { v: k, u: 'km', say: fmt(tu(k === 1 ? '{n} kilometre' : '{n} kilometres'), { n: k }) };
  }
  function distText(m) { var p = distParts(m); return p.v + ' ' + p.u; }
  function climbText(m) { return S.units === 'imperial' ? Math.round(m * 3.28084) + ' ft' : Math.round(m) + ' m'; }
  function timeText(sec) {
    var min = Math.max(1, Math.round(sec / 60));
    if (min < 60) return fmt(tu('{n} min'), { n: min });
    var h = Math.floor(min / 60), mm = min % 60;
    return fmt(tu('{h} h {m} min'), { h: h, m: mm });
  }
  var SPEED = { ebike: 15 / 3.6, bike: 13 / 3.6, walk: 4.5 / 3.6, kayak: 5 / 3.6 };
  // riding speed for this ride's type (scenic, mtb, gravel, road, hinterlandMtb, hinterlandGravel; Ben 17/10/2026), then its activity
  function rideSpeed() { return (R && R.type && SPEED[R.type]) || (R && SPEED[R.activity]) || SPEED.ebike; }

  // ---------- geo ----------
  var DEG = Math.PI / 180;
  function hav(lat1, lng1, lat2, lng2) {
    var dLat = (lat2 - lat1) * DEG, dLng = (lng2 - lng1) * DEG;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  // project onto segment i..i+1 in a local metric frame
  function projSeg(T, i, lat, lng) {
    var kx = 111320 * Math.cos(lat * DEG), ky = 110540;
    var ax = (T.lng[i] - lng) * kx, ay = (T.lat[i] - lat) * ky;
    var bx = (T.lng[i + 1] - lng) * kx, by = (T.lat[i + 1] - lat) * ky;
    var dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    var t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    var px = ax + t * dx, py = ay + t * dy;
    return { dist: Math.sqrt(px * px + py * py), d: T.d[i] + t * (T.d[i + 1] - T.d[i]), i: i };
  }
  // all local minima of distance to the route within maxDist
  function candidates(lat, lng, maxDist) {
    var T = R.track, n = T.lat.length, best = [], run = null, nearest = null;
    for (var i = 0; i < n - 1; i++) {
      var p = projSeg(T, i, lat, lng);
      if (!nearest || p.dist < nearest.dist) nearest = p;
      if (p.dist <= maxDist) { if (!run || p.dist < run.dist) run = p; }
      else if (run) { best.push(run); run = null; }
    }
    if (run) best.push(run);
    return { list: best, nearest: nearest };
  }
  // compass bearing (degrees) from one point to another, and whether the route at segment i runs against the rider's
  // direction of travel (mb, or null when not known). Where the way out and the way back share a road, this tells the
  // two apart (Ben, 26/10/2026).
  function bearing(lat1, lng1, lat2, lng2) {
    var y = (lng2 - lng1) * Math.cos(lat1 * DEG), x = lat2 - lat1;
    return (Math.atan2(y, x) / DEG + 360) % 360;
  }
  function against(i, mb) {
    if (mb == null) return false;
    var T = R.track, j = Math.min(i + 1, T.lat.length - 1);
    var b = bearing(T.lat[i], T.lng[i], T.lat[j], T.lng[j]), diff = Math.abs(((b - mb) + 540) % 360 - 180);
    return diff > 110;
  }
  // Within a stretch of the route (from..to metres along): every place the route passes within maxDist of the point,
  // and of those the one closest to where the rider is expected to be along the route. On a loop at a car park or a
  // turnaround the two sides can be only metres apart, so the expected place wins over the nearer line.
  function nearIn(lat, lng, from, to, maxDist, expect, mb) {
    var T = R.track, i0 = idxAt(Math.max(0, from)), i1 = Math.min(T.d.length - 2, idxAt(Math.min(to, R.distance)) + 1);
    // the closest point of each stretch near the rider, inside the window only: at the far end of an up and back the
    // way out and the way back make one stretch, and its closest point can be on the way back beyond the window
    var runs = [], run = null, inRun = false;
    for (var i = i0; i <= i1; i++) {
      var p = projSeg(T, i, lat, lng);
      if (p.dist <= maxDist) { inRun = true; if (p.d >= from && p.d <= to && (!run || p.dist < run.dist)) run = p; }
      else if (inRun) { if (run) runs.push(run); run = null; inRun = false; }
    }
    if (run) runs.push(run);
    var best = null;
    runs.forEach(function (p) {
      p.cost = Math.abs(p.d - expect) + (against(p.i, mb) ? 400 : 0);
      if (!best || p.cost < best.cost) best = p;
    });
    return best;
  }
  // Turn around points: where the route comes straight back the way it went (the far end of an up and back). Found
  // from the line itself, so every route gets them; single track stretches are left out (switchbacks, rough lines).
  function tipsOf() {
    if (R._tips) return R._tips;
    var T = R.track, out = [];
    function gap(d, k) { var a = pointAt(d - k), b = pointAt(d + k); return hav(a[1], a[0], b[1], b[0]); }
    for (var i = 1; i < T.d.length - 1; i++) {
      var d = T.d[i];
      if (d < 100 || d > R.distance - 100) continue;
      if ((R.loose || []).some(function (s) { return d >= s[0] - 50 && d <= s[1] + 50; })) continue;
      var g = gap(d, 30);
      if (g > 12 || gap(d, 80) > 30) continue;
      var last = out[out.length - 1];
      if (last && d - last.d < 150) { if (g < last.g) { last.d = d; last.g = g; } }
      else out.push({ d: d, g: g });
    }
    R._tips = out.map(function (t) { return t.d; });
    return R._tips;
  }
  // Keeps the position on the right side of a turn around (Ben, 26/10/2026: the U-turns on Hill Road and at the
  // Mt Tinbeerwah lookout were often never said, and wobbly GPS sometimes gave "riding backwards" there). The way out
  // and the way back are the same road, so a fix can match either. The position only crosses to the way back once the
  // rider has been near the turn around, or has clearly turned back early (then the same spot on the way back is used).
  function tipGuard(p, lat, lng, tol) {
    var tips = tipsOf();
    for (var k = 0; k < tips.length; k++) {
      var t = tips[k];
      if (t < ride.d - 25 || t - ride.d > 20000) continue;
      var tp = pointAt(t), nearTip = hav(lat, lng, tp[1], tp[0]) < 50;
      var mirror = function (d) {
        var m = 2 * t - d, q = pointAt(m);
        return hav(lat, lng, q[1], q[0]) <= tol ? { d: m, i: idxAt(m), dist: hav(lat, lng, q[1], q[0]), mirrored: true } : null;
      };
      // crossing to the way back without having reached the turn around: use the same spot on the way out
      // (after a few fixes in a row that all say the way back, e.g. the GPS dropped out at the end, it is believed)
      if (p.d > t && ride.d < t - 25 && !nearTip) {
        var m1 = mirror(p.d);
        if (m1 && m1.d >= ride.d - 60) { ride.tipHold = 0; return m1; }
        ride.tipHold = (ride.tipHold || 0) + 1;
        return ride.tipHold >= 4 ? (ride.tipHold = 0, p) : null;
      }
      // turned back before the end: once it has gone backwards for 50 m, carry on along the way back
      if (p.d < ride.d - 2 && p.d < t && (ride.backRun || 0) + (ride.d - p.d) >= 50) {
        var m2 = mirror(p.d);
        if (m2) return m2;
      }
    }
    ride.tipHold = 0;
    return p;
  }
  function pointAt(d) {
    var T = R.track, lo = 0, hi = T.d.length - 1;
    if (d <= 0) return [T.lng[0], T.lat[0]];
    if (d >= T.d[hi]) return [T.lng[hi], T.lat[hi]];
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (T.d[mid] <= d) lo = mid; else hi = mid; }
    var f = (d - T.d[lo]) / ((T.d[hi] - T.d[lo]) || 1);
    return [T.lng[lo] + f * (T.lng[hi] - T.lng[lo]), T.lat[lo] + f * (T.lat[hi] - T.lat[lo])];
  }
  function idxAt(d) {
    var T = R.track, lo = 0, hi = T.d.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (T.d[mid] <= d) lo = mid; else hi = mid; }
    return lo;
  }

  // ---------- join anywhere on a loop (Ben, 20/10/2026) ----------
  // A loop (start and finish together) can be joined at any point: the rider rides the whole loop from there and the ride
  // ends back where they joined. The route is turned round in the phone so the join point is the start: every distance
  // along the route shifts, nothing else changes. One way rides are left as they are (joining part way rides to the finish).
  var JOIN_MIN = 500;   // closer than this to the real start or finish: just ride the route as it is
  function isLoop(r) {
    var T = r.track, n = T.lat.length - 1;
    return r.distance > 2000 && hav(T.lat[0], T.lng[0], T.lat[n], T.lng[n]) < 300;
  }
  function joinedRoute(base, J) {
    var T = base.track, L = base.distance, n = T.d.length;
    var gap = Math.round(hav(T.lat[n - 1], T.lng[n - 1], T.lat[0], T.lng[0]));
    var NL = L + gap;
    function f(d) { return d >= J ? d - J : d + (L - J) + gap; }
    var o = { lng: [], lat: [], ele: [], d: [] }, k = 0;
    while (k < n && T.d[k] < J) k++;
    function add(lng, lat, ele, d) {
      if (o.d.length && d <= o.d[o.d.length - 1]) return;
      o.lng.push(lng); o.lat.push(lat); o.ele.push(ele); o.d.push(Math.round(d));
    }
    var save = R; R = base; var jp = pointAt(J); R = save;
    var je = T.ele ? T.ele[Math.max(0, k - 1)] : 0;
    add(+jp[0].toFixed(6), +jp[1].toFixed(6), je, 0);
    for (var i = k; i < n; i++) add(T.lng[i], T.lat[i], T.ele ? T.ele[i] : 0, T.d[i] - J);
    for (i = 0; i < k; i++) add(T.lng[i], T.lat[i], T.ele ? T.ele[i] : 0, T.d[i] + (L - J) + gap);
    add(+jp[0].toFixed(6), +jp[1].toFixed(6), je, NL);
    // the old opening line at the real start and the arrival line at the real finish are dropped: the ride now starts
    // and finishes at the join point
    var cues = base.cues.filter(function (c, i) { return c.d < L - 60 && !(i === 0 && c.d < 40 && !c.h); }).map(function (c) { return Object.assign({}, c, { d: Math.round(f(c.d)) }); })
      .sort(function (a, b) { return a.d - b.d; });
    var stops = base.stops.filter(function (s) { return !(s.plain && s.d < 300); }).map(function (s) {
      var x = Object.assign({}, s);
      if (s.kind === 'finish') x.d = NL - 1;
      else {
        x.d = Math.round(f(s.d));
        if (s.ds) x.ds = s.ds.map(function (d) { return Math.round(f(d)); }).sort(function (a, b) { return a - b; });
      }
      return x;
    }).sort(function (a, b) { return a.d - b.d; });
    var offers = base.offers.map(function (x) { return Object.assign({}, x, { d: x.d == null ? null : Math.round(f(x.d)) }); });
    var loose = [];
    (base.loose || []).forEach(function (s) {
      if (s[0] >= J || s[1] < J) loose.push([Math.round(f(s[0])), Math.round(f(s[1]))]);
      else { loose.push([Math.round(f(s[0])), NL]); loose.push([0, Math.round(s[1] - J)]); }
    });
    return Object.assign({}, base, { track: o, distance: NL, cues: cues, stops: stops, offers: offers, loose: loose, joined: J, base: base });
  }
  function baseRoute() { return R && R.base ? R.base : R; }
  // switch the route to joined at J (0 = back to the route as built), redrawing the line and the markers
  function useJoin(J) {
    var b = baseRoute();
    R = J > 0 ? joinedRoute(b, J) : b;
    ride.cueState = {}; ride.prevD = null;
    if (map && mapReady) { addRouteLayers(); }
    addMarkers();
  }

  // ---------- icons ----------
  var IC = {
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    spark: '<path d="M12 3l2.2 5.3L20 9l-4.4 3.8L17 18.5 12 15.6 7 18.5l1.4-5.7L4 9l5.8-.7z"/>',
    left: '<path d="M16 20v-8a3 3 0 0 0-3-3H5"/><path d="M9 5L5 9l4 4"/>',
    right: '<path d="M8 20v-8a3 3 0 0 1 3-3h8"/><path d="M15 5l4 4-4 4"/>',
    'slight-left': '<path d="M14 21V11L8 5"/><path d="M8 10V5h5"/>',
    'slight-right': '<path d="M10 21V11l6-6"/><path d="M16 10V5h-5"/>',
    'sharp-left': '<path d="M15 21V8l-9 9"/><path d="M6 11v6h6"/>',
    'sharp-right': '<path d="M9 21V8l9 9"/><path d="M18 11v6h-6"/>',
    straight: '<path d="M12 21V4"/><path d="M7 9l5-5 5 5"/>',
    uturn: '<path d="M8 21V9a4 4 0 0 1 8 0v4"/><path d="M12 10l4 4 4-4"/>',
    danger: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.5"/>',
    generic: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    finish: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    view: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    caution: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.5"/>',
    toilet: '<path d="M7 4v16M17 4v16M4 9h6M14 9h6"/>',
    wc: '<circle cx="7.5" cy="4.5" r="1.8"/><circle cx="16.5" cy="4.5" r="1.8"/><path d="M5 9h5v6H9v6H6v-6H5z"/><path d="M16.5 8.5l3.5 8h-7z"/><path d="M15 16.5V21M18 16.5V21"/>',
    food: '<path d="M4 8h13v5a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17"/>',
    park: '<path d="M12 3l6 9H6z"/><path d="M12 8l7 10H5z"/><path d="M12 18v3"/>',
    turn: '<path d="M8 21V9a4 4 0 0 1 8 0v4"/><path d="M12 10l4 4 4-4"/>',
    drink: '<path d="M6 3h12l-1.5 18h-9z"/><path d="M6.5 8h11"/>',
    service: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
    offer: '<path d="M3 9V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6z"/>',
    start: '<path d="M7 4l12 8-12 8z"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    vol: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    mute: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    lines: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    warn: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
    save: '<path d="M12 3v12M7 10l5 5 5-5"/><rect x="4" y="18" width="16" height="3" rx="1"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    wave: '<path d="M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M12 3v5M9.5 5.5L12 8l2.5-2.5"/>',
    path: '<path d="M9 21l1.5-18M15 21L13.5 3"/><path d="M12 7v2M12 12v2M12 17v2"/>',
    heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
    routes: '<path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>'
  };
  // the Do Good Noosa heart leaf (Ben's logo, 6/12/2026), drawn like the logo files: the leaf with its veins cut out
  var dgLeafN = 0;
  function dgLeaf() { var m = 'dgl' + (++dgLeafN); return '<svg viewBox="0 0 48 48" aria-hidden="true" class="dg-leaf"><mask id="' + m + '" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48"><path d="M24 38C13 31 5.5 24 6 15.5C6.5 9 12.5 6 18 8C21 9 23 11 24 13.5C25 11 27 9 30 8C35.5 6 41.5 9 42 15.5C42.5 24 35 31 24 38Z" fill="#fff"/><path d="M24 36V15" stroke="#000" stroke-width="2" stroke-linecap="round"/><path d="M24 22L16.5 16M24 22L31.5 16M24 29L16 23.5M24 29L32 23.5" stroke="#000" stroke-width="1.7" stroke-linecap="round"/><path d="M24 38C24 42 22.5 44.5 19 45.5" stroke="#fff" stroke-width="2.8" stroke-linecap="round" fill="none"/></mask><rect width="48" height="48" style="fill:currentColor;stroke:none" mask="url(#' + m + ')"/></svg>'; }
  function svg(name, cls) { return '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '>' + (IC[name] || IC.info) + '</svg>'; }
  function cueIcon(t) { return IC[t] ? t : (t === 'generic' ? 'generic' : 'straight'); }

  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    if (html != null) e.innerHTML = html;
    return e;
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : null; }

  // ---------- views ----------
  function show(view) {
    var was = document.body.className;
    document.body.className = 'view-' + view;
    if (view !== 'loading') { try { introReady(); } catch (e) {} }
    // The route page scrolls as a normal page, so iPhone Safari shrinks its address bar as the rider scrolls (Ben, 10/11/2026).
    document.documentElement.classList.toggle('page-scroll', view === 'route');
    if (view === 'route' && was !== 'view-route') window.scrollTo(0, 0);
    if (map) setTimeout(function () { map.resize(); }, 30);
  }

  // ---------- data loading ----------
  var routeIndex = lsGet('rg.routes', {});   // key -> {name, slug, saved}
  // Staff check mode: opened from a check link (...?check#KEY). Lets staff step through every direction and stop on the map.
  // Lasts until the page is closed; riders never see it.
  var CHECK = /[?&]check\b/.test(location.search);
  // ?fresh shows the app the way a first time customer sees it: the welcome, the Before you start wait and the risk card
  // come back. Saved routes and settings stay. (Ben, 4/12/2026)
  var FRESH = /[?&]fresh\b/.test(location.search);
  if (FRESH) {
    try { Object.keys(localStorage).forEach(function (k) { if (/^rg\.(welcomed|notice|risk)/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
    try { history.replaceState(null, '', location.pathname + location.search.replace(/[?&]fresh\b[^&]*/, '').replace(/^&/, '?') + location.hash); } catch (e) {}
  }
  function keyFromUrl() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var q = (location.search.match(/[?&]r=([A-Za-z0-9_-]{8,})/) || [])[1];
    var k = q || h;
    return /^[A-Za-z0-9_-]{8,64}$/.test(k) ? k : null;
  }
  // a ride pack link (#pack=KEY, Ben 7/12/2026): saves several rides to Your routes at once. Ride links are unchanged.
  function packFromUrl() {
    var m = ((location.hash || '') + '&' + location.search).match(/[#?&]pack=([A-Za-z0-9_-]{8,64})/);
    return m ? m[1] : null;
  }
  function scrubUrl() {
    // Remove the route key from the address bar so a copied link does not open the route.
    try { history.replaceState(null, '', location.pathname.replace(/index\.html$/, '')); } catch (e) {}
  }
  function fetchJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function loadUi() {
    var cached = lsGet('rg.ui', null);
    if (cached) UI = cached;
    var v = lsGet('rg.voice', null); if (v) setVoiceManifest(v);
    fetchJson('voice.json?v=' + BUILD).then(function (m) { setVoiceManifest(m); lsSet('rg.voice', m); pruneVoiceCache(); if (R) precacheVoice(); }).catch(function () {});
    IDEAS = lsGet('rg.ideas', null);
    fetchJson('ideas.json?v=' + BUILD).then(function (x) { IDEAS = x; lsSet('rg.ideas', x); }).catch(function () {});
    // each ride's card photo from the Ride Desk (ride-sheets/photos.json): used on Your routes and the finish (Ben, 6/12/2026)
    PHOTOS = lsGet('rg.photos', null);
    fetchJson('ride-sheets/photos.json?v=' + BUILD).then(function (x) {
      PHOTOS = (x && x.rides) || {}; lsSet('rg.photos', PHOTOS);
      if (document.body.classList.contains('view-home')) renderHome();
    }).catch(function () {});
    loadDoGood();
    return fetchJson('ui.json?v=' + BUILD).then(function (u) { UI = u; lsSet('rg.ui', u); }).catch(function () {});
  }
  function storeRoute(key, data) {
    if (!lsSet('rg.route.' + key, data)) {
      // storage full: drop the oldest other routes and retry
      Object.keys(routeIndex).sort(function (a, b) { return routeIndex[a].saved - routeIndex[b].saved; }).forEach(function (k) {
        if (k !== key) { lsDel('rg.route.' + k); delete routeIndex[k]; }
      });
      lsSet('rg.route.' + key, data);
    }
    routeIndex[key] = { name: data.name, slug: data.slug, saved: Date.now(), brand: data.brand && data.brand.id,
      logo: data.brand && data.brand.logo, dist: data.distance, hero: data.hero || null };
    lsSet('rg.routes', routeIndex);
  }
  function getRoute(key) {
    var local = lsGet('rg.route.' + key, null);
    return fetchJson('r/' + key + '.json').then(function (data) {
      storeRoute(key, data); return data;
    }, function (err) {
      if (local) return local;
      throw err;
    });
  }

  // ---------- map ----------
  var map = null, mapReady = false, markers = [], meMarker = null, styleCache = {};
  var STYLE = 'https://tiles.openfreemap.org/styles/liberty';
  function satStyle() {
    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { sat: { type: 'raster', tileSize: 256, maxzoom: 19,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' } },
      layers: [{ id: 'sat', type: 'raster', source: 'sat' }]
    };
  }
  function initMap() {
    if (map || !window.maplibregl) return;
    map = new maplibregl.Map({
      container: 'map', style: S.sat ? satStyle() : STYLE, attributionControl: { compact: true },
      center: [R.track.lng[0], R.track.lat[0]], zoom: 13, pitchWithRotate: false, dragRotate: false, touchPitch: false,
      // Battery (13/11/2026). Labels switch on and off rather than fading: a fade keeps the map redrawing for a third of
      // a second after every move. And the map is drawn at no more than twice the screen's base size: a 3x phone screen
      // has over twice as many pixels to fill, for nothing a rider can see on a handlebar.
      fadeDuration: 0, pixelRatio: Math.min(window.devicePixelRatio || 1, 2)
    });
    map.touchZoomRotate.disableRotation();   // riders can't twist the map by hand; it turns itself (mapBearing)
    map.on('rotate', updateCompass);
    map.on('load', function () { mapReady = true; addRouteLayers(); fitRoute(); });
    map.on('style.load', function () { if (mapReady) addRouteLayers(); });
    map.on('dragstart', function () { if (ride.active) { ride.follow = false; ride.mapTouch = Date.now(); updateFollowBtn(); } });
    map.on('zoomstart', function (e) { if (ride.active && e.originalEvent && !ride.follow) ride.mapTouch = Date.now(); });
    map.on('zoomend', function (e) { if (ride.active && e.originalEvent) ride.zoom = map.getZoom(); });
  }
  function routeGeo(fromD, toD) {
    var T = R.track, coords = [], i0 = idxAt(Math.max(0, fromD)), i1 = idxAt(Math.min(toD, R.distance));
    coords.push(pointAt(fromD));
    for (var i = i0 + 1; i <= i1; i++) coords.push([T.lng[i], T.lat[i]]);
    coords.push(pointAt(toD));
    return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } };
  }
  function addRouteLayers() {
    if (!map || !R) return;
    ['route-done', 'route-casing', 'route-line', 'route-arrows'].forEach(function (id) { if (map.getLayer(id)) map.removeLayer(id); });
    ['route', 'done'].forEach(function (id) { if (map.getSource(id)) map.removeSource(id); });
    map.addSource('route', { type: 'geojson', data: routeGeo(0, R.distance) });
    map.addSource('done', { type: 'geojson', data: routeGeo(0, 0) });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 16, 12] } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': R.brand.colors.line, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 16, 7] } });
    map.addLayer({ id: 'route-done', type: 'line', source: 'done', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#8A9099', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 16, 7] } });
    map.addLayer({ id: 'route-arrows', type: 'symbol', source: 'route',
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'text-field': '›', 'text-size': 22, 'text-keep-upright': false,
        'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true, 'text-offset': [0, -0.1] },
      paint: { 'text-color': '#ffffff' } });
    if (ride.d > 0) updateDone(true);
  }
  function fitRoute() {
    if (!map) return;
    var T = R.track, b = new maplibregl.LngLatBounds();
    for (var i = 0; i < T.lat.length; i += 5) b.extend([T.lng[i], T.lat[i]]);
    map.fitBounds(b, { padding: { top: 70, bottom: 40, left: 30, right: 30 }, duration: 0, maxZoom: 15, bearing: 0 });
  }
  function clearMarkers() { markers.forEach(function (m) { m.remove(); }); markers = []; }
  function addMarkers() {
    clearMarkers();
    if (!map) return;
    var start = el('div', { class: 'mk start', title: tu('Start') }, svg('start'));
    markers.push(new maplibregl.Marker({ element: start }).setLngLat([R.track.lng[0], R.track.lat[0]]).addTo(map));
    // Public toilets, taken from the base map's own toilets so they sit exactly on its icons: a small icon only. Never spoken
    // or popped up; a tap shows "Toilets" and the name if it has one (Ben, 13/11/2026). Drawn first so stops and offers sit on top of them.
    (R.toilets || []).forEach(function (t) {
      var b = el('button', { class: 'mk wc', type: 'button', 'aria-label': tu('Toilets') }, svg('wc'));
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        notice(tu('Toilets'), [t.n, t.h ? tu('Opening hours') + ': ' + t.h : ''].filter(Boolean));
      });
      markers.push(new maplibregl.Marker({ element: b }).setLngLat([t.lng, t.lat]).addTo(map));
    });
    R.stops.forEach(function (s) {
      if (s.kind === 'finish') return;
      var b = el('button', { class: 'mk ' + s.kind, type: 'button', 'aria-label': tc(s.name) }, svg(s.kind));
      b.addEventListener('click', function (e) { e.stopPropagation(); openStop(s); });
      markers.push(new maplibregl.Marker({ element: b }).setLngLat([s.lng, s.lat]).addTo(map));
    });
    offerPlaces().forEach(function (g) {
      if (g[0].fin && !(ride.active && ride.shown.finOffers)) return;   // an offer for the end of the ride only shows near the end
      if (g.every(function (o) { return o.list; })) return;   // Offers list only: no map marker (Ben, 30/10/2026)
      var b = el('button', { class: 'mk offer', type: 'button', 'aria-label': g[0].partner }, svg('offer'));
      b.addEventListener('click', function (e) { e.stopPropagation(); openOffers(g); });
      markers.push(new maplibregl.Marker({ element: b }).setLngLat([g[0].lng, g[0].lat]).addTo(map));
    });
  }
  function setSatellite(on) {
    S.sat = on; saveSettings('sat');
    if (map) map.setStyle(on ? satStyle() : STYLE);
  }

  // ---------- offline (cache the map around the route) ----------
  function lng2tile(lng, z) { return Math.floor((lng + 180) / 360 * Math.pow(2, z)); }
  function lat2tile(lat, z) { var r = lat * DEG; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z)); }
  function saveOffline() {
    var note = $('offline-note'), txt = $('offline-text');
    var doneKey = 'rg.offline.' + R.key + '.' + R.version;
    function done(ok) {
      note.classList.toggle('done', ok);
      txt.textContent = tu(ok ? 'Saved to your phone. Works with no signal.' : 'Saved to your phone. Map detail needs signal.');
    }
    if (lsGet(doneKey, false)) { done(true); return; }
    if (!('serviceWorker' in navigator) || !navigator.onLine) { done(false); return; }
    note.classList.remove('done'); txt.textContent = tu('Saving the route to your phone');
    cacheRoute(R).then(function (ok) { done(ok); });
  }
  // Saves a route's map, photos and logos to the phone (resolves true when it worked). Used for the open route and for
  // every ride a pack link saves (7/12/2026).
  function cacheRoute(rt) {
    var doneKey = 'rg.offline.' + rt.key + '.' + rt.version;
    if (lsGet(doneKey, false)) return Promise.resolve(true);
    if (!('serviceWorker' in navigator) || !navigator.onLine) return Promise.resolve(false);
    return navigator.serviceWorker.ready.then(function () {
      return mapJson(STYLE);
    }).then(function (style) {
      var urls = [STYLE];
      var srcUrl = style.sources && style.sources.openmaptiles && style.sources.openmaptiles.url;
      var spr = style.sprite;
      if (typeof spr === 'string') [spr + '.json', spr + '.png', spr + '@2x.json', spr + '@2x.png'].forEach(function (u) { urls.push(u); });
      if (style.glyphs) ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'].forEach(function (f) {
        ['0-255', '256-511', '8192-8447'].forEach(function (rg) { urls.push(style.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', rg)); });
      });
      return (srcUrl ? mapJson(srcUrl) : Promise.resolve(null)).then(function (tj) {
        urls.push(srcUrl);
        var tpl = tj && tj.tiles && tj.tiles[0];
        if (tpl) {
          var T = rt.track, minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
          for (var i = 0; i < T.lat.length; i++) { minLat = Math.min(minLat, T.lat[i]); maxLat = Math.max(maxLat, T.lat[i]); minLng = Math.min(minLng, T.lng[i]); maxLng = Math.max(maxLng, T.lng[i]); }
          var seen = {};
          for (var z = 9; z <= 14; z++) {
            if (z <= 12) {
              for (var x = lng2tile(minLng - 0.01, z); x <= lng2tile(maxLng + 0.01, z); x++)
                for (var y = lat2tile(maxLat + 0.01, z); y <= lat2tile(minLat - 0.01, z); y++) seen[z + '/' + x + '/' + y] = 1;
            } else {
              // corridor: tiles touching the route plus neighbours
              for (var j = 0; j < T.lat.length; j += 3) {
                var tx = lng2tile(T.lng[j], z), ty = lat2tile(T.lat[j], z);
                for (var a = -1; a <= 1; a++) for (var c = -1; c <= 1; c++) seen[z + '/' + (tx + a) + '/' + (ty + c)] = 1;
              }
            }
          }
          Object.keys(seen).forEach(function (k) { var p = k.split('/'); urls.push(tpl.replace('{z}', p[0]).replace('{x}', p[1]).replace('{y}', p[2])); });
        }
        (rt.stops || []).forEach(function (s) { (s.photos || []).forEach(function (u) { urls.push(u); }); });
        (rt.offers || []).forEach(function (o) { if (o.logo) urls.push(o.logo); });
        if (IDEAS) IDEAS.cards.forEach(function (c) { if (c.photo) urls.push(c.photo); if (c.logo) urls.push(c.logo); });
        return fetchAll(urls);
      });
    }).then(function (failed) {
      if (failed < 5) { lsSet(doneKey, true); return true; }
      return false;
    }).catch(function () { return false; });
  }
  // OpenFreeMap (the free map service) allows a phone saving a map at most 4 downloads at once (Ben, 29/12/2026). One
  // queue for the whole app, so a second ride opened while the first is still saving waits its turn. A place in the queue
  // is held until the whole piece has arrived, not just the start of it. Its terms also ask a web page to say which site
  // is asking: 'origin' sends the site's address only, never the ride's key.
  var MAP_HOST = 'https://tiles.openfreemap.org/', MAP_MAX = 4, mapBusy = 0, mapQueue = [];
  function mapFetch(u, opts) {
    return new Promise(function (resolve, reject) {
      mapQueue.push(function () {
        return fetch(u, Object.assign({ referrerPolicy: 'origin' }, opts)).then(function (r) {
          return r.arrayBuffer().then(function (body) { resolve({ ok: r.ok, status: r.status, body: body }); });
        }).catch(reject);
      });
      mapPump();
    });
  }
  function mapPump() {
    while (mapBusy < MAP_MAX && mapQueue.length) {
      mapBusy++;
      mapQueue.shift()().then(function () { mapBusy--; mapPump(); });
    }
  }
  function mapJson(u) {
    return mapFetch(u, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return JSON.parse(new TextDecoder().decode(r.body));
    });
  }
  // Map pieces go through the queue above; everything else (photos, logos, voice) downloads beside them, 6 at a time.
  function fetchAll(urls) {
    var failed = 0, others = [], i = 0;
    function count(p) { return p.then(function (r) { if (!r.ok && r.type !== 'opaque') failed++; }, function () { failed++; }); }
    var jobs = [];
    urls.forEach(function (u) { if (u && u.indexOf(MAP_HOST) === 0) jobs.push(count(mapFetch(u))); else others.push(u); });
    function next() {
      if (i >= others.length) return Promise.resolve();
      var u = others[i++];
      return count(fetch(u, { mode: /arcgisonline|ridewithgps/.test(u) ? 'no-cors' : 'cors' })).then(next);
    }
    for (var w = 0; w < 6; w++) jobs.push(next());
    return Promise.all(jobs).then(function () { return failed; });
  }

  // ---------- speech ----------
  var voices = [];
  function loadVoices() { try { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch (e) { voices = []; } }
  if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
  function pickVoice(lang) {
    var want = SPEECH_LANG[lang] || 'en-AU', base = want.slice(0, 2);
    var exact = voices.filter(function (v) { return v.lang && v.lang.replace('_', '-').toLowerCase() === want.toLowerCase(); });
    var near = voices.filter(function (v) { return v.lang && v.lang.slice(0, 2).toLowerCase() === base; });
    var pool = exact.length ? exact : near;
    return pool.filter(function (v) { return v.localService; })[0] || pool[0] || null;
  }
  // Natural voice: lines recorded at build time (Google Chirp 3 HD) play as audio; anything without a recording,
  // or when Natural voice is off, uses the phone's own voice. One queue keeps both in order.
  // voiceHash must match scripts/voice.mjs.
  function voiceHash(str) {
    var a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      a ^= c; a = Math.imul(a, 0x01000193) >>> 0;
      b ^= c; b = Math.imul(b, 0x01000193) >>> 0; b ^= b >>> 13;
    }
    return ('0000000' + (a >>> 0).toString(16)).slice(-8) + ('0000000' + (b >>> 0).toString(16)).slice(-8);
  }
  var VOICE = {};   // { lang: { tag, h: Set, pre: [] } }
  var SAY = { rules: [], names: {} };   // how written text is said aloud (config/speech.json), for the phone voice
  function setVoiceManifest(m) {
    VOICE = {};
    Object.keys(m || {}).forEach(function (l) { if (l.charAt(0) !== '_') VOICE[l] = { tag: m[l].tag, h: new Set(m[l].h || []), pre: m[l].pre || [] }; });
    if (m && m._say) SAY = m._say;
  }
  function speakable(lang, text) {
    var t = String(text || '');
    (SAY.rules || []).forEach(function (r) { if (r.langs && r.langs.indexOf(lang) < 0) return; try { t = t.replace(new RegExp(r.find, 'g'), r.say); } catch (e) {} });
    Object.keys(SAY.names || {}).forEach(function (n) { t = t.replace(new RegExp('\\b' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), SAY.names[n]); });
    return t.trim();
  }
  var routeClips = {};
  function setRouteClips() { routeClips = {}; var v = (R && R.voice) || {}; Object.keys(v).forEach(function (l) { routeClips[l] = new Set(v[l]); }); }
  function clipFor(lang, text) {
    var vm = VOICE[lang]; if (!vm || !text) return null;
    var h = voiceHash(lang + '|' + String(text).trim());
    return (vm.h.has(h) || (routeClips[lang] && routeClips[lang].has(h))) ? 'v/' + vm.tag + '/' + h + '.mp3' : null;
  }
  var aud = null, queue = [], speaking = false, phoneTimer = null, curItem = null, storyFor = null, spokeAt = 0;
  function audioEl() {
    if (!aud) {
      aud = new Audio(); aud.preload = 'auto';
      aud.addEventListener('ended', nextLine);
      aud.addEventListener('error', function () { var it = aud._item; if (it && !it.fell) clipFailed(it); });
    }
    return aud;
  }
  function stopSpeech() {
    queue = []; speaking = false; clearTimeout(phoneTimer); curItem = null;
    if (storyFor) { storyFor = null; updateStoryBtn(); }
    try { if (aud) { aud._item = null; aud.pause(); } } catch (e) {}
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
  }
  // A recording that will not load usually means the site has just moved the recordings to a new address (a change to how
  // lines are said). Fetch the current list once, then play the same line from its new address. Only if that fails too
  // does the phone's own voice read it, so a ride never switches voice just because the site was updated mid ride.
  var voiceRefresh = null, voiceRefreshAt = 0;
  function refreshVoice() {
    if (voiceRefresh) return voiceRefresh;
    if (Date.now() - voiceRefreshAt < 60000 || !navigator.onLine) return Promise.resolve(false);
    voiceRefreshAt = Date.now();
    var before = JSON.stringify(Object.keys(VOICE).map(function (l) { return VOICE[l].tag; }));
    voiceRefresh = fetch('voice.json?v=' + BUILD + '&t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (m) {
      setVoiceManifest(m); lsSet('rg.voice', m);
      var changed = JSON.stringify(Object.keys(VOICE).map(function (l) { return VOICE[l].tag; })) !== before;
      if (changed && R) { pruneVoiceCache(); precacheVoice(); }
      return changed;
    }).catch(function () { return false; }).then(function (c) { voiceRefresh = null; return c; });
    return voiceRefresh;
  }
  function clipFailed(it) {
    if (it.chime) { it.fell = true; nextLine(); return; }
    if (it.retried) { it.fell = true; phoneLine(it); return; }
    it.retried = true;
    refreshVoice().then(function () {
      if (aud && aud._item !== it) return;   // something else is playing now
      var u = clipFor(it.lang, it.text);
      if (u && u !== it.url) { it.url = u; var a = audioEl(); a.src = u; try { var p = a.play(); if (p && p.catch) p.catch(function () { it.fell = true; phoneLine(it); }); } catch (e) { it.fell = true; phoneLine(it); } }
      else { it.fell = true; phoneLine(it); }
    });
  }
  function phoneLine(it) {
    if (!window.speechSynthesis) { nextLine(); return; }
    var finished = false;
    function fin() { if (finished) return; finished = true; clearTimeout(phoneTimer); nextLine(); }
    try {
      var u = new SpeechSynthesisUtterance(speakable(it.lang, it.text)), v = pickVoice(it.lang);
      u.lang = SPEECH_LANG[it.lang] || 'en-AU'; if (v) u.voice = v; u.rate = 1; u.pitch = 1;
      u.onend = fin; u.onerror = fin;
      speechSynthesis.speak(u);
      phoneTimer = setTimeout(fin, Math.max(4000, it.text.length * 110));   // some phones never fire onend
    } catch (e) { fin(); }
  }
  function nextLine() {
    var it = queue.shift();
    while (it && it.grp && it.grp.stale && it.grp.stale()) { var g = it.grp; it = queue.shift(); while (it && it.grp === g) it = queue.shift(); }
    curItem = it || null;
    if (!it) { speaking = false; spokeAt = Date.now(); if (storyFor) { storyFor = null; updateStoryBtn(); } return; }
    speaking = true;
    if (it.url) {
      var a = audioEl(); a._item = it; a.src = it.url;
      var p; try { p = a.play(); } catch (e) { p = null; it.fell = true; phoneLine(it); return; }
      if (p && p.catch) p.catch(function (e) { if (!it.fell && !(e && e.name === 'AbortError')) clipFailed(it); });
    } else phoneLine(it);
  }
  function enqueue(items, interrupt, urgent) {
    // a full story gives way to anything else (a direction, a caution, the next stop): the rider can tap it again
    var storyOn = (curItem && curItem.story) || queue.some(function (q) { return q.story; });
    if (interrupt || (storyOn && !(items[0] && items[0].story))) stopSpeech();
    // a direction or warning cuts in over a stop being read out; the stop's line starts again straight after it
    if (urgent && speaking && curItem && curItem.stop) {
      var rest = [curItem].concat(queue).filter(function (q) { return q.stop; }).map(function (q) { return Object.assign({}, q, { retried: false, fell: false }); });
      var other = queue.filter(function (q) { return !q.stop; });
      stopSpeech();
      queue = other.concat(items, rest);
      nextLine();
      return;
    }
    if (urgent) {
      // ahead of any stop lines still waiting
      var at = queue.findIndex(function (q) { return q.stop; });
      if (at < 0) items.forEach(function (it) { queue.push(it); });
      else queue.splice.apply(queue, [at, 0].concat(items));
    } else items.forEach(function (it) { queue.push(it); });
    if (!speaking) nextLine();
  }
  // parts: [{ text, lang }]. All recorded: play the recordings. Otherwise speak with the phone voice,
  // joining parts in the same language so it reads as one sentence.
  var CHIME_URL = 'assets/ding.mp3';
  function speakParts(parts, opts) {
    opts = opts || {};
    parts = parts.filter(function (p) { return p && p.text; });
    if (!parts.length) return;
    var chime = opts.chime && S.chime ? [{ text: '', lang: S.lang, url: CHIME_URL, chime: true, grp: opts.grp }] : [];
    if (!S.voice && !opts.force) { if (chime.length) enqueue(chime, false, true); return; }   // directions off: the ding still marks the turn
    lastSaid = parts.map(function (p) { return p.text; }).join(' ');
    var urls = S.natural ? parts.map(function (p) { return clipFor(p.lang, p.text); }) : [];
    var items, base = { story: !!opts.story, stop: !!opts.stop, grp: opts.grp };
    if (S.natural && urls.every(Boolean)) items = parts.map(function (p, i) { return Object.assign({ text: p.text, lang: p.lang, url: urls[i] }, base); });
    else {
      items = [];
      parts.forEach(function (p) {
        var last = items[items.length - 1];
        if (last && last.lang === p.lang) last.text += (/^(zh|ja)$/.test(p.lang) ? '' : ' ') + p.text;
        else items.push(Object.assign({ text: p.text, lang: p.lang, url: null }, base));
      });
    }
    enqueue(chime.concat(items), opts.interrupt, opts.urgent);
  }
  var lastSaid = '';
  function say(text, opts) {
    opts = opts || {};
    speakParts([{ text: text, lang: opts.lang || S.lang }], opts);
  }
  // A cue or story that has not been translated yet is spoken in English with an English voice.
  function sayContent(english, prefix, opts) {
    var m = R.i18n && R.i18n[S.lang], tr = S.lang === 'en' ? english : (m && m[english]);
    var parts = [].concat(prefix == null ? [] : prefix).map(function (p) { return { text: p, lang: S.lang }; });
    parts.push(tr ? { text: tr, lang: S.lang } : { text: english, lang: 'en' });
    speakParts(parts, opts);
  }
  // The full story of a place (written to be heard), played on a tap. Directions and other stops cut in over it.
  function playStory(s) {
    if (storyFor === s.id) { stopSpeech(); return; }
    stopSpeech();
    var was = S.voice; S.voice = true;
    s.story.forEach(function (p) { sayContent(p, null, { story: true }); });
    S.voice = was;
    storyFor = s.id; updateStoryBtn();
  }
  function updateStoryBtn() {
    var b = document.getElementById('story-btn'); if (!b) return;
    var on = storyFor && storyFor === b.dataset.stop;
    b.querySelector('span').textContent = tu(on ? 'Stop the story' : 'Hear the full story');
    b.classList.toggle('playing', !!on);
  }
  // Save this route's recordings and the common lines to the phone so the voice works with no signal.
  function precacheVoice(rt) {
    var Q = rt || R;   // the open route, or a ride a pack link saved
    if (!Q || !navigator.onLine || !S.natural) return;
    var l = S.lang, vm = VOICE[l], urls = [];
    if (!vm) return;
    (Q.voice && Q.voice[l] || []).forEach(function (h) { urls.push('v/' + vm.tag + '/' + h + '.mp3'); });
    (vm.pre || []).forEach(function (h) { urls.push('v/' + vm.tag + '/' + h + '.mp3'); });
    if (l !== 'en' && VOICE.en && Q.voice && Q.voice.en) {
      // English recordings for lines not yet translated
      var m = (Q.i18n && Q.i18n[l]) || {};
      var texts = Q.cues.map(function (c) { return c.n; }).concat(Q.stops.map(function (x) { return x.name; }), Q.stops.map(function (x) { return x.text; }),
        [].concat.apply([], Q.stops.map(function (x) { return x.story || []; })));
      texts.forEach(function (t) { if (t && !m[t]) { var u = clipFor('en', t); if (u) urls.push(u); } });
    }
    var stamp = 'rg.vsave.' + Q.key + '.' + Q.version + '.' + l + '.' + urls.length + '.' + vm.tag;
    if (lsGet(stamp, false)) return;
    fetchAll(urls).then(function (failed) { if (failed < 3) lsSet(stamp, true); });
  }

  // ---------- keeping the phone up to date ----------
  // Recordings live under a folder tag that changes whenever how they are said changes, so a recording saved under an
  // old tag is never played again; clear those out so the phone does not fill up.
  function pruneVoiceCache() {
    if (!window.caches) return;
    var keep = {}; Object.keys(VOICE).forEach(function (l) { keep[VOICE[l].tag] = 1; });
    if (!Object.keys(keep).length) return;
    caches.open('rg-data-v1').then(function (c) {
      return c.keys().then(function (reqs) {
        reqs.forEach(function (q) { var m = /\/v\/([0-9a-f]+)\/[0-9a-f]+\.mp3$/.exec(new URL(q.url).pathname); if (m && !keep[m[1]]) c.delete(q); });
      });
    }).catch(function () {});
  }
  // When the app comes back to the screen (a home screen app can sit in the background for days), and no ride is under
  // way, fetch the latest route and recordings, and load a new version of the app if one has been published.
  // ---------- ride counts (Ben, 17/10/2026) ----------
  // An indicative count for the Ride Guide Settings page: one tick the first time a route is opened on a phone, one when
  // a ride really starts (START_M ridden on the route), and one when it reaches the finish card or is ended early. Each tick is the route, the event, the date and a random id only:
  // nothing about the rider. Ticks wait on the phone until there is signal. Staff check links and test drives never count.
  // The counter (a Google Apps Script bound to one sheet) counts each id once, so a resent tick is harmless.
  // Where rides drop off (Ben, 30/12/2026): a started ride also sends pass25, pass50 and pass75, and leave and back each
  // time the rider leaves the app or comes back. Their ids carry the same random ride number after the first letter.
  var COUNT_URL = '__COUNT_URL__';
  function rid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  var countBusy = false;
  function sendCounts() {
    var q = lsGet('rg.countq', []);
    if (countBusy || !q.length || !navigator.onLine || !/^https:/.test(COUNT_URL)) return;
    countBusy = true;
    var batch = q.slice(0, 20);
    fetch(COUNT_URL, { method: 'POST', mode: 'no-cors', keepalive: true, body: JSON.stringify(batch) }).then(function () {
      var ids = batch.map(function (t) { return t.id; });
      lsSet('rg.countq', lsGet('rg.countq', []).filter(function (t) { return ids.indexOf(t.id) < 0; }));
      countBusy = false;
      if (lsGet('rg.countq', []).length) sendCounts();   // the rest, and any tick added while this was sending
    }, function () { countBusy = false; });
  }
  function countTick(event, id) {
    if (CHECK || ride.sim || !R || !R.slug) return;
    var q = lsGet('rg.countq', []);
    if (q.some(function (t) { return t.id === id; })) return;
    q.push({ s: R.slug, e: event, d: today(), id: id });
    // a long queue (no signal for a long time) drops the leave and back ticks first, never the starts and finishes
    for (var i = 0; q.length > 200 && i < q.length;) { if (q[i].e === 'leave' || q[i].e === 'back') q.splice(i, 1); else i++; }
    lsSet('rg.countq', q.slice(-200));
    sendCounts();
  }
  function countOpen() {
    if (CHECK || !R) return;
    var seen = lsGet('rg.counted', {});
    if (seen[R.slug]) return;
    seen[R.slug] = rid(); lsSet('rg.counted', seen);
    countTick('open', 'o' + seen[R.slug]);
  }
  window.addEventListener('online', sendCounts);

  // Never during a ride: nothing changes under a rider.
  var lastFresh = Date.now();
  function refreshFromServer() {
    if (!navigator.onLine || ride.active || Date.now() - lastFresh < 10 * 60 * 1000) return;
    lastFresh = Date.now();
    fetch('./', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
      var m = /app\.js\?v=(\w+)/.exec(html);
      if (m && m[1] !== BUILD && m[1] !== '__BUILD__' && !ride.active) {
        try { sessionStorage.setItem('rg.reopen', R ? R.key : ''); } catch (e) {}
        location.reload();
        return true;
      }
    }).catch(function () {}).then(function (reloading) {
      if (reloading) return;
      fetchJson('voice.json?v=' + BUILD).then(function (m) { setVoiceManifest(m); lsSet('rg.voice', m); pruneVoiceCache(); }).catch(function () {}).then(function () {
        if (!R || ride.active) return;
        var key = R.key, before = JSON.stringify(lsGet('rg.route.' + key, null));
        return fetchJson('r/' + key + '.json').then(function (data) {
          if (ride.active || !R || R.key !== key) return;
          var changed = JSON.stringify(data) !== before;
          storeRoute(key, data);
          if (changed) {
            R = data; R.key = key;
            setRouteClips(); applyRouteSettings(); applyBrand(); applyStaticText();
            addRouteLayers(); addMarkers(); renderRoute(); saveOffline();
          }
          precacheVoice();
        });
      }).catch(function () {});
    });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refreshFromServer(); });

  // ---------- wake lock ----------
  // The screen always stays on during a ride (Ben, 16/10/2026): a locked phone stops the directions, so there is no switch.
  // The browser's Screen Wake Lock is what stops the phone locking itself. The browser can take it back at any time
  // (the page was hidden, the page went full screen on some phones, the phone decided to), so it is asked for again
  // whenever it is found missing (13/11/2026): when it is released, when the page comes back or changes full screen, on
  // every GPS reading (at most every WAKE_RETRY_MS after a refusal) and on every tap. A tap matters: some phones only
  // grant it again from a tap after the page has been away. Before this it was only asked for at Start riding and when
  // the page came back, so a lock lost any other way stayed lost and the phone locked itself mid ride.
  // Once the ride is finished it is let go, so a phone left showing the finish card can lock as usual.
  var wakeLock = null, wakeAsking = 0, wakeRefusedAt = 0, WAKE_RETRY_MS = 10000;
  function wantWake() { return ride.active && !ride.paused && !ride.finished; }
  function requestWake(fromTap) {
    if (wakeLock || !wantWake() || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (wakeAsking && Date.now() - wakeAsking < WAKE_RETRY_MS) return;   // already asking (an answer that never comes is given up on)
    if (!fromTap && wakeRefusedAt && Date.now() - wakeRefusedAt < WAKE_RETRY_MS) return;
    var p;
    try { p = navigator.wakeLock.request('screen'); } catch (e) { wakeRefusedAt = Date.now(); return; }
    wakeAsking = Date.now();
    p.then(function (l) {
      wakeAsking = 0; wakeRefusedAt = 0;
      if (!wantWake()) { try { l.release(); } catch (e) {} return; }
      wakeLock = l;
      l.addEventListener('release', function () { if (wakeLock === l) wakeLock = null; setTimeout(requestWake, 250); });
    }, function () { wakeAsking = 0; wakeRefusedAt = Date.now(); });
  }
  function releaseWake() { var l = wakeLock; wakeLock = null; if (l) { try { l.release(); } catch (e) {} } }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { requestWake(); if (ride.active && ride.fix) { updateMe(); updateDone(true); } } });
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) { document.addEventListener(ev, function () { requestWake(); }); });
  // Back from a locked screen or another app mid ride: say plainly that directions stopped while it was away.
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); noteLeave(); if (ride.active) saveProgress(true); return; }
    noteBack();
    if (hiddenAt && ride.active && !ride.paused && !ride.finished && Date.now() - hiddenAt > 15000) {
      var t = tu('Directions stopped while your phone was locked. Keep this screen open while you ride.');
      banner(t, 'caution', 12000); say(t, { interrupt: true });
    }
    hiddenAt = 0;
  });

  // ---------- riding engine ----------
  var ride = { active: false, zoom: 16, d: 0, locked: false, off: false, offCount: 0, onCount: 0, lastOffSay: 0, follow: true,
    paused: false, cueState: {}, shown: {}, watch: null, fix: null, backCount: 0, lastTouch: Date.now(), sim: null, finished: false };

  function progressKey() { return 'rg.progress.' + R.key; }
  // Saved every few seconds, not on every GPS reading (13/11/2026, battery: a write to the phone's storage each second
  // adds up over a long ride). Saved at once when it matters: start, pause, resume, a direction or stop just given, and
  // the page being hidden or closed.
  var SAVE_EVERY_MS = 5000, savedAt = 0, savedSig = '';
  function saveProgress(now) {
    if (ride.sim || !R) return;
    var sig = JSON.stringify([ride.cueState, ride.shown, ride.paused]);
    if (!now && sig === savedSig && Date.now() - savedAt < SAVE_EVERY_MS) return;
    savedAt = Date.now(); savedSig = sig;
    lsSet(progressKey(), { d: ride.d, ts: Date.now(), shown: ride.shown, cueState: ride.cueState, version: R.version, paused: ride.paused, ridden: ride.ridden || 0, missed: ride.missed || 0, started: ride.started || 0, quarter: ride.quarter || 0, trips: ride.trips || 0, away: !!ride.away, skipped: ride.skipped || 0, rid: ride.rid, join: R.joined || 0 });
  }
  window.addEventListener('pagehide', function () { noteLeave(); if (ride.active) saveProgress(true); });
  window.addEventListener('pageshow', function (e) { if (e.persisted && document.visibilityState === 'visible') noteBack(); });

  function startRide(resume) {
    if (R.base) useJoin(0);
    lsDel('rg.approach');
    ride.active = true; ride.finished = false; ride.dgTest = false; ride.dgTestRec = null; ride.follow = true; ride.off = false; ride.offCount = 0; ride.onCount = 0; ride.backCount = 0;
    var p = resume ? lsGet(progressKey(), null) : null;
    ride.prevD = null; ride.saidStart = false; ride.paused = false;
    if (p && p.version === R.version && p.join > 0 && isLoop(R)) useJoin(p.join);   // a ride joined part way round the loop
    if (p && p.version === R.version) { ride.d = p.d; ride.shown = p.shown || {}; ride.cueState = p.cueState || {}; ride.locked = false; ride.paused = !!p.paused; ride.ridden = p.ridden || 0; ride.missed = p.missed || 0; ride.started = p.started || 0; ride.quarter = p.quarter || 0; ride.trips = p.trips || 0; ride.away = !!p.away; ride.skipped = p.skipped || 0; ride.resumed = true; ride.rid = p.rid || rid(); }
    else { ride.d = 0; ride.shown = {}; ride.cueState = {}; ride.locked = false; ride.ridden = 0; ride.missed = 0; ride.started = 0; ride.quarter = 0; ride.trips = 0; ride.away = false; ride.skipped = 0; ride.resumed = false; ride.rid = rid(); }
    ride.gapEst = 0; ride.startFrom = null; ride.startFar = 0; ride.keepOn = false; clearTimeout(ride.homeTimer);
    ride.backRun = 0; ride.saidBack = false; ride.lastPos = null; ride.lastFixT = 0; ride.mb = null; ride.jump = null; ride.tipHold = 0;
    ride.pastCue = null; ride.anchor = null; ride.lastTouch = Date.now();
    show('ride');
    updateFollowBtn(); updateVoiceBtn();
    // Speaking once inside the tap unlocks speech on iPhone.
    say(ride.paused ? tu('Your ride is paused. Tap Resume when you are ready to keep going.')
      : tu(resume ? 'Welcome back. Picking up where you left off.' : "Let's ride. Follow the line on the map and listen for directions."), { interrupt: true });
    // The browser stops GPS and speech when the phone locks. Riders are told by the red "Do not lock your screen" card
    // that comes up from Start riding (openLockNote); the spoken line that used to follow here was dropped for it
    // (Ben, 13/11/2026).
    updatePauseBtn();
    requestWake(true);
    enterFullscreen();
    startGps();
    renderRide();
    saveProgress(true);
    ride.zoom = 16;
    if (map) setTimeout(function () { var c = ride.fix ? [ride.fix.lng, ride.fix.lat] : pointAt(ride.d); lastCentre = null; map.easeTo(viewAt(c[1], c[0], true, routeBearingAt(ride.d))); }, 80);
  }
  // Full screen while riding (Ben, 10/11/2026): the ride screen never scrolls, so the browser keeps its address bar.
  // Android and desktop browsers hide it from the Start riding tap; iPhone can't (only a home screen icon does).
  function enterFullscreen() {
    var d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen;
    if (!f || isStandalone() || document.fullscreenElement || document.webkitFullscreenElement) return;
    try { var r = f.call(d, { navigationUI: 'hide' }); if (r && r.catch) r.catch(function () {}); } catch (e) {}
  }
  function exitFullscreen() {
    var x = document.exitFullscreen || document.webkitExitFullscreen;
    if (!x || !(document.fullscreenElement || document.webkitFullscreenElement)) return;
    try { var r = x.call(document); if (r && r.catch) r.catch(function () {}); } catch (e) {}
  }
  function endRide(opts) {
    var early = !!(opts && opts.early);
    // how much of the route was ridden, for Do Good on an early end, stretches the phone missed included (a test drive's
    // ride is simulated, so its place counts)
    if (early && !ride.paused) noteGap();
    var share = R && R.distance ? Math.min(1, (ride.dgTest ? ride.d : riddenAll()) / R.distance) : 0;
    if (early && ride.started && !ride.finished) countTick('end', 'e' + ride.rid);
    ride.active = false; ride.paused = false; stopGps(); stopSim(); releaseWake(); hideSaver(); updatePauseBtn(); exitFullscreen();
    stopSpeech();
    if (R.base) useJoin(0);
    lsDel(progressKey());
    ride.d = 0; updateDone();
    openRoute();
    if (early) setTimeout(function () { openEnded(share); }, 350);
  }
  // Pause: the rider is taking a break or leaving the route on purpose. Position still shows on the map,
  // but directions, off route warnings, stops, offers and the finish are all held, and the screen may sleep.
  function pauseRide() {
    if (!ride.active || ride.paused) return;
    noteGap();
    ride.paused = true; ride.off = false; ride.offCount = 0; ride.onCount = 0;
    stopSpeech();
    say(tu('Ride paused. Directions are off until you tap Resume.'), { interrupt: true });
    releaseWake(); hideSaver(); updatePauseBtn(); renderRide(); saveProgress(true);
  }
  function resumeRide() {
    if (!ride.active || !ride.paused) return;
    ride.paused = false; ride.off = false; ride.offCount = 0; ride.onCount = 0; ride.backCount = 0; ride.lastTouch = Date.now(); ride.anchor = null;
    ride.lastFixT = 0;   // time spent paused is not a stretch of riding the phone missed
    say(tu('Ride resumed.'), { interrupt: true });
    requestWake(true); updatePauseBtn(); renderRide(); saveProgress(true);
    ride.follow = true; updateFollowBtn();
    if (map && ride.fix) { lastCentre = null; followMap(ride.fix.lat, ride.fix.lng, true); }
  }
  function updatePauseBtn() {
    var b = $('pause-btn'); if (!b) return;
    b.classList.toggle('resume', !!ride.paused);
    $('pause-label').textContent = ride.paused ? tu('Resume') : tu('Pause');
    $('pause-ico').innerHTML = ride.paused ? '<path d="M7 4l12 8-12 8z"/>' : '<path d="M9 5v14M15 5v14"/>';
  }
  function startGps() {
    stopGps();
    if (!('geolocation' in navigator)) { banner(tu('This phone cannot share its location, so directions will not follow you.'), 'caution'); return; }
    ride.watch = navigator.geolocation.watchPosition(onFix, function (err) {
      if (err.code === 1) locBanner(tu('Location is blocked for this page. Tap here for how to turn it on.'));
      else if (err.code === 2) {
        // "No position" from a phone that has been giving readings is a GPS blip (under trees, between buildings), not
        // location turned off: the banner said it was off, and lit the screen for the blackout time, on every blip.
        // It is only shown if no reading follows within LOC_QUIET_MS (13/11/2026). With no reading yet, it shows at once.
        // One wait per quiet spell: a phone that repeats the error every second must not keep pushing the wait back
        // (the banner would then never come up). Once a spell has been told, each further error shows it at once.
        var seen = ride.fix ? ride.fix.t : 0, q = ride.locQuiet, off = function () { locBanner(tu('Location is off on this phone. Tap here for how to turn it on.')); };
        if (!seen || (q && q.seen === seen && q.told)) off();
        else if (!q || q.seen !== seen) {
          clearTimeout(ride.locOffTimer);
          q = ride.locQuiet = { seen: seen, told: false };
          ride.locOffTimer = setTimeout(function () {
            if (ride.active && !ride.paused && ride.watch != null && ride.fix && ride.fix.t === seen) { q.told = true; off(); }
          }, LOC_QUIET_MS);
        }
      }
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    // no blue dot after 20 seconds (12/11/2026): say so and offer the steps
    clearTimeout(ride.noFixTimer);
    ride.noFixTimer = setTimeout(function () {
      if (ride.active && !ride.sim && !ride.paused && !ride.fix) locBanner(tu('Can\'t see the blue dot? Location doesn\'t seem to be on. Tap here for how to turn it on.'));
    }, 20000);
  }
  var LOC_QUIET_MS = 8000;
  function locBanner(text) { ride.locBanner = true; banner(text, 'caution', 0, function () { ride.locBanner = false; openLocHelp(); }); }
  function stopGps() { clearTimeout(ride.noFixTimer); clearTimeout(ride.homeTimer); clearTimeout(ride.locOffTimer); ride.locQuiet = null; if (ride.watch != null) { try { navigator.geolocation.clearWatch(ride.watch); } catch (e) {} ride.watch = null; } }

  function onFix(pos) {
    if (!ride.active) return;
    var c = pos.coords, acc = c.accuracy || 30;
    ride.fix = { lat: c.latitude, lng: c.longitude, acc: acc, heading: c.heading, speed: c.speed, t: Date.now() };
    if (ride.locBanner) { ride.locBanner = false; $('banner').hidden = true; }
    updateMe();
    if (ride.paused) { followMap(c.latitude, c.longitude); return; }
    requestWake();   // the phone may have taken the screen wake lock back: ask again (does nothing while it is held)
    if (acc > 80) return;   // too vague to use
    noteMoved(c);
    // single track stretches (R.loose, from the build): hand-drawn lines through twisty trails can sit well off the
    // real trail, so allow more room before "off route" and never call switchbacks "riding backwards"
    var trail = ride.locked && (R.loose || []).some(function (s) { return ride.d >= s[0] && ride.d <= s[1]; });
    var tol = trail ? TRAIL_ROOM : Math.max(CFG.offRoute.metres * 0.7, Math.min(CFG.offRoute.metres, acc + 15));
    // the whole route is only searched when it is needed (not yet on the route, or not on the stretch just ridden):
    // a search of every point once a second is the app's main work per reading (27/10/2026, battery)
    var candMemo = null;
    function cands() { return candMemo || (candMemo = candidates(c.latitude, c.longitude, tol)); }
    var pick = null;
    // Resumed an earlier ride but standing at the start (a loop's start and finish are the same spot): start fresh,
    // so an old ride left near the finish can never end the new one straight away (Ben, 16/10/2026).
    if (ride.resumed && !ride.locked && ride.d > R.distance * 0.5 && cands().list.length && cands().list.some(function (p) { return p.d < 300; })) {
      ride.d = 0; ride.shown = {}; ride.cueState = {}; ride.ridden = 0; ride.missed = 0; ride.started = 0; ride.quarter = 0; ride.trips = 0; ride.away = false; ride.skipped = 0; ride.resumed = false; ride.rid = rid();
    }
    noteBack();   // the app was closed part way and the rider has carried on with the same ride
    // Once riding, the next position is looked for first just behind and ahead of the last one (Ben, 26/10/2026: on the
    // Mt Tinbeerwah up and back, one wobbly fix near the top matched the way up instead of the way down and the app then
    // said "riding backwards" all the way down). Only when the rider is not on that stretch is the whole route searched,
    // and a jump to a far part of the route is taken only once a second fix agrees.
    // expected advance since the last fix: the phone's speed (or about 4 m a second) for the time since, at least 5 m
    var dt = ride.lastFixT ? Math.min(30, (Date.now() - ride.lastFixT) / 1000) : 1;
    noteGap();
    ride.lastFixT = Date.now();
    var adv = Math.max(5, Math.min(250, (c.speed != null && c.speed >= 0 ? c.speed : 4) * dt));
    var mb = null;
    if (ride.lastPos) {
      var moved = hav(ride.lastPos[0], ride.lastPos[1], c.latitude, c.longitude);
      if (moved >= 8) { mb = bearing(ride.lastPos[0], ride.lastPos[1], c.latitude, c.longitude); ride.lastPos = [c.latitude, c.longitude]; ride.mb = mb; }
      else mb = moved >= 3 ? ride.mb : null;
    } else ride.lastPos = [c.latitude, c.longitude];
    var held = false, cont = ride.locked ? nearIn(c.latitude, c.longitude, ride.d - 30, ride.d + Math.max(150, adv * 3), tol, ride.d + adv, mb) : null;
    if (cont) {
      pick = cont; ride.jump = null;
      // back after a gap at the spot the rider left off (a cafe stop): nothing was missed. Not near the finish, where a loop also starts.
      if (ride.gapEst && finishAway() > BACK_M * 2) { ride.missed = Math.max(0, ride.missed - ride.gapEst); ride.gapEst = 0; }
    }
    else if (cands().list.length) {
      var expect = ride.d + 15;
      cands().list.forEach(function (p) {
        var cost = (p.d >= ride.d - 30 ? Math.abs(p.d - expect) : (ride.d - p.d) * 4) + (ride.locked && against(p.i, mb) ? 1500 : 0);
        if (!ride.locked && ride.d === 0) cost = p.d;   // first fix: earliest point of the route
        p.cost = cost;
        if (!pick || cost < pick.cost) pick = p;
      });
      if (pick && ride.locked && (pick.d - ride.d > 300 || pick.d - ride.d < -60)) {
        var j = ride.jump;
        if (j && Math.abs(pick.d - j.d) < 200 && Date.now() - j.t < 30000) ride.jump = null;
        else { ride.jump = { d: pick.d, t: Date.now() }; pick = null; held = true; }
      }
    }
    if (pick && ride.locked) {
      var g = tipGuard(pick, c.latitude, c.longitude, tol);
      if (!g) { pick = null; held = true; }
      else { if (g.mirrored) { ride.jump = null; if (g.d > ride.d) ride.backRun = 0; } pick = g; }
    }
    // first lock part way round a loop: the ride starts here and ends back here (Ben, 20/10/2026)
    if (pick && !ride.locked && !ride.resumed && ride.d === 0 && !ride.sim && !CHECK && !R.base && isLoop(R) && pick.d > JOIN_MIN && pick.d < R.distance - JOIN_MIN) {
      useJoin(pick.d); pick.d = 0;
      say(tu('Starting from here. You will ride the whole loop and finish back here.'), { interrupt: true });
    }
    if (pick) {
      // riding backwards: the position along the route has gone down steadily for about 150 m. On out and back rides the
      // way back is a later part of the route, so riding back the right way still counts as going forward.
      if (ride.locked && !trail && pick.d < ride.d - 2) ride.backRun += ride.d - pick.d;
      else if (pick.d > ride.d + 5) { ride.backRun = 0; ride.saidBack = false; }
      // distance actually ridden on this phone: forward progress only, ignoring jumps
      if (ride.locked && pick.d > ride.d) {
        var fwd = pick.d - ride.d;
        if (fwd < 250) ride.ridden = (ride.ridden || 0) + fwd;
        // turned back early on an up and back: the way back starts here, and the part never ridden is not a missed stretch
        else if (!pick.mirrored) { ride.missed = Math.max(0, (ride.missed || 0) - (ride.gapEst || 0)) + fwd; ride.gapEst = 0; }   // the real length of the stretch, in place of the guess from the time
      }
      // carried on after the app was closed: the stretch ridden with it closed counts towards the quarters only
      if (!ride.locked && ride.resumed && pick.d > ride.d) ride.skipped = (ride.skipped || 0) + pick.d - ride.d;
      noteStart(c, acc);
      ride.d = pick.d; ride.locked = true;
      ride.offCount = 0;
      if (ride.off) { ride.onCount++; if (ride.onCount >= 2) { ride.off = false; ride.onCount = 0; say(tu('Back on route.'), { interrupt: true }); } }
      if (ride.backRun >= 150 && !ride.saidBack) { ride.saidBack = true; say(tu('You may be riding the route backwards. Check the arrows on the line.'), { interrupt: true }); }
    } else if (held) {
      ride.offCount = 0;   // on the line somewhere else: wait for the next fix before moving there
    } else if (!ride.locked) {
      // not on the route yet: guide to the start instead of calling it "off route"
      var toStart = hav(c.latitude, c.longitude, R.track.lat[0], R.track.lng[0]);
      ride.toLine = isLoop(R) && cands().nearest ? cands().nearest.dist : null;
      if (!ride.saidStart) {
        ride.saidStart = true;
        if (ride.toLine != null && !ride.sim) say(fmt(tu('The route is {dist} away. Ride to the line on the map and the directions start where you join it.'), { dist: distParts(ride.toLine).say }));
        else say(fmt(tu('The start of the route is {dist} away. Head to the green marker.'), { dist: distParts(toStart).say }));
        if (toStart > 3000 && !ride.sim) banner(tu('You are a long way from this route.'), 'caution', 12000);
      }
    } else {
      ride.onCount = 0;
      ride.offCount++;
      var away = cands().nearest ? cands().nearest.dist : 0;
      if (!ride.off && ride.offCount >= CFG.offRoute.readings) {
        ride.off = true; ride.lastOffSay = Date.now();
        say(tu("You're off the route. Please use the map on your screen to make your way back to the route line. If you're taking a break, tap Pause."), { interrupt: true });
      } else if (ride.off && Date.now() - ride.lastOffSay > CFG.offRoute.repeatSeconds * 1000) {
        ride.lastOffSay = Date.now();
        say(fmt(tu("You're still off the route. The route line is {dist} away."), { dist: distParts(away).say }));
      }
      ride.offAway = away;
    }
    checkCues(); checkStops(); checkOffers(); noteQuarters(); checkFinish();
    renderRide();
    followMap(c.latitude, c.longitude);
    saveProgress();
    saverTick();
  }

  // The map follows the rider (Ben, 26/10/2026). Moving the map by hand stops it following; it picks up again by itself
  // 15 seconds after the last touch (or straight away with the locate button). To save battery the map is not moved
  // while battery saver has the screen blacked out or the page is hidden, nor for moves of a few metres.
  // Battery (13/11/2026): the map steps to each new position, one frame per GPS reading. It used to glide there over
  // 0.8 of a second, which with a reading every second kept the map redrawing about 60 times a second for the whole
  // ride. Only a change of direction is eased (TURN_MS), so the map still turns smoothly at a corner.
  var REFOLLOW_MS = 15000, lastCentre = null, FAR_CUE = 2000, TURN_MS = 350;
  function followMap(lat, lng, force) {
    if (!map) return;
    if (!ride.follow && ride.active && ride.mapTouch && Date.now() - ride.mapTouch > REFOLLOW_MS && sheetOpen() === false) { ride.follow = true; updateFollowBtn(); force = true; }
    if (!ride.follow) return;
    if (!$('saver').hidden || document.visibilityState !== 'visible') { lastCentre = null; return; }
    if (!force && lastCentre && hav(lat, lng, lastCentre[0], lastCentre[1]) < 4) return;
    lastCentre = [lat, lng];
    var v = viewAt(lat, lng, force);
    if (!force) v.duration = Math.abs(((v.bearing - map.getBearing()) + 540) % 360 - 180) > 0.5 ? TURN_MS : 0;
    map.easeTo(v);
  }
  // Map direction (Ben, 4/11/2026: riders expected the map to turn the way they were facing). By default the map turns so
  // the way the rider is going is at the top, like a bike computer; "North at the top" is a choice in Settings and on the
  // compass button. While on the route the direction comes from the route line just ahead, which stays steady on a bar
  // mount; off the route from the way the rider has been moving. It is held while stopped or paused and only turns for a
  // change of more than TURN_MIN degrees, so GPS wobble never sets it swinging. The phone's compass is not used: on iPhone
  // a web page needs a permission prompt for it, and on a handlebar it swings with every steering movement.
  var TURN_MIN = 15, AHEAD_SHIFT = 0.14;
  function routeBearingAt(d) {
    if (!R) return null;
    var a = pointAt(Math.max(0, d - 5)), b = pointAt(Math.min(R.distance, d + 25));
    return hav(a[1], a[0], b[1], b[0]) > 5 ? bearing(a[1], a[0], b[1], b[0]) : null;
  }
  function travelBearing() {
    if (!ride.active || ride.paused || !ride.fix) return null;
    var f = ride.fix;
    if (f.speed != null && f.speed >= 0 && f.speed < 1) return null;   // stopped: hold the map still
    if (ride.locked && !ride.off && (ride.backRun || 0) < 30) { var rb = routeBearingAt(ride.d); if (rb != null) return rb; }
    if (ride.mb != null) return ride.mb;
    if (f.heading != null && !isNaN(f.heading) && (f.speed || 0) > 1) return f.heading;
    return null;
  }
  function mapBearing(want) {
    if (S.mapUp !== 'travel') return 0;
    var cur = map.getBearing(), t = want != null ? want : travelBearing();
    if (t == null) return cur;
    return Math.abs(((t - cur) + 540) % 360 - 180) < TURN_MIN ? cur : t;
  }
  // camera for following the rider: in travel mode the rider sits a little below the middle, so more of the way ahead shows
  function viewAt(lat, lng, now, want) {
    var h = map.getContainer().clientHeight || 600;
    return { center: [lng, lat], zoom: ride.zoom, bearing: mapBearing(want), duration: now ? 0 : 800,
      offset: [0, S.mapUp === 'travel' && ride.active ? Math.round(h * AHEAD_SHIFT) : 0] };
  }
  function updateCompass() {
    var b = $('btn-compass'); if (!b || !map) return;
    var n = b.querySelector('.needle'); if (n) n.style.transform = 'rotate(' + (-map.getBearing()) + 'deg)';
  }
  function setMapUp(v, tell) {
    S.mapUp = v; saveSettings('mapUp');
    var b = $('btn-compass'); if (b) b.setAttribute('aria-pressed', String(v === 'travel'));
    if (tell) banner(tu(v === 'travel' ? 'The map now turns with you.' : 'North is now at the top of the map.'), 'info', 3000);
    if (map && ride.active && ride.fix) { ride.follow = true; updateFollowBtn(); lastCentre = null; followMap(ride.fix.lat, ride.fix.lng, false); }
    else if (map && v === 'north') map.easeTo({ bearing: 0, duration: 400 });
  }
  function nextCueIndex() {
    for (var i = 0; i < R.cues.length; i++) if (R.cues[i].d > ride.d - 8 && !(ride.cueState[i] >= 2 && R.cues[i].d < ride.d + 5)) return i;
    return -1;
  }
  function checkCues() {
    if (ride.off || !ride.locked) return;
    // a cue passed between two fixes (fast riding or a slow GPS) is still announced if it was only just passed
    var prev = ride.prevD == null ? ride.d : ride.prevD;
    ride.prevD = ride.d;
    R.cues.forEach(function (c, k) {
      if ((ride.cueState[k] || 0) >= 2 || c.d > ride.d - 8 || c.d < prev - 8) return;
      ride.cueState[k] = 2;
      // on single track the position can jump forward when the rider comes back onto the drawn line: still say the turn
      var late = (R.loose || []).some(function (s) { return c.d >= s[0] && c.d <= s[1]; }) ? 150 : 45;
      if (ride.d - c.d < late || nearCue(c)) turnCall(c, k);
    });
    var i = nextCueIndex(); if (i < 0) return;
    var c = R.cues[i], dist = c.d - ride.d, st = ride.cueState[i] || 0;
    var prevD = i > 0 ? R.cues[i - 1].d : -1000;
    var danger = c.t === 'danger';
    var A = CFG.announce, prepAt = danger ? A.cautionWarningMetres : A.firstWarningMetres;
    if (c.after && st < 1 && dist <= prepAt && dist > A.turnMetres + 25) { ride.cueState[i] = 1; return; }   // a turn around at a stop: no early warning
    if (st < 1 && dist <= prepAt && dist > A.turnMetres + 25 && (c.d - prevD) > A.skipFirstWarningIfCuesCloserThanMetres) {
      ride.cueState[i] = 1;
      var said = Math.max(dist, 20);
      var pre = fmt(tu('In {dist},'), { dist: distParts(said).say });
      // dropped if, by the time it would be spoken, the distance is well out or the turn is close (the turn call covers it)
      var grp = { stale: function () { var left = c.d - ride.d; return (ride.cueState[i] || 0) >= 2 || left <= A.turnMetres + 10 || Math.abs(said - left) > Math.max(40, said * 0.35); } };
      sayContent(c.n, danger ? [tu('Caution.'), pre] : pre, { urgent: true, grp: grp });
    } else if (st < 2 && dist <= A.turnMetres) {
      ride.cueState[i] = 2;
      // turning around at a stop: read the stop first, so the turn around is the next thing the rider hears
      if (c.after && !ride.shown[c.after]) { var at = R.stops.filter(function (x) { return x.id === c.after; })[0]; if (at) announceStop(at); }
      turnCall(c, i);
      var nx = R.cues[i + 1];
      if (nx && !nx.after && nx.d - c.d < A.mergeNextCueWithinMetres) { ride.cueState[i + 1] = 1; sayContent(nx.n, tu('Then'), { urgent: true }); }
    }
  }
  // At the turn: a soft ding, then the "here" version of the direction ("Turn right here onto Flynn Road."). A language
  // without a translation of the "here" version says the direction as written. Dropped if the rider is already well past.
  function turnLine(c) {
    if (!c.h) return c.n;
    if (S.lang === 'en') return c.h;
    var m = R.i18n && R.i18n[S.lang];
    return m && m[c.h] ? c.h : c.n;
  }
  // At the far end of an up and back the way out and the way back are side by side, so one wobbly fix can put the rider
  // 100 m or more past the turn around while they are still standing at it (26/10/2026: the U-turns on Hill Road and at
  // the Mt Tinbeerwah lookout were sometimes never said). A direction the rider is still close to is said however far
  // along the route the fix has moved.
  function nearCue(c) {
    if (!ride.fix) return false;
    var p = pointAt(c.d);
    return hav(ride.fix.lat, ride.fix.lng, p[1], p[0]) < 60;
  }
  function turnCall(c, i) {
    var danger = c.t === 'danger';
    // a direction read straight after a stop (c.after) waits for the stop's words, so it is kept for longer
    var grp = { stale: function () { return ride.d - c.d > (c.after ? 300 : 40) && !nearCue(c); } };
    // the ding marks a turn: not the opening line, a finish line or a note
    var turn = !danger && (!!c.h || (c.t && c.t !== 'generic'));
    sayContent(danger ? c.n : turnLine(c), danger ? tu('Caution.') : null, { urgent: true, chime: turn, grp: grp });
    return grp;
  }
  var FACILITY = { toilet: 1, food: 1, drink: 1, service: 1 };   // on the map and in the Stops list, never popped up or spoken
  var TRAIL_ROOM = 150;   // metres from the line allowed on single track before "off route" (15/10/2026)
  function checkStops() {
    if (!ride.fix) return;
    R.stops.forEach(function (s) {
      if (FACILITY[s.kind] || s.kind === 'finish') return;
      var near = hav(ride.fix.lat, ride.fix.lng, s.lat, s.lng);
      var cw = CFG.stops.cautionWarningMetres, tr = CFG.stops.triggerMetres;
      var key = s.id, trigger = false;
      if (s.kind === 'caution') {
        // a caution is read on each pass the build chose (s.ds: every pass, or only the downhill ones for a hill warning)
        (s.ds || [s.d]).forEach(function (d, k) {
          var kk = k ? s.id + ':' + k : s.id;
          if (!trigger && !ride.shown[kk] && d - ride.d < cw && d - ride.d > -30 && near < cw + 50) { trigger = true; key = kk; }
        });
      } else if (!ride.shown[s.id]) {
        var along = Math.abs(s.d - ride.d);   // s.d is the one pass this stop is read on
        trigger = s.off ? (along < 40 && s.off < 1000)      // a stop off the route: show it as the rider passes the nearest point
          : (near < tr && along < tr * 2);
      }
      if (!trigger) return;
      ride.shown[key] = 1;
      if (s.kind === 'caution') {
        // a caution with notes (ferry, beach access) opens its card so the notes are on screen, even over another stop
        banner(tc(s.name), 'caution', 12000, s.text ? function () { openStop(s); } : null);
        if (s.text) { openStop(s, true); ride.autoSheet = { at: Date.now() }; }
        sayContent(s.name, tu('Caution.'), { urgent: true });
        if (s.text) sayContent(s.text, null, { stop: true });   // a warning's details are always read, even with stop stories turned off; a direction can cut in
      } else announceStop(s);
    });
  }
  function announceStop(s) {
    ride.shown[s.id] = 1;
    var poi = !s.plain && s.kind !== 'turn';
    // Point of interest stories off: points of interest are not announced at all, no card and nothing spoken. They stay
    // on the map and in the Stops list. Welcome or briefing pins and turnarounds are not points of interest and are
    // always read; cautions never come here (Ben, 15/10/2026).
    if (poi && !S.stories) return;
    if (!sheetOpen()) { openStop(s, true); ride.autoSheet = { at: Date.now() }; }
    // welcome pins and turnarounds are read as they are; other stops get "You have reached a point of interest."
    if (poi) say(tu('You have reached a point of interest.'), { stop: true });
    sayContent(s.name, null, { stop: true });
    if (s.text) sayContent(s.text, null, { stop: true });
  }
  // A short pop-up over the current screen, closed with OK or a tap outside it
  function notice(title, paras) {
    var old = document.getElementById('notice'); if (old) old.remove();
    var ov = el('div', { class: 'notice-scrim', id: 'notice' });
    var card = el('div', { class: 'notice', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'notice-title' });
    card.appendChild(el('h3', { id: 'notice-title', text: title }));
    paras.forEach(function (p) { card.appendChild(el('p', { text: p })); });
    var ok = el('button', { class: 'btn primary full', type: 'button', text: tu('OK') });
    function close() { ov.remove(); }
    ok.addEventListener('click', close);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    card.appendChild(ok); ov.appendChild(card); document.body.appendChild(ov);
    setTimeout(function () { ok.focus(); }, 50);
  }
  function explainStories() {
    if (S.stories) notice(tu('Point of interest stories on'), [
      tu('As you reach each point of interest, its card opens and you hear its name and a short overview.'),
      tu('Want more? Tap Hear the full story on the card, where there is one, for the longer story of that place.'),
      tu('Directions and safety warnings are always spoken.')]);
    else notice(tu('Point of interest stories off'), [
      tu('Points of interest are no longer announced: no card pops up and nothing is read out as you pass them.'),
      tu('They stay on the map and in the Stops list. Tap one any time to read about it or hear its story.'),
      tu('Directions and safety warnings are still spoken.')]);
  }
  function checkOffers() {
    if (!ride.fix) return;
    offerPlaces().forEach(function (g) {
      var o = g[0], id = 'offer-' + o.id;
      if (o.list) return;   // Offers list only: never pops up or spoken (Ben, 30/10/2026)
      if (o.fin) {
        // for the end of the ride: brought up in the last 1.5 km, never at the start. A ride joined part way round the
        // loop brings it up when passing the partner instead (Land and Sea is over the road from the shop).
        if (ride.shown[id]) return;
        if (R.base ? (ride.d < 800 || hav(ride.fix.lat, ride.fix.lng, o.lat, o.lng) > 400) : (R.distance - ride.d > 1500 || ride.d < R.distance * 0.5)) return;
        ride.shown[id] = 1; ride.shown.finOffers = 1; addMarkers();
        banner(fmt(tu('Rider offer when you get back: {name}'), { name: o.partner }), 'offer', 15000, function () { openOffers(g); });
        say(fmt(tu('Rider offer when you get back: {name}'), { name: o.partner }));
        return;
      }
      if (ride.shown[id] || o.d == null || o.d < 300) return;
      if (hav(ride.fix.lat, ride.fix.lng, o.lat, o.lng) < 150) {
        ride.shown[id] = 1;
        banner(fmt(tu('Rider offer nearby: {name}'), { name: o.partner }), 'offer', 15000, function () { openOffers(g); });
        say(fmt(tu('Rider offer nearby: {name}'), { name: o.partner }));
      }
    });
  }
  // ----- what the phone missed (Ben, 24/12/2026) -----
  // A locked phone, or another app on top, stops the readings, so a rider could get back to the shop with too little of
  // the ride tracked for the finish card. The missed stretch is worked out when readings come back: its real length when
  // the rider is further along the route, otherwise the time away at this ride's normal speed.
  var GAP_MS = 30000, START_M = 50, START_ACC = 30, BACK_M = 40;
  function noteGap() {
    var away = ride.lastFixT ? Date.now() - ride.lastFixT : 0;
    if (away < GAP_MS || ride.sim) return;
    ride.gapEst = away / 1000 * rideSpeed();
    ride.missed = (ride.missed || 0) + ride.gapEst;
    ride.lastFixT = Date.now();
  }
  function riddenAll() { return (ride.ridden || 0) + (ride.started ? (ride.missed || 0) : 0); }
  // A ride has started once the rider is START_M in a straight line from where they joined the route, still on it, on two
  // good readings running. A phone standing still drifts 10 m or more, so a shorter distance would count rides that
  // never left the shop.
  function noteStart(c, acc) {
    if (ride.started || acc > START_ACC) return;
    if (!ride.startFrom) { ride.startFrom = [c.latitude, c.longitude]; return; }
    ride.startFar = hav(ride.startFrom[0], ride.startFrom[1], c.latitude, c.longitude) >= START_M ? ride.startFar + 1 : 0;
    if (ride.startFar < 2) return;
    ride.started = Date.now();
    countTick('start', 'b' + ride.rid);
    countTick('track', 't' + ride.rid);   // this phone's app sends the ticks below (an older one doesn't, so its rides are left out of them)
  }
  // ----- where rides drop off (Ben, 30/12/2026) -----
  // Which quarter of the route a started ride has got to. The place on the route and the distance ridden must both agree,
  // so a cafe stop (time away guessed as riding) or turning back early (the place jumps to the way back) never counts as
  // a quarter ridden. Stretches the phone missed count only once enough time has passed to have ridden half of it all.
  function noteQuarters() {
    if (ride.sim || !ride.started || ride.finished || !(R.distance > 0)) return;
    var done = ride.ridden || 0, all = riddenAll() + (ride.skipped || 0);
    if ((Date.now() - ride.started) / 1000 * rideSpeed() >= all * 0.5) done = all;
    var q = Math.min(3, Math.floor(Math.min(ride.d, done) / R.distance * 4));
    while ((ride.quarter || 0) < q) {
      ride.quarter = (ride.quarter || 0) + 1;
      countTick('pass' + ride.quarter * 25, ['q', 'h', 'r'][ride.quarter - 1] + ride.rid);
    }
  }
  // Leaving the app (another app, a locked phone or closing it) and coming back to the ride, on a started ride that has not
  // finished. Numbered, so the counter can tell a ride that was left and never came back.
  function noteLeave() {
    if (!ride.active || ride.sim || !ride.started || ride.finished || ride.away) return;
    ride.away = true; ride.trips = (ride.trips || 0) + 1;
    if (ride.trips <= 99) countTick('leave', 'l' + ride.rid + '-' + ride.trips);
  }
  function noteBack() {
    if (!ride.active || ride.sim || !ride.away) return;
    ride.away = false;
    if (ride.trips <= 99) countTick('back', 'k' + ride.rid + '-' + ride.trips);
  }
  // Back at the finish of a started ride with gaps in the tracking: the ridden and missed stretches together make up
  // most of the route, and enough time has passed to have ridden at least half of it.
  function finishAway() { var n = R.track.lat.length - 1; return ride.fix ? hav(ride.fix.lat, ride.fix.lng, R.track.lat[n], R.track.lng[n]) : Infinity; }
  function backWithGaps() {
    if (!ride.started || !ride.missed || !ride.fix || ride.fix.acc > BACK_M) return false;
    var away = finishAway();
    if (away > 300) ride.keepOn = false;   // they carried on after Keep riding: the next time back counts again
    return !ride.keepOn && away <= BACK_M && riddenAll() >= R.distance * 0.75 &&
      (Date.now() - ride.started) / 1000 * rideSpeed() >= R.distance * 0.5;
  }
  // A shorter ride (Ben, 28/12/2026: the finish card should show up more easily). A rider who turned back early or cut
  // the ride short still gets the card once they are back at the shop: SHORT_M ridden (or half of a short route), back at
  // the start or finish and stopped there for HOME_MS. Stopping matters: some routes pass the shop part way. The card has Keep riding.
  var SHORT_M = 3000, HOME_MS = 15000;
  function backEarly() {
    clearTimeout(ride.homeTimer);
    if (!ride.active || ride.paused || ride.sim || !ride.started || !ride.fix || ride.fix.acc > BACK_M) return false;
    // back at the finish, or at the start of a one way ride
    var away = Math.min(finishAway(), hav(ride.fix.lat, ride.fix.lng, R.track.lat[0], R.track.lng[0])), need = Math.min(SHORT_M, R.distance * 0.5);
    if (away > 300) ride.keepOn = false;
    if (ride.keepOn || away > BACK_M || riddenAll() < need || (Date.now() - ride.started) / 1000 * rideSpeed() < need * 0.5) return false;
    var still = ride.anchor ? Date.now() - ride.anchor.t : 0;
    if (still >= HOME_MS) return true;
    // a phone standing still may send no more readings: look again once the time is up
    ride.homeTimer = setTimeout(function () { if (ride.active && !ride.finished) checkFinish(); }, HOME_MS - still + 200);
    return false;
  }
  function checkFinish() {
    // only once most of the ride has actually been ridden on this phone (Ben, 16/10/2026): a loop's finish is at the start,
    // and some finish points sit on the first few hundred metres
    if (ride.finished) return;
    var whole = R.distance - ride.d <= 40 && ride.d >= R.distance * 0.6 && (ride.ridden || 0) >= R.distance * 0.75;
    var gaps = !whole && backWithGaps();
    if (!whole && !gaps && !backEarly()) return;
    clearTimeout(ride.homeTimer);
    ride.finished = true;
    releaseWake();   // navigation is over: a phone left showing the finish card can lock as usual (13/11/2026, battery)
    say(tu('You have finished the ride. Thanks for riding with us.'), { interrupt: true });
    var f = R.stops.filter(function (s) { return s.kind === 'finish'; })[0];
    openFinish(f, !whole);
    // a shorter ride counts as ended early, so the ride counts still say how many rode the whole route
    if (whole || gaps) countTick('finish', 'f' + (ride.rid || rid()));
    else countTick('end', 'e' + ride.rid);
    lsDel(progressKey());
  }

  // ---------- ride rendering ----------
  function renderRide() {
    if (!R) return;
    var card = $('cue-card');
    var rem = Math.max(0, R.distance - ride.d);
    $('remain').innerHTML = '';
    $('remain').appendChild(document.createTextNode(distText(rem) + ' '));
    $('remain').appendChild(el('span', { style: 'font-size:15px;font-weight:600;color:var(--muted)', text: tu('to go') }));
    $('remain-sub').textContent = fmt(tu('About {time} at an easy pace'), { time: timeText(rem / rideSpeed()) });
    $('progress-bar').style.width = Math.min(100, ride.d / R.distance * 100).toFixed(1) + '%';
    card.classList.remove('off', 'done');
    var i = nextCueIndex();
    card.classList.remove('paused');
    if (ride.paused) {
      card.classList.add('paused');
      $('cue-icon').innerHTML = svg('pause');
      $('cue-dist').textContent = tu('Ride paused');
      $('cue-text').textContent = tu('Directions and off route warnings are off. Tap Resume when you are ready to keep going.');
      $('cue-next-text').textContent = '';
    } else if (ride.off) {
      card.classList.add('off');
      $('cue-icon').innerHTML = svg('danger');
      $('cue-dist').textContent = tu('Off route');
      $('cue-text').textContent = fmt(tu('Use the map to make your way back to the route line. It is {dist} away. Taking a break? Tap Pause.'), { dist: distText(ride.offAway || 0) });
      $('cue-next-text').textContent = '';
    } else if (!ride.locked && ride.fix) {
      var st = hav(ride.fix.lat, ride.fix.lng, R.track.lat[0], R.track.lng[0]);
      var line = ride.toLine != null && !ride.sim;
      $('cue-icon').innerHTML = svg('pin');
      $('cue-dist').textContent = distText(line ? ride.toLine : st);
      $('cue-text').textContent = line ? tu('Ride to the route line. You can join it anywhere and ride the whole loop from there.') : tu('Head to the start of the route, shown by the green marker.');
      $('cue-next-text').textContent = '';
    } else if (!ride.fix) {
      $('cue-icon').innerHTML = svg('pin');
      $('cue-dist').textContent = '';
      $('cue-text').textContent = tu('Finding your location');
      $('cue-next-text').textContent = '';
    } else if (i < 0 || ride.finished) {
      card.classList.add('done');
      $('cue-icon').innerHTML = svg('finish');
      $('cue-dist').textContent = distText(rem);
      $('cue-text').textContent = tu('Follow the line to the finish.');
      $('cue-next-text').textContent = '';
    } else {
      var c = R.cues[i], far = c.d - ride.d > FAR_CUE;
      // more than 2 km to the next direction (a long climb, an out and back): "Follow the route" rather than a turn
      // that is a long way off and can look wrong where the ride comes back the same way (Ben, 26/10/2026)
      $('cue-icon').innerHTML = svg(far ? 'straight' : cueIcon(c.t));
      $('cue-dist').textContent = distText(Math.max(0, c.d - ride.d));
      $('cue-text').textContent = far ? tu('Follow the route') : tc(c.n);
      var nx = R.cues[i + 1];
      $('cue-next-text').textContent = far ? fmt(tu('Next direction in {dist}'), { dist: distText(c.d - ride.d) })
        : nx ? fmt(tu('Then: {text}'), { text: tc(nx.n) }) + ' (' + distText(nx.d - c.d) + ')' : tu('Then: the finish');
    }
    updateDone();
    updateSaverText();
    updateViewerCue();
  }
  // The grey ridden line: redrawn every DONE_EVERY_MS, and not at all while battery saver has the screen black or the
  // page is hidden (13/11/2026, battery: each change makes the map work out and draw the line again; it was every 1.5 s,
  // black screen or not). hideSaver brings it up to date when the screen lights.
  var doneTimer = 0, DONE_EVERY_MS = 4000;
  function mapUnseen() { return ride.active && (!$('saver').hidden || document.visibilityState !== 'visible'); }
  function updateDone(force) {
    if (!map || !mapReady || !map.getSource('done') || mapUnseen()) return;
    var now = Date.now(); if (!force && now - doneTimer < DONE_EVERY_MS && ride.d > 0) return; doneTimer = now;
    map.getSource('done').setData(routeGeo(0, ride.d));
  }
  function updateMe() {
    if (!map || !ride.fix || mapUnseen()) return;
    if (!meMarker) { var e = el('div', { class: 'me' }); meMarker = new maplibregl.Marker({ element: e, rotationAlignment: 'map' }).setLngLat([ride.fix.lng, ride.fix.lat]).addTo(map); }
    meMarker.setLngLat([ride.fix.lng, ride.fix.lat]);
    var me = meMarker.getElement();
    // the arrow on the dot points the way the rider is moving (relative to north: the marker turns with the map)
    var f = ride.fix, moving = (f.speed || 0) > 1, hd = moving && f.heading != null && !isNaN(f.heading) ? f.heading : moving ? ride.mb : null;
    if (hd != null) { me.classList.add('heading'); me.style.setProperty('--hd', hd + 'deg'); }
    else me.classList.remove('heading');
  }
  function updateFollowBtn() { $('btn-follow').classList.toggle('on', ride.follow); }
  function updateVoiceBtn() { var b = $('btn-voice'); b.innerHTML = svg(S.voice ? 'vol' : 'mute'); b.classList.toggle('on', S.voice); b.setAttribute('aria-pressed', S.voice); }

  var bannerTimer = 0;
  function banner(text, kind, ms, onTap) {
    var b = $('banner');
    b.className = 'banner' + (kind === 'offer' ? ' offer' : kind === 'info' ? ' info' : '');
    b.innerHTML = svg(kind === 'offer' ? 'offer' : kind === 'info' ? 'info' : 'caution');
    b.appendChild(el('span', { text: text }));
    b.hidden = false;
    b.onclick = function () { b.hidden = true; if (onTap) onTap(); };
    b.setAttribute('role', onTap ? 'button' : 'status');
    clearTimeout(bannerTimer);
    if (ms !== 0) bannerTimer = setTimeout(function () { b.hidden = true; }, ms || 10000);
    wakeSaver();
  }

  // ---------- battery saver ----------
  // Battery saver and a stop card that opened by itself (Ben, 27/10/2026): the card closes on its own once the stop
  // has been read and nothing has been touched for the blackout time, so the screen can go black again. A card the
  // rider opened, or is still reading or listening to, stays open. Since 13/11/2026 this covers a caution card with
  // notes too (Beach access on North Shore, Steep Hill on Mt Tinbeerwah): those were left out, so once one had opened
  // the screen stayed lit for the rest of the ride.
  function autoCloseStop() {
    var a = ride.autoSheet;
    if (!a || !sheetOpen()) { ride.autoSheet = null; return; }
    if (speaking) return;
    if (Date.now() - Math.max(a.at, spokeAt, ride.lastTouch) >= CFG.screen.blackoutAfterSeconds * 1000) closeSheet();
  }
  // When the map is lit for a turn (13/11/2026; riders said the screen was black at turns and they had to tap it):
  // from the Ride Desk wake distance before the turn, right through the turn, until the rider is SAVER_AFTER_M past it
  // (or SAVER_AFTER_MS after reaching it, if they have stopped there). Before this the map went black again about 5 m
  // before the turn, the moment the direction after it became the next one, so it was black at the turn itself.
  // The first spoken warning comes at the early warning distance (160 m), which is further out than the wake distance
  // Ben has set (100 m): the map is left to light at his distance, as the Ride Desk says, and the black screen shows the
  // direction and how far it is in the meantime. Setting the wake distance past the early warning makes them coincide.
  // And when it is not lit: a rider who has stopped (not moved SAVER_STILL_M for SAVER_STILL_MS) without tapping Pause
  // is having a break, so the screen goes black even beside a turn or off the route. Rolling on lights it again.
  var SAVER_AFTER_M = 50, SAVER_AFTER_MS = 30000, SAVER_STILL_M = 15, SAVER_STILL_MS = 60000;
  function litForTurn() {
    if (!ride.locked) return true;   // still finding the route: the map is what gets them to it
    var i = nextCueIndex();
    if (i >= 0 && R.cues[i].d - ride.d < CFG.screen.wakeBeforeTurnMetres) return true;
    var j = (i < 0 ? R.cues.length : i) - 1;
    if (j < 0) return false;
    if (!ride.pastCue || ride.pastCue.i !== j) ride.pastCue = { i: j, t: Date.now() };
    if (Date.now() - ride.pastCue.t >= SAVER_AFTER_MS) return false;
    if (ride.d - R.cues[j].d < SAVER_AFTER_M) return true;
    // or still near the turn itself: at a turn around the way out and the way back run side by side, and one wobbly GPS
    // reading can put the rider well along the way back while they are still riding up to the turn
    var p = pointAt(R.cues[j].d);
    return !!ride.fix && hav(ride.fix.lat, ride.fix.lng, p[1], p[0]) < SAVER_AFTER_M;
  }
  function riderStill() { return !!ride.anchor && Date.now() - ride.anchor.t > SAVER_STILL_MS; }
  function noteMoved(c) {
    var a = ride.anchor, mv = a ? hav(a.lat, a.lng, c.latitude, c.longitude) : Infinity, sp = c.speed != null && c.speed >= 0 ? c.speed : null;
    // moving: the phone says so (rolling again lights the screen at once, so a rider setting off from a crossing has the
    // map for the turn just ahead), or it is well clear of where it was, or a little clear and not reported as standing still
    if ((sp != null && sp >= 1.5) || mv > 40 || (mv > SAVER_STILL_M && !(sp != null && sp < 0.5))) ride.anchor = { lat: c.latitude, lng: c.longitude, t: Date.now() };
  }
  function setSaver(on) { $('saver').hidden = !on; document.body.classList.toggle('saver-on', on); }
  function saverTick() {
    if (!S.saver || !ride.active || ride.paused) { hideSaver(); return; }
    autoCloseStop();
    var lit = Date.now() - ride.lastTouch < CFG.screen.blackoutAfterSeconds * 1000 || sheetOpen() || !$('viewer').hidden ||
      (!riderStill() && (ride.off || litForTurn()));
    if (lit) hideSaver();
    else if ($('saver').hidden) { setSaver(true); updateSaverText(); }
  }
  function updateSaverText() {
    if ($('saver').hidden) return;
    $('saver-dist').textContent = $('cue-dist').textContent;
    $('saver-text').textContent = $('cue-text').textContent;
  }
  // The black screen lifts: the map, the blue dot and the ridden line were left alone while it was up (battery), so they
  // are brought up to date at once.
  function hideSaver() {
    var was = !$('saver').hidden;
    setSaver(false);
    if (was && ride.active && ride.fix) { updateMe(); updateDone(true); followMap(ride.fix.lat, ride.fix.lng, true); }
  }
  function wakeSaver() { ride.lastTouch = Date.now(); hideSaver(); }

  // ---------- sheets ----------
  // small non-interactive map used on offer cards: the route line and where the offer is
  var miniMap = null;
  function dropMiniMap() { if (miniMap) { try { miniMap.remove(); } catch (e) {} miniMap = null; } }
  function addMiniMap(box, o) {
    if (!window.maplibregl) { box.remove(); return; }
    dropMiniMap();
    var T = R.track, b = new maplibregl.LngLatBounds();
    for (var i = 0; i < T.lat.length; i += 5) b.extend([T.lng[i], T.lat[i]]);
    b.extend([o.lng, o.lat]);
    try {
      miniMap = new maplibregl.Map({ container: box, style: STYLE, interactive: false, attributionControl: { compact: true },
        bounds: b, fitBoundsOptions: { padding: 22, maxZoom: 15 } });
    } catch (e) { box.remove(); return; }
    miniMap.on('load', function () {
      Array.prototype.forEach.call(box.querySelectorAll('.maplibregl-compact-show'), function (n) { n.classList.remove('maplibregl-compact-show'); n.removeAttribute('open'); });
      miniMap.addSource('route', { type: 'geojson', data: routeGeo(0, R.distance) });
      miniMap.addLayer({ id: 'casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 6 } });
      miniMap.addLayer({ id: 'line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': R.brand.colors.line, 'line-width': 3.5 } });
    });
    new maplibregl.Marker({ element: el('div', { class: 'mk offer' }, svg('offer')) }).setLngLat([o.lng, o.lat]).addTo(miniMap);
  }
  function sheetOpen() { return !$('sheet').hidden; }
  function openSheet(build, cls) {
    dropMiniMap(); ride.autoSheet = null;
    var body = $('sheet-body'); body.innerHTML = ''; body.className = 'sheet-body' + (cls ? ' ' + cls : '');
    build(body);
    $('sheet').hidden = false; $('scrim').hidden = false;
    body.scrollTop = 0;
    hideSaver();
    setTimeout(function () { $('sheet-close').focus(); }, 50);
  }
  function closeSheet() { dropMiniMap(); ride.autoSheet = null; $('sheet').hidden = true; $('scrim').hidden = true; if (ride.keepOpen) { ride.keepOpen = false; scrubUrl(); } }

  function linkRow(href, label, icon, frame) {
    var a = el('a', { class: 'linkrow needs-net', href: href, target: '_blank', rel: 'noopener' });
    if (frame) a.addEventListener('click', function (e) {
      e.preventDefault();
      if (a.dataset.checking) return;
      // phones can say they are online with no real signal: check the page can be reached before opening it
      a.dataset.checking = '1'; a.classList.add('checking');
      canReach(href).then(function (ok) {
        delete a.dataset.checking; a.classList.remove('checking');
        if (ok) openViewer(href);
        else { a.classList.add('no-net'); noSignal(); }
      });
    });
    var lab = el('span', { class: 'lr-label' });
    lab.appendChild(el('span', { text: label }));
    lab.appendChild(el('small', { class: 'net-note', text: tu('Needs mobile signal') }));
    lab.appendChild(el('small', { class: 'net-check', text: tu('Checking for signal...') }));
    a.appendChild(lab); a.insertAdjacentHTML('beforeend', svg(icon || 'ext'));
    if (!navigator.onLine) a.classList.add('no-net');
    return a;
  }
  // ---------- no signal (Ben, 16/10/2026): pages that need signal are greyed out, and nothing a rider taps ever
  // takes them out of the ride ----------
  function canReach(url, ms) {
    if (!navigator.onLine) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var done = false, t = setTimeout(function () { if (!done) { done = true; resolve(false); } }, ms || 4000);
      try {
        fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' }).then(function () { if (!done) { done = true; clearTimeout(t); resolve(true); } })
          .catch(function () { if (!done) { done = true; clearTimeout(t); resolve(false); } });
      } catch (e) { done = true; clearTimeout(t); resolve(false); }
    });
  }
  function noSignal() { banner(tu('No signal here. This page needs mobile signal. Your ride carries on.'), 'info', 6000); }
  function markNet() {
    var off = !navigator.onLine;
    Array.prototype.forEach.call(document.querySelectorAll('.needs-net'), function (a) { a.classList.toggle('no-net', off); });
    if (off && !$('viewer').hidden) viewerOffline(true);
    if (!off) viewerOffline(false);
  }
  window.addEventListener('online', markNet);
  window.addEventListener('offline', markNet);
  // any web link tapped with no signal stays in the app instead of opening a browser error page
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="http"]') : null;
    if (!a || navigator.onLine) return;
    e.preventDefault(); e.stopPropagation(); a.classList.add('no-net'); noSignal();
  }, true);
  function openStop(s, auto) {
    // stop photos can be hidden for every ride until the right ones are in (Ben, 6/12/2026: features.stopPhotos)
    var showPh = !(R && R.settings && R.settings.features && R.settings.features.stopPhotos === false);
    openSheet(function (b) {
      if (!showPh) { /* no photos on stop cards for now */ }
      else if (s.photos && s.photos.length) {
        var strip = el('div', { class: 'photo-strip' + (s.photos.length === 1 ? ' one' : '') });
        s.photos.forEach(function (u) { strip.appendChild(el('img', { src: u, alt: '', loading: 'lazy' })); });
        b.appendChild(strip);
      } else if (s.kind !== 'caution' && s.kind !== 'toilet') {
        // no photo on this stop yet: a general Noosa photo for now (Ben, 6/12/2026)
        b.appendChild(el('div', { class: 'photo-strip one general' }, '<img src="assets/stop-general.jpg" alt="" loading="lazy">'));
      }
      b.appendChild(el('div', { class: 'kicker', text: kindLabel(s.kind) + (s.d > 0 ? '  ·  ' + distText(s.d) : '') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tc(s.name) }));
      if (s.text) b.appendChild(el('p', { text: tc(s.text) }));
      // the story's teller, with their logo (Deadly Espresso's story is shared by SevGen, Ben 18/12/2026)
      if (s.credit && s.credit.name) {
        var cr = el('div', { class: 'stop-credit' });
        if (s.credit.logo) cr.appendChild(el('img', { src: s.credit.logo, alt: '' }));
        var ct = el('div', { class: 'sc-t' }); ct.appendChild(el('strong', { text: fmt(tu('Story shared by {name}'), { name: s.credit.name }) }));
        if (s.credit.line) ct.appendChild(el('span', { text: s.credit.line }));
        cr.appendChild(ct); b.appendChild(cr);
      }
      var acts = el('div', { class: 'sheet-actions' });
      if (s.text || s.name) {
        var listen = el('button', { class: 'btn primary full', type: 'button' }, svg('vol') + '<span></span>');
        listen.querySelector('span').textContent = tu('Listen');
        listen.addEventListener('click', function () { stopSpeech(); var was = S.voice; S.voice = true; sayContent(s.name); if (s.text) sayContent(s.text); S.voice = was; });
        acts.appendChild(listen);
      }
      if (s.story && s.story.length) {
        var sb = el('button', { class: 'btn outline full story-btn', type: 'button', id: 'story-btn' }, svg('vol') + '<span></span>');
        sb.dataset.stop = s.id;
        sb.addEventListener('click', function () { playStory(s); });
        acts.appendChild(sb);
        setTimeout(updateStoryBtn, 0);
      }
      var u = safeUrl(s.url);
      if (u) acts.appendChild(linkRow(u, /review|g\.page/i.test(u) ? tu('Leave us a review') : /surfline|tide/i.test(u) ? tu('Check the tide times') : tu('More about this place'), /review|g\.page/i.test(u) ? 'star' : 'ext', s.frame));
      var back = el('button', { class: 'btn outline full', type: 'button', text: ride.active ? tu('Back to my ride') : tu('Close') });
      back.addEventListener('click', closeSheet);
      acts.appendChild(back);
      b.appendChild(acts);
    }, 'stop');
  }
  function kindLabel(k) {
    return tu({ caution: 'Take care', view: 'Lookout', toilet: 'Toilets', food: 'Food and drink', park: 'Park', turn: 'Turnaround point', drink: 'Food and drink', service: 'Facilities', finish: 'Finish' }[k] || 'Point of interest');
  }
  function openOffer(o) {
    openSheet(function (b) {
      var v = el('div', { class: 'voucher' });
      var card = el('div', { class: 'v-card' });
      var mbox = el('div', { class: 'v-map' }); card.appendChild(mbox);
      var top = el('div', { class: 'v-top' });
      if (o.logo) {
        var lg = el('img', { class: 'v-logo', src: o.logo, alt: o.partner });
        lg.addEventListener('error', function () { lg.replaceWith(el('div', { class: 'v-partner', text: o.partner })); });
        top.appendChild(lg);
      } else top.appendChild(el('div', { class: 'v-partner', text: o.partner }));
      top.appendChild(el('h2', { id: 'sheet-title', class: 'v-head', text: tc(o.headline) }));
      if (o.alt) top.appendChild(el('div', { class: 'v-alt', text: tc(o.alt) }));
      if (o.about) top.appendChild(el('p', { class: 'v-about', text: tc(o.about) }));
      card.appendChild(top);
      card.appendChild(el('div', { class: 'v-tear' }, '<span></span>'));
      var rows = el('div', { class: 'v-rows' });
      if (o.how) rows.appendChild(el('div', { class: 'v-how', text: tc(o.how) }));
      if (o.conditions) {
        var cr = el('div', { class: 'v-conds' });
        cr.appendChild(el('div', { class: 'v-conds-k', text: tu('Conditions') }));
        [].concat(o.conditions).forEach(function (c) { cr.appendChild(el('div', { class: 'v-cond', text: tc(c) })); });
        rows.appendChild(cr);
      }
      if (o.address) { var r2 = el('div', { class: 'v-row' }, '<span></span><span></span>'); r2.firstChild.textContent = tu('Where'); r2.lastChild.textContent = o.address; rows.appendChild(r2); }
      if (o.validUntil) { var r3 = el('div', { class: 'v-row' }, '<span></span><span></span>'); r3.firstChild.textContent = tu('Valid until'); r3.lastChild.textContent = new Date(o.validUntil + 'T00:00:00').toLocaleDateString(S.lang); rows.appendChild(r3); }
      card.appendChild(rows);
      v.appendChild(el('div', { class: 'kicker', style: 'color:var(--accent);text-align:center;padding:0 52px 10px', text: tu('Rider offer') }));
      v.appendChild(card);
      b.appendChild(v);
      var acts = el('div', { class: 'sheet-actions' });
      var showMap = el('button', { class: 'btn primary full', type: 'button' }, svg('pin') + '<span></span>');
      showMap.querySelector('span').textContent = tu('Show on the map');
      showMap.addEventListener('click', function () { showOnMap(o); });
      acts.appendChild(showMap);
      if (o.phone) {
        var call = el('a', { class: 'btn outline full', href: 'tel:' + String(o.phone).replace(/[^+0-9]/g, '') }, svg('phone') + '<span></span>');
        call.querySelector('span').textContent = fmt(tu('Call {name}'), { name: o.partner });
        acts.appendChild(call);
      }
      var u = safeUrl(o.url); if (u) acts.appendChild(linkRow(u, fmt(tu('Visit {name}'), { name: o.partner }), 'ext', o.frame));
      b.appendChild(acts);
      setTimeout(function () { addMiniMap(mbox, o); }, 30);
    });
  }
  // Finish: how was your ride? Every rider can reach the review links (Google does not allow asking only happy
  // customers); a rider who was not happy is first offered a direct way to tell us.
  var FACES = {
    good: '<circle cx="12" cy="12" r="9.5"/><path d="M8 14.5c1 1.4 2.4 2 4 2s3-.6 4-2"/><path d="M9 9.5v.5M15 9.5v.5"/>',
    ok: '<circle cx="12" cy="12" r="9.5"/><path d="M8.5 15h7"/><path d="M9 9.5v.5M15 9.5v.5"/>',
    bad: '<circle cx="12" cy="12" r="9.5"/><path d="M8 16.5c1-1.4 2.4-2 4-2s3 .6 4 2"/><path d="M9 9.5v.5M15 9.5v.5"/>'
  };
  function reviewLinks(box) {
    var rv = (R.brand && R.brand.reviews) || {};
    var g = safeUrl(rv.google), t = safeUrl(rv.tripadvisor);
    if (g) box.appendChild(linkRow(g, tu('Review us on Google'), 'star'));
    if (t) box.appendChild(linkRow(t, tu('Review us on Tripadvisor'), 'star'));
    return !!(g || t);
  }
  function openFinish(f, gaps) {
    if (gaps != null) ride.finGaps = gaps;
    var key = 'rg.rating.' + R.key + '.' + R.version;
    openSheet(function (b) {
      var fph = ridePhoto(R.slug, R.hero);
      if (fph) {
        var fh = el('div', { class: 'finish-hero' });
        var fi = el('img', { src: fph, alt: '' });
        fi.addEventListener('error', function () { fh.remove(); });
        fh.appendChild(fi); b.appendChild(fh);
      }
      b.appendChild(el('div', { class: 'kicker', text: tu('Finish') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('You made it. Thanks for riding with us.') }));
      var fo = R.offers.filter(function (o) { return !o.list; });   // every rider offer again at the finish (Ben, 16/10/2026), except Offers list only ones (30/10/2026)
      var area = el('div', { class: 'rate' });
      b.appendChild(area);
      function ask() {
        area.innerHTML = '';
        area.appendChild(el('div', { class: 'rate-q', text: tu('How was your ride?') }));
        var row = el('div', { class: 'rate-faces' });
        [['good', tu('Loved it')], ['ok', tu('It was OK')], ['bad', tu('Not great')]].forEach(function (x) {
          var bt = el('button', { class: 'face ' + x[0], type: 'button' }, '<svg viewBox="0 0 24 24" aria-hidden="true">' + FACES[x[0]] + '</svg><span></span>');
          bt.querySelector('span').textContent = x[1];
          bt.addEventListener('click', function () { lsSet(key, x[0]); answer(x[0]); });
          row.appendChild(bt);
        });
        area.appendChild(row);
      }
      function answer(r) {
        area.innerHTML = '';
        if (r === 'good') {
          area.appendChild(el('div', { class: 'rate-q', text: tu('Thanks, we are so glad you enjoyed it!') }));
          area.appendChild(el('p', { text: tu('We would really love a review. It only takes a minute and helps other riders find us.') }));
          var lk = el('div', { class: 'sheet-actions' }); reviewLinks(lk); area.appendChild(lk);
        } else {
          area.appendChild(el('div', { class: 'rate-q', text: tu('Thanks for telling us.') }));
          area.appendChild(el('p', { text: tu('We would love to hear what we could do better, so we can put it right.') }));
          var c = el('div', { class: 'sheet-actions' });
          var em = R.brand && R.brand.email;
          if (em) {
            var subj = fmt(tu('Feedback on {ride}'), { ride: tc(R.name) });
            var mail = el('a', { class: 'btn primary full', href: 'mailto:' + em + '?subject=' + encodeURIComponent(subj) }, svg('ext') + '<span></span>');
            mail.querySelector('span').textContent = tu('Email us');
            c.appendChild(mail);
          }
          if (R.brand && R.brand.phoneHref) {
            var call = el('a', { class: 'btn outline full', href: R.brand.phoneHref }, svg('phone') + '<span></span>');
            call.querySelector('span').textContent = fmt(tu('Call us on {phone}'), { phone: R.brand.phone });
            c.appendChild(call);
          }
          area.appendChild(c);   // no review links here: only happy riders are asked for a review (Ben, 16/10/2026)
        }
        var again = el('button', { class: 'rate-change', type: 'button', text: tu('Change my answer') });
        again.addEventListener('click', ask);
        area.appendChild(again);
      }
      var prev = lsGet(key, null);
      if (prev) answer(prev); else ask();
      dgFinishBlock(b);   // Do Good Noosa: the good deed button, open for 2 hours after the finish
      if (fo.length) {
        b.appendChild(el('div', { class: 'kicker', text: tu('Before you go') }));
        fo.forEach(function (o) { b.appendChild(offerStrip(o)); });
      }
      // the Land and Sea card carries the way into the trip ideas (Ben, 18/11/2026)
      if (IDEAS && IDEAS.cards && IDEAS.cards.length) b.appendChild(inspireBtn('primary full'));
      var acts = el('div', { class: 'sheet-actions' });
      var end = el('button', { class: 'btn outline full', type: 'button', text: tu('End ride') });
      end.addEventListener('click', function () { closeSheet(); endRide(); });
      acts.appendChild(end);
      if (ride.finGaps && ride.active) {   // the app filled in a gap, so it may be wrong (a route that passes the shop part way): carry on
        var on = el('button', { class: 'btn outline full', type: 'button', text: tu('Keep riding') });
        on.addEventListener('click', function () { ride.finished = false; ride.finGaps = false; ride.keepOn = true; closeSheet(); requestWake(true); saveProgress(true); renderRide(); });
        acts.appendChild(on);
      }
      b.appendChild(acts);
    }, 'finish');
  }
  function openCues() {
    openSheet(function (b) {
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Directions') }));
      var list = el('div', { class: 'list' }), cur = ride.active ? nextCueIndex() : -1, curEl = null;
      R.cues.forEach(function (c, i) {
        var it = el('div', { class: 'list-item' + (ride.active && i < cur ? ' past' : '') + (i === cur ? ' current' : '') });
        it.appendChild(el('div', { class: 'cue-li-icon' + (c.t === 'danger' ? ' danger' : '') }, svg(cueIcon(c.t))));
        var m = el('div', { class: 'li-main' }); m.appendChild(el('div', { class: 'li-title', text: tc(c.n) })); it.appendChild(m);
        it.appendChild(el('div', { class: 'li-dist', text: distText(c.d) }));
        list.appendChild(it); if (i === cur) curEl = it;
      });
      b.appendChild(list);
      if (curEl) setTimeout(function () { curEl.scrollIntoView({ block: 'center' }); }, 60);
    });
  }
  function openStops() {
    openSheet(function (b) {
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Stops') }));
      var list = el('div', { class: 'list' });
      R.stops.filter(function (s) { return (s.kind !== 'caution' || s.text) && s.kind !== 'finish'; }).forEach(function (s) {
        var it = el('button', { class: 'list-item', type: 'button' });
        it.appendChild(el('div', { class: 'li-icon' }, svg(s.kind)));
        var m = el('div', { class: 'li-main' }); m.appendChild(el('div', { class: 'li-title', text: tc(s.name) }));
        m.appendChild(el('div', { class: 'li-sub', text: kindLabel(s.kind) })); it.appendChild(m);
        it.appendChild(el('div', { class: 'li-dist', text: distText(s.d) }));
        it.addEventListener('click', function () { openStop(s); });
        list.appendChild(it);
      });
      b.appendChild(list);
    });
  }
  // offers grouped by partner and place, so a partner with two offers gets one map marker and one nearby alert
  function offerPlaces() {
    var g = {};
    R.offers.forEach(function (o) { var k = o.partner + '|' + o.lat.toFixed(4) + '|' + o.lng.toFixed(4); (g[k] = g[k] || []).push(o); });
    return Object.keys(g).map(function (k) { return g[k]; });
  }
  function offerStrip(o) {
    var b = el('button', { class: 'offer-strip', type: 'button' });
    b.appendChild(el('div', { class: 'os-icon' }, svg('offer')));
    var m = el('div');
    m.appendChild(el('div', { class: 'os-k', text: tu('Rider offer') }));
    m.appendChild(el('div', { class: 'os-t', text: o.partner + ': ' + tc(o.headline) }));
    m.appendChild(el('div', { class: 'os-s', text: tu('Tap to see how to claim it') }));
    b.appendChild(m);
    b.addEventListener('click', function () { openOffer(o); });
    return b;
  }
  function openOffers(list) {
    var offers = Array.isArray(list) ? list : R.offers;
    if (Array.isArray(list) && offers.length === 1) return openOffer(offers[0]);   // a map marker with one offer opens it; the Offers list always lists (it also carries Trip ideas)
    openSheet(function (b) {
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Rider offers') }));
      var list = el('div', { class: 'list' });
      if (!offers.length) b.appendChild(el('p', { text: tu('There are no rider offers on this route.') }));
      offers.forEach(function (o) {
        var it = el('button', { class: 'list-item', type: 'button' });
        it.appendChild(o.logo ? el('img', { class: 'li-logo', src: o.logo, alt: '' }) : el('div', { class: 'li-icon' }, svg('offer')));
        var m = el('div', { class: 'li-main' }); m.appendChild(el('div', { class: 'li-title', text: tc(o.headline) }));
        m.appendChild(el('div', { class: 'li-sub', text: o.fin ? o.partner + '  \u00b7  ' + tu('When you get back') : o.partner })); it.appendChild(m);
        it.addEventListener('click', function () { openOffer(o); });
        list.appendChild(it);
      });
      b.appendChild(list);
      if (IDEAS && IDEAS.cards && IDEAS.cards.length) { var ti = el('div', { class: 'sheet-actions' }); ti.appendChild(tripIdeasBtn('full')); b.appendChild(ti); }
    });
  }
  // ---------- coupons and Noosa experiences (Ben, 5-6/12/2026) ----------
  // One sheet, two tabs, open at any time: from the ride page buttons and from the riding screen's bottom bar.
  // Food and drink: the coupons on this ride (Land and Sea on every ride, other partners only within the ride's coupon
  // distance, worked out by the build). Noosa experiences: the trip ideas, then partner activities ("list" offers).
  function coupons() { return R ? R.offers.filter(function (o) { return !o.list; }) : []; }
  function couponTag(o) {
    if (o.fin) return tu('When you get back');
    if (o.d == null) return '';
    if (ride.active) {
      var ahead = o.d - ride.d;
      if (ahead < -60) return tu('Behind you');
      return fmt(tu('{dist} ahead on your ride'), { dist: distText(Math.max(ahead, 0)) });
    }
    return fmt(tu('{dist} from the start'), { dist: distText(o.d) });
  }
  var focusMk = null;
  function showOnMap(o) {
    closeSheet();
    if (!map) return;
    if (ride.active) { ride.follow = false; updateFollowBtn(); }
    if (focusMk) { focusMk.remove(); focusMk = null; }
    focusMk = new maplibregl.Marker({ element: el('div', { class: 'mk offer focus' }, svg('offer')) }).setLngLat([o.lng, o.lat]).addTo(map);
    map.easeTo({ center: [o.lng, o.lat], zoom: 16 });
    if (!ride.active) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); } }
  }
  function couponRow(o) {
    var it = el('div', { class: 'cp-row' });
    var main = el('button', { class: 'cp-main', type: 'button' });
    main.appendChild(o.logo ? el('img', { class: 'li-logo', src: o.logo, alt: '' }) : el('div', { class: 'li-icon' }, svg('offer')));
    var m = el('div', { class: 'li-main' });
    m.appendChild(el('div', { class: 'li-title', text: tc(o.headline) }));
    m.appendChild(el('div', { class: 'li-sub', text: o.partner }));
    var tag = couponTag(o); if (tag) m.appendChild(el('span', { class: 'cp-tag', text: tag }));
    main.appendChild(m);
    main.addEventListener('click', function () { openOffer(o); });
    it.appendChild(main);
    var sm = el('button', { class: 'cp-map', type: 'button', 'aria-label': tu('Show on the map') }, svg('pin') + '<span></span>');
    sm.querySelector('span').textContent = tu('Map');
    sm.addEventListener('click', function () { showOnMap(o); });
    it.appendChild(sm);
    return it;
  }
  function openCoupons(tab) {
    openSheet(function (b) {
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Coupons and experiences') }));
      var tabs = el('div', { class: 'seg tabs', role: 'tablist' });
      var tf = el('button', { type: 'button', role: 'tab', text: tu('Food and drink') }), te = el('button', { type: 'button', role: 'tab', text: tu('Noosa experiences') });
      tabs.appendChild(tf); tabs.appendChild(te); b.appendChild(tabs);
      var box = el('div', { class: 'tab-body' }); b.appendChild(box);
      function food() {
        box.innerHTML = '';
        var list = coupons();
        if (!list.length) { box.appendChild(el('p', { text: tu('There are no food and drink coupons on this ride.') })); return; }
        var l = el('div', { class: 'list' });
        list.forEach(function (o) { l.appendChild(couponRow(o)); });
        box.appendChild(l);
      }
      function exp() {
        box.innerHTML = '';
        var partnerOffers = R.offers.filter(function (o) { return o.list; });
        var has = IDEAS && IDEAS.cards && IDEAS.cards.length;
        if (!has && !partnerOffers.length) { box.appendChild(el('p', { text: tu('Needs mobile signal') })); return; }
        if (has) {
          var ours = IDEAS.cards.filter(function (c) { return c.type !== 'partner'; }), partners = IDEAS.cards.filter(function (c) { return c.type === 'partner'; });
          box.appendChild(el('div', { class: 'kicker idea-k', text: tu('Our experiences') }));
          ours.forEach(function (c) { box.appendChild(ideaCard(c)); });
          if (partners.length || partnerOffers.length) box.appendChild(el('div', { class: 'kicker idea-k', text: tu('More to do in Noosa: partner deals') }));
          partners.forEach(function (c) { box.appendChild(ideaCard(c)); });
        } else if (partnerOffers.length) box.appendChild(el('div', { class: 'kicker idea-k', text: tu('More to do in Noosa: partner deals') }));
        if (partnerOffers.length) { var l = el('div', { class: 'list' }); partnerOffers.forEach(function (o) { l.appendChild(couponRow(o)); }); box.appendChild(l); }
        if (has && IDEAS.allTours) { var all = el('div', { class: 'sheet-actions' }); all.appendChild(ideaBtn(IDEAS.allTours, tu('See all our tours'), 'outline full', null, true)); box.appendChild(all); }
        if (has) box.appendChild(el('p', { class: 'note', text: tu('Prices in AUD, including GST.') }));
      }
      function pick(t) {
        tf.setAttribute('aria-pressed', String(t === 'food')); te.setAttribute('aria-pressed', String(t !== 'food'));
        tf.setAttribute('aria-selected', String(t === 'food')); te.setAttribute('aria-selected', String(t !== 'food'));
        if (t === 'food') food(); else exp();
      }
      tf.addEventListener('click', function () { pick('food'); });
      te.addEventListener('click', function () { pick('exp'); });
      pick(tab === 'exp' ? 'exp' : 'food');
    }, 'ideas');
  }
  // ---------- More (Ben, 5-6/12/2026): everything that used to sit under Start riding, in one grouped sheet ----------
  function moreItem(icon, label, sub, fn, cls) {
    var it = el(fn && fn.href ? 'a' : 'button', { class: 'more-item' + (cls ? ' ' + cls : '') });
    if (fn && fn.href) { it.setAttribute('href', fn.href); if (fn.download) it.setAttribute('download', fn.download); }
    else it.setAttribute('type', 'button');
    it.appendChild(el('span', { class: 'mi-icon' }, svg(icon)));
    var m = el('span', { class: 'mi-main' }); m.appendChild(el('span', { class: 'mi-t', text: label }));
    if (sub) m.appendChild(el('span', { class: 'mi-s', text: sub }));
    it.appendChild(m);
    it.appendChild(el('span', { class: 'mi-chev' }, svg('chev')));
    if (fn && fn.click) it.addEventListener('click', fn.click);
    else if (typeof fn === 'function') it.addEventListener('click', fn);
    return it;
  }
  function moreGroup(b, label) {
    var g = el('div', { class: 'more-group' });
    g.appendChild(el('div', { class: 'set-label', text: label }));
    var c = el('div', { class: 'more-card' }); g.appendChild(c); b.appendChild(g);
    return c;
  }
  function openMore() {
    openSheet(function (b) {
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('More') }));
      var g1 = moreGroup(b, tu('This ride'));
      g1.appendChild(moreItem('pin', tu('Stops'), null, openStops));
      g1.appendChild(moreItem('lines', tu('Directions'), null, openCues));
      if (ride.active) g1.appendChild(moreItem('spark', tu('Noosa experiences'), null, function () { openCoupons('exp'); }));
      g1.appendChild(moreItem('save', tu('Save this route to my phone'), null, openKeep));
      // every ride saved on this phone (Ben, 6/12/2026): also in More, not only the map chip at the top
      // (not while riding: the ride screen has to stay up)
      if (!ride.active) g1.appendChild(moreItem('routes', fmt(tu('Your routes ({n})'), { n: Math.max(1, Object.keys(routeIndex).length) }), null, function () { closeSheet(); openHome(); }));
      if (R.gpx) g1.appendChild(moreItem('download', tu('Download this ride as a GPX file'), null, { href: R.gpx, download: R.slug + '.gpx', click: gpxTap }));
      var g2 = moreGroup(b, tu('Settings'));
      g2.appendChild(moreItem('gear', tu('Settings'), null, openSettings));
      var g3 = moreGroup(b, tu('Help'));
      if (R.brand && R.brand.phoneHref) g3.appendChild(moreItem('phone', tu('Need help? Call us'), tu('We do not offer an on demand collection service. Rescue or collection, if available, will incur a fee and may take several hours to arrange.'), { href: R.brand.phoneHref }));
      g3.appendChild(moreItem('warn', tu('You ride at your own risk. Read before you ride.'), null, function () { openRisk(null); }, 'risk'));
    });
  }
  function openAbout() {
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('About this ride') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tc(R.name) }));
      b.appendChild(el('p', { text: tc(R.description || '') }));
    });
  }
  // ---------- Do Good Noosa (Ben, 5-6/12/2026) ----------
  // Switched on per ride (Ride Desk Features, or features.doGood in config/settings.json). The words, projects, photos
  // and the Noosa boundary come from do-good.json (config/do-good.json). How it runs:
  // - The intro pops up once per phone: straight after Before you start, or, if the rider tapped Do Good Noosa on the
  //   welcome, first, and its Got it, let's ride then goes on to Before you start, so nobody skips it (Ben, 6/12/2026).
  // - The good deed is only counted at the end of a ride: the button is on the finish card, open for 2 hours.
  // - The rider picks the deed, then the project their $1 goes to. The phone checks it is inside Noosa Shire and sends
  //   only "in Noosa: yes". The counter decides $1 or not ($1 per rider a day, $5 a month, $300 a month in total).
  // - Thank you, then the share screen: our Noosa photos in a random order, or their own, with the caption copied.
  var DG = lsGet('rg.dg', null), dgPending = false;
  function loadDoGood() {
    // on a phone's first scan the words arrive after the ride may already be open: switch the buttons on then (Ben, 8/12/2026)
    return fetchJson('do-good.json?v=' + BUILD).then(function (x) { DG = x; lsSet('rg.dg', x); if (R) applyDoGood(); else dgPill(); }).catch(function () {});
  }
  function doGoodOn() { return !!(R && R.doGood && DG && DG.deeds && DG.projects); }
  // the intro can also open with no ride open (the welcome's pill over the saved routes list), if the last ride had Do Good on
  function dgCanIntro() {
    if (!DG) DG = lsGet('rg.dg', null);
    if (!DG || !DG.deeds || !DG.projects) return false;
    return R ? !!R.doGood : !!lsGet('rg.doGood', false);
  }
  // the welcome's Do Good pill. A new phone knows nothing until the ride (or pack) has loaded, so this runs again
  // then, while the welcome is still up (Ben, 8/12/2026: a customer's first scan showed no Do Good on the welcome)
  function dgPill() {
    var b = document.getElementById('intro-dogood');
    if (b && intro.welcome) b.hidden = !dgCanIntro();
  }
  function applyDoGood() {
    var on = doGoodOn();
    lsSet('rg.doGood', on);   // the opening shows its Do Good pill only while the last route had it on
    dgPill();
    $('route-dogood').hidden = !on; $('b-dogood').hidden = !on;
    $('route-quick').classList.toggle('three', on);
    $('bottom-btns').classList.toggle('four', on);
  }
  function dgIntroDue() { return doGoodOn() && !CHECK && !lsGet('rg.dgIntro', 0); }
  // what comes up once the opening screen has gone: Before you start, and the Do Good intro (see above for the order)
  function afterOpening() {
    // no ride open yet (more than one saved ride, so the list shows): the pill still opens the intro (Ben, 6/12/2026)
    if (!R && dgPending && !ride.active && !sheetOpen()) { dgPending = false; openDoGood(null, true); return; }
    if (!R || ride.active || sheetOpen()) { dgPending = false; return; }
    if (dgPending && doGoodOn()) { dgPending = false; openDoGood(function () { if (needNotice()) openNotice(); }, true); return; }   // from the welcome's pill: full screen (Ben, 6/12/2026)
    dgPending = false;
    if (needNotice()) openNotice();
    else if (dgIntroDue()) openDoGood();
  }
  function dgBrandId() { return (R && R.brand && R.brand.id) || (R && R.brandId) || ''; }
  function dgBrandName() { return (R && R.brand && R.brand.name) || 'Element Outdoors'; }
  function dgProject(id) { return (DG.projects || []).filter(function (p) { return p.id === id; })[0] || DG.projects[0]; }
  function dgDeed(id) { return (DG.deeds || []).filter(function (d) { return d.id === id; })[0] || DG.deeds[0]; }
  function dgHead(b, title, logo) {
    if (logo) b.appendChild(el('img', { class: 'dg-logo', src: 'assets/dogood/logo/tile.svg', alt: 'Do Good Noosa' }));   // the logo in place of the small heading (Ben, 6/12/2026)
    else b.appendChild(el('div', { class: 'kicker dg-k', text: tu('Do Good Noosa') }));
    b.appendChild(el('h2', { id: 'sheet-title', text: title }));
  }
  // the intro (screen 2): opened by itself once, from the Do Good buttons, and from the welcome's Do Good Noosa pill
  function openDoGood(then, full) {
    if (!dgCanIntro()) return;
    full = true;   // always full screen, from any Do Good button (Ben, 6/12/2026)
    lsSet('rg.dgIntro', Date.now());
    openSheet(function (b) {
      if (DG.introPhoto) {
        var h = el('div', { class: 'dg-hero' });
        var im = el('img', { src: DG.introPhoto, alt: '' }); im.addEventListener('error', function () { h.remove(); });
        h.appendChild(im); h.appendChild(el('span', { class: 'dg-line', text: DG.photoLine || '' }));
        b.appendChild(h);
      }
      dgHead(b, tu('Leave Noosa better than you found it'), true);
      b.appendChild(el('p', { text: tu('That\'s the heart of regenerative tourism: the operators and everyone visiting leave a place better than they found it.') }));
      // each project with its own group, so a partner that isn't Noosa Landcare names itself (Ben, 17/12/2026: NICA added)
      var names = DG.projects.filter(function (p) { return p.on !== false; }).map(function (p) { return tc(p.name) + (p.org ? ' (' + tc(p.org) + ')' : ''); });
      var list = names.length > 1 ? names.slice(0, -1).join(', ') + ' ' + tu('or') + ' ' + names[names.length - 1] : names.join('');
      b.appendChild(el('p', { text: fmt(tu('Our part on self-guided rides: do a good deed on your ride and we give $1 to a Noosa conservation project. You choose: {projects}.'), { projects: list }) }));
      var steps = el('ol', { class: 'dg-steps' });
      [[tu('Do something good on your ride.'), tu('Pick up rubbish, clear a path, report injured wildlife.')],
       [tu('At the finish, tap "I did a good deed".'), tu('It shows once you\'ve ridden the route.')],
       [tu('We give $1.'), tu('No proof needed. You tell us, we give.')]].forEach(function (s) {
        var li = el('li'); li.appendChild(el('b', { text: s[0] })); li.appendChild(document.createTextNode(' ' + s[1])); steps.appendChild(li);
      });
      b.appendChild(steps);
      b.appendChild(el('p', { class: 'dg-ask', text: tu('All we ask is a quick share on Instagram, so more people join in.') }));
      var acts = el('div', { class: 'sheet-actions' });
      var go = el('button', { class: 'btn full dg-btn', type: 'button', text: tu('Got it, let\'s ride') });
      go.addEventListener('click', function () { closeSheet(); if (then) setTimeout(then, 250); });
      acts.appendChild(go); b.appendChild(acts);
      var c = el('button', { class: 'dg-cond', type: 'button', text: fmt(tu('${n} per rider a day, for good deeds in Noosa. Conditions'), { n: DG.perRiderDay || 1 }) });
      c.addEventListener('click', function () { dgConditions(then, full); });
      b.appendChild(c);
    }, full ? 'dogood dg-full' : 'dogood');
  }
  function dgConditions(then, full) {
    openSheet(function (b) {
      dgHead(b, tu('How Do Good Noosa works'));
      var ul = el('ul', { class: 'dg-list' });
      [tu('Do Good Noosa is for our self-guided tours that use this Ride Guide. Our guided tours already give $1 to Noosa Landcare for every guest.'),
       fmt(tu('We give ${d} for one good deed a day per rider, up to ${m} a month per rider.'), { d: DG.perRiderDay, m: DG.perRiderMonth }),
       fmt(tu('We give up to ${c} a month in total. After that, good deeds still count, and donations start again on the 1st.'), { c: DG.monthlyCap }),
       tu('Good deeds are counted at the end of a ride, on the finish card, for 2 hours after you finish.'),
       tu('The good deed needs to be in Noosa. When you tap, the app checks you are in Noosa Shire. It doesn\'t keep where you were.'),
       fmt(tu('We add up every rider\'s $1 and pay each project every {n} months.'), { n: DG.payEveryMonths || 6 }),
       tu('It runs on trust. No photos, no proof. You never pay anything.')].forEach(function (t) { ul.appendChild(el('li', { text: t })); });
      b.appendChild(ul);
      b.appendChild(el('p', { class: 'dg-safe', text: tu(DG.safety) }));
      var acts = el('div', { class: 'sheet-actions' });
      var ok = el('button', { class: 'btn full dg-btn', type: 'button', text: tu('Got it') });
      ok.addEventListener('click', function () { closeSheet(); if (then) setTimeout(then, 250); });
      acts.appendChild(ok); b.appendChild(acts);
    }, full ? 'dogood dg-full' : 'dogood');
  }
  // ----- the finish: one record per finished ride on this phone -----
  function dgFinishRec(create) {
    if (ride.dgTest) {   // a staff test drive: kept in memory only, so a real ride later still gets its own good deed
      if (!ride.dgTestRec && create && R) ride.dgTestRec = { s: R.slug, id: 'g' + rid(), t: Date.now(), b: dgBrandId(), test: true };
      return ride.dgTestRec;
    }
    var f = lsGet('rg.dgFinish', null);
    if (f && R && f.s === R.slug && Date.now() - f.t < 8 * 3600 * 1000) return f;
    if (!create) return null;
    f = { s: R.slug, id: 'g' + rid(), t: Date.now(), b: dgBrandId() };
    lsSet('rg.dgFinish', f);
    return f;
  }
  function dgWindowOpen(f) { return f && Date.now() - f.t < (DG.windowHours || 2) * 3600 * 1000; }
  function dgClock(t) { var d = new Date(t); var h = d.getHours(), m = d.getMinutes(); return (h % 12 || 12) + ':' + ('0' + m).slice(-2) + ' ' + (h < 12 ? 'am' : 'pm'); }
  // the green block on the finish card (screens 3, 8 and 15)
  function dgFinishBlock(b) {
    if (!doGoodOn() || ((CHECK || ride.sim) && !ride.dgTest)) return;
    var f = dgFinishRec(true);
    var box = el('div', { class: 'dg-card' });
    var top = el('div', { class: 'dg-card-top' }, '<span class="dg-mark">' + dgLeaf() + '</span>');
    var tt = el('div'); tt.appendChild(el('div', { class: 'dg-card-k', text: tu('Do Good Noosa') }));
    box.appendChild(top); top.appendChild(tt);
    if (f.test) box.appendChild(el('p', { class: 'dg-test', text: tu('Staff test drive: nothing is counted. Instagram sharing works for real.') }));
    if (f.done) {
      tt.appendChild(el('div', { class: 'dg-card-t', text: tu('Good deed counted. Thank you!') }));
      box.appendChild(el('p', { text: f.done.status === 'paid' ? fmt(tu('{brand} is giving $1 to {project} because of you.'), { brand: dgBrandName(), project: tc(dgProject(f.done.p).name) }) : tu('Every good deed counts. Thank you for leaving Noosa a little better.') }));
      var sh = el('button', { class: 'btn full dg-light', type: 'button' }, dgLeaf() + '<span></span>');
      sh.querySelector('span').textContent = tu('Share my good deed');
      sh.addEventListener('click', function () { dgShare(f); });
      box.appendChild(sh);
    } else if (dgWindowOpen(f)) {
      tt.appendChild(el('div', { class: 'dg-card-t', text: tu('Did a good deed on your ride? We\'ll give $1') }));
      box.appendChild(el('p', { text: tu('Picked up rubbish, cleared a path, reported injured wildlife? Tell us and we give $1 to a Noosa conservation project.') }));
      var go = el('button', { class: 'btn full dg-light', type: 'button' }, dgLeaf() + '<span></span>');
      go.querySelector('span').textContent = tu('I did a good deed');
      go.addEventListener('click', function () { dgPick(f); });
      box.appendChild(go);
      var lk = el('button', { class: 'dg-link', type: 'button', text: fmt(tu('For this ride, until {time}. How it works'), { time: dgClock(f.t + (DG.windowHours || 2) * 3600 * 1000) }) });
      lk.addEventListener('click', function () { dgConditions(function () { openFinishAgain(); }); });
      box.appendChild(lk);
    } else {
      tt.appendChild(el('div', { class: 'dg-card-t', text: tu('Good deeds count at the end of a ride') }));
      box.appendChild(el('p', { text: tu('The good deed button is open for 2 hours after you finish. Ride with us again and it will be here at the finish.') }));
    }
    b.appendChild(box);
  }
  function openFinishAgain() { var fs = R.stops.filter(function (s) { return s.kind === 'finish'; })[0]; openFinish(fs); }
  // ----- screen 4: what good did you do? -----
  function dgPick(f) {
    var chosen = null, note = '';
    openSheet(function (b) {
      dgHead(b, tu('What good did you do?'));
      b.appendChild(el('p', { text: tu('No proof needed. We trust you. Pick the closest one.') }));
      var list = el('div', { class: 'dg-opts', role: 'radiogroup' });
      var next = el('button', { class: 'btn full dg-btn', type: 'button', text: tu('Next'), disabled: 'disabled' });
      var noteBox = el('input', { class: 'dg-note', type: 'text', maxlength: '80', placeholder: tu('Tell us in a few words (optional)'), 'aria-label': tu('Tell us in a few words (optional)') });
      noteBox.hidden = true;
      DG.deeds.forEach(function (d) {
        var o = el('button', { class: 'dg-opt', type: 'button', role: 'radio', 'aria-checked': 'false' }, svg(d.icon || 'leaf'));
        var tx = el('span', { class: 'dg-opt-t' }); tx.appendChild(el('b', { text: tu(d.label) })); tx.appendChild(el('small', { text: tu(d.sub) }));
        o.appendChild(tx); o.appendChild(el('span', { class: 'dg-tick' }, svg('check')));
        o.addEventListener('click', function () {
          chosen = d.id;
          Array.prototype.forEach.call(list.children, function (n) { n.setAttribute('aria-checked', String(n === o)); });
          noteBox.hidden = !d.note; next.removeAttribute('disabled');
          if (d.note) setTimeout(function () { noteBox.focus(); }, 50);
        });
        list.appendChild(o);
      });
      b.appendChild(list); b.appendChild(noteBox);
      var safe = el('p', { class: 'dg-safe' });
      safe.appendChild(document.createTextNode(tu(DG.safety) + ' '));
      if (DG.wildlifeHref) { var call = el('a', { href: DG.wildlifeHref, text: tu('Call Wildlife Noosa') }); safe.appendChild(call); }
      b.appendChild(safe);
      next.addEventListener('click', function () { if (!chosen) return; note = (noteBox.value || '').trim().slice(0, 80); dgChooseProject(f, chosen, note); });
      var acts = el('div', { class: 'sheet-actions' }); acts.appendChild(next); b.appendChild(acts);
    }, 'dogood');
  }
  // ----- new (P6): where should your $1 go? -----
  function dgChooseProject(f, deed, note) {
    openSheet(function (b) {
      dgHead(b, tu('Where should your $1 go?'));
      b.appendChild(el('p', { text: tu('Each is a Noosa conservation project. Tap one.') }));
      var last = lsGet('rg.dgProject', '');
      DG.projects.filter(function (p) { return p.on !== false; }).forEach(function (p) {
        var c = el('button', { class: 'dg-proj' + (p.id === last ? ' last' : ''), type: 'button' });
        var ph = el('span', { class: 'dg-proj-ph' }); if (p.photo) ph.style.backgroundImage = 'url("' + p.photo + '")';
        c.appendChild(ph);
        var tx = el('span', { class: 'dg-proj-t' });
        tx.appendChild(el('b', { text: tc(p.name) })); tx.appendChild(el('em', { text: tc(p.org || 'Noosa Landcare') })); tx.appendChild(el('small', { text: tu(p.what || '') }));
        c.appendChild(tx); c.appendChild(el('span', { class: 'dg-chev' }, svg('chev')));
        c.addEventListener('click', function () { lsSet('rg.dgProject', p.id); dgSubmit(f, deed, note, p.id); });
        b.appendChild(c);
      });
      b.appendChild(el('p', { class: 'note dg-small', text: fmt(tu('We add up every rider\'s $1 and pay each project every {n} months.'), { n: DG.payEveryMonths || 6 }) }));
      b.appendChild(el('p', { class: 'note dg-small', text: tu('Tapping a project counts your good deed and checks you are in Noosa. We don\'t keep where you were.') }));
    }, 'dogood');
  }
  // ----- screen 5: checking you're in Noosa -----
  function dgInNoosa(lat, lng, acc) {
    var r = DG.ring; if (!r || r.length < 3) return true;
    var inside = false;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      var xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return true;
    // within the reading's own accuracy (up to 100 m) of the line counts as in
    var tol = Math.min(Math.max(acc || 0, 0), 100), kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    for (var a = 0, b2 = r.length - 1; a < r.length; b2 = a++) {
      var ax = (r[b2][0] - lng) * kx, ay = (r[b2][1] - lat) * ky, bx = (r[a][0] - lng) * kx, by = (r[a][1] - lat) * ky;
      var dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1)));
      if (Math.hypot(ax + t * dx, ay + t * dy) <= tol) return true;
    }
    return false;
  }
  function dgWhere(cb) {
    if (ride.fix && !ride.dgTest && Date.now() - ride.fix.t < 2 * 60 * 1000) return cb(null, ride.fix);   // a test drive's fixes are made up: ask the phone
    if (!navigator.geolocation) return cb('off');
    navigator.geolocation.getCurrentPosition(function (p) { cb(null, { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); },
      function (e) { cb(e && e.code === 1 ? 'off' : 'fail'); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }
  function dgStatusSheet(icon, tone, title, text, btns, foot) {
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'dg-status ' + tone }, svg(icon)));
      dgHead(b, title);
      b.appendChild(el('p', { text: text }));
      var acts = el('div', { class: 'sheet-actions' });
      btns.forEach(function (x) { var bt = el('button', { class: 'btn full ' + (x[2] || 'dg-btn'), type: 'button', text: x[0] }); bt.addEventListener('click', x[1]); acts.appendChild(bt); });
      b.appendChild(acts);
      if (foot) b.appendChild(el('p', { class: 'note dg-small', text: foot }));
    }, 'dogood');
  }
  function dgSubmit(f, deed, note, project) {
    openSheet(function (b) {
      dgHead(b, '');
      b.appendChild(el('div', { class: 'dg-spin', 'aria-hidden': 'true' }));
      b.appendChild(el('div', { class: 'dg-check-t', text: f.test ? tu('Test drive: skipping the Noosa check') : tu('Checking you\'re in Noosa') }));
      b.appendChild(el('p', { class: 'note dg-center', text: tu('This takes a few seconds.') }));
    }, 'dogood');
    var retry = function () { dgSubmit(f, deed, note, project); };
    if (f.test) return setTimeout(function () { dgSend(f, deed, note, project); }, 900);   // a staff test drive works anywhere (Ben, 6/12/2026); real rides keep the Noosa check
    dgWhere(function (err, fix) {
      if (err === 'off') return dgStatusSheet('pin', 'warn', tu('We need your location for a moment'), tu('Just to check your good deed was in Noosa. Allow location for this page in your phone\'s settings, then try again.'), [[tu('Try again'), retry], [tu('Not now'), closeSheet, 'outline']], tu('We only check you\'re in Noosa. We don\'t keep where you were.'));
      if (err) return dgStatusSheet('pin', 'warn', tu('We couldn\'t find your location'), tu('Step out into the open for a moment and try again.'), [[tu('Try again'), retry], [tu('Not now'), closeSheet, 'outline']]);
      if (!dgInNoosa(fix.lat, fix.lng, fix.acc)) return dgStatusSheet('pin', 'warn', tu('This one needs to be in Noosa'), tu('It looks like you\'re outside Noosa Shire right now. Do Good Noosa is about leaving Noosa a little better, so the $1 is for good deeds done here.'), [[tu('Try again'), retry], [tu('Done'), closeSheet, 'outline']]);
      dgSend(f, deed, note, project);
    });
  }
  // ----- counting: the counter decides; the phone keeps its own tally so a second tap gets an answer offline -----
  function dgPhone() { var p = lsGet('rg.phone', null); if (!p) { p = 'p' + rid(); lsSet('rg.phone', p); } return p; }
  function dgLocalStatus() {
    var t = lsGet('rg.dgTally', {}), d = today(), m = d.slice(0, 7);
    if (t[d]) return 'today';
    if ((t[m] || 0) >= (DG.perRiderMonth || 5)) return 'month';
    return 'paid';
  }
  function dgTallyPaid() { var t = lsGet('rg.dgTally', {}), d = today(), m = d.slice(0, 7); t[d] = 1; t[m] = (t[m] || 0) + 1; lsSet('rg.dgTally', t); }
  function dgSend(f, deed, note, project) {
    var ev = { e: 'deed', s: R.slug, b: f.b || dgBrandId(), d: today(), id: 'd' + rid(), ph: dgPhone(), fin: f.id, k: deed, p: project, n: note || '' };
    var local = dgLocalStatus();
    var finish = function (status, count) {
      if (status === 'paid') dgTallyPaid();
      f.done = { status: status, k: deed, p: project, id: ev.id, count: count || 0, n: note || '' };
      if (!f.test) lsSet('rg.dgFinish', f);
      dgThanks(f);
    };
    if (f.test || CHECK || ride.sim) return finish('test', 0);   // staff checks and test drives never count
    var q = lsGet('rg.countq', []); q.push(ev); lsSet('rg.countq', q.slice(-200));   // kept until it has been sent
    if (!navigator.onLine || !/^https:/.test(COUNT_URL)) return finish(local === 'paid' ? 'offline' : local, 0);
    var done = false, t = setTimeout(function () { if (!done) { done = true; finish(local === 'paid' ? 'offline' : local, 0); } }, 12000);
    // a plain text POST is a simple request, so the counter's answer can be read
    fetch(COUNT_URL, { method: 'POST', body: JSON.stringify([ev]) }).then(function (r) { return r.json(); }).then(function (a) {
      if (done) return; done = true; clearTimeout(t);
      lsSet('rg.countq', lsGet('rg.countq', []).filter(function (x) { return x.id !== ev.id; }));
      var st = a && a.deeds && a.deeds[ev.id];
      finish(st || local, a && a.month);
    }).catch(function () { if (done) return; done = true; clearTimeout(t); sendCounts(); finish(local === 'paid' ? 'offline' : local, 0); });
  }
  // ----- 6B: thank you, one small ask -----
  function dgThanks(f) {
    var st = f.done.status, p = dgProject(f.done.p);
    openSheet(function (b) {
      if (st === 'paid') dgHead(b, fmt(tu('Thank you! That\'s $1 to {project}.'), { project: tc(p.name) }));
      else if (st === 'today') dgHead(b, tu('Today\'s $1 is already in'));
      else if (st === 'month') dgHead(b, fmt(tu('You\'ve given ${n} this month'), { n: DG.perRiderMonth }));
      else if (st === 'full') dgHead(b, tu('Wow, Noosa!'));
      else if (st === 'test') dgHead(b, tu('Test drive: nothing counted'));
      else dgHead(b, tu('Saved. It sends when you have signal.'));
      var txt = {
        paid: fmt(tu('Your good deed is in. {brand} will pass your $1 to {project} ({org}).'), { brand: dgBrandName(), project: tc(p.name), org: tc(p.org || 'Noosa Landcare') }),
        today: tu('You\'ve done your $1 good deed for today. Thank you! This one still counts, and there\'s another $1 waiting tomorrow.'),
        month: tu('That\'s the most we give for one rider in a month, and you got there. Thank you! This one still counts, and your $1 a day starts again on the 1st.'),
        full: fmt(tu('{count} good deeds done already this month. We\'ve hit our ${cap} donation limit for this month, but there\'s no reason to stop. Every good deed still counts, and donations start again on the 1st.'), { count: f.done.count || '', cap: DG.monthlyCap }),
        offline: tu('Your good deed is safe on your phone. As soon as you have signal it comes through to us.'),
        test: tu('This was a staff test drive, so no $1 was counted and nothing went on the tracker. The Instagram share below works for real.')
      }[st] || '';
      b.appendChild(el('p', { text: txt }));
      b.appendChild(el('h3', { class: 'dg-h3', text: tu('One small ask: let others know') }));
      b.appendChild(el('p', { text: tu('Your post is ready to go. Share it on Instagram so more visitors join in.') }));
      var pv = el('div', { class: 'dg-preview' });
      dgOrder = null; var ph = dgShuffled()[0];   // a fresh random order every time, not once per app load (Ben, 6/12/2026)
      if (ph) { var pi = el('div', { class: 'dg-pv-ph' }); pi.style.backgroundImage = 'url("' + ph.thumb + '")'; pv.appendChild(pi); }
      var pt = el('div', { class: 'dg-pv-t' });
      pt.appendChild(el('div', { text: '"…' + dgCaptionBody(f).replace(/^.*?(On my ride)/, '$1') + '"' }));
      pt.appendChild(el('div', { class: 'dg-tags', text: (DG.hashtags || []).slice(0, 2).join(' ') }));
      pt.appendChild(el('small', { text: tu('Change the photo on the next screen.') }));
      pv.appendChild(pt); b.appendChild(pv);
      var acts = el('div', { class: 'sheet-actions' });
      var sh = el('button', { class: 'btn full dg-btn', type: 'button' }, dgLeaf() + '<span></span>');
      sh.querySelector('span').textContent = tu('Share to Instagram');
      sh.addEventListener('click', function () { dgShare(f, ph); });
      var dn = el('button', { class: 'btn full plain', type: 'button', text: tu('Done') });
      dn.addEventListener('click', function () { openFinishAgain(); });
      acts.appendChild(sh); acts.appendChild(dn); b.appendChild(acts);
      dgFollow(b);
    }, 'dogood');
  }
  // a follow for the brand they rode with (Ben, 6/12/2026): opens its Instagram page
  function dgFollow(b) {
    var h = (DG.brandHandles || {})[dgBrandId()]; if (!h) return;
    var a = el('a', { class: 'dg-follow', href: 'https://www.instagram.com/' + h.replace(/^@/, '') + '/', target: '_blank', rel: 'noopener' }, svg('star'));
    var sp = el('span'); sp.appendChild(el('b', { text: fmt(tu('Follow {handle} on Instagram'), { handle: h }) }));
    sp.appendChild(el('small', { text: tu('For more Noosa rides, wildlife and the good deeds riders do.') })); a.appendChild(sp);
    b.appendChild(a);
  }
  // ----- the caption -----
  function dgCaptionBody(f) {
    var d = dgDeed(f.done.k), p = dgProject(f.done.p);
    var paid = f.done.status === 'paid' || f.done.status === 'offline' || f.done.status === 'test';   // a test shows the real post
    return fmt(paid ? DG.caption : DG.captionUnpaid, { deed: d.past, brand: dgBrandName(), project: p.caption || p.name });
  }
  function dgTags() {
    var h = (DG.hashtags || []).slice(), hb = (DG.brandHandles || {})[dgBrandId()];
    return h.concat(DG.handles || []).concat(hb ? [hb] : []).join(' ');
  }
  // a story's text sticker can't take the full caption (Ben, 6/12/2026): one short line, our main hashtag, @visitnoosa and the brand's tag
  function dgStoryText() {
    var hb = (DG.brandHandles || {})[dgBrandId()];
    return [DG.storyLine || '', (DG.storyTags || ['#DoGoodNoosa']).join(' ')].concat(DG.handles || []).concat(hb ? [hb] : []).filter(Boolean).join(' ');
  }
  function dgCopy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return dgCopyOld(text); });
    return Promise.resolve(dgCopyOld(text));
  }
  function dgCopyOld(text) {
    var ta = el('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove(); return ok;
  }
  var dgOrder = null;
  function dgShuffled() {
    if (!dgOrder) { dgOrder = (DG.photos || []).slice(); for (var i = dgOrder.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = dgOrder[i]; dgOrder[i] = dgOrder[j]; dgOrder[j] = x; } }
    return dgOrder;
  }
  // the heart leaf for the share image: white leaf, veins cut out (Ben's logo, 6/12/2026)
  function dgLeafCanvas(px) {
    var c = document.createElement('canvas'); c.width = c.height = px * 2; var g = c.getContext('2d'); g.scale(px * 2 / 48, px * 2 / 48);
    g.fillStyle = '#fff'; g.fill(new Path2D('M24 38C13 31 5.5 24 6 15.5C6.5 9 12.5 6 18 8C21 9 23 11 24 13.5C25 11 27 9 30 8C35.5 6 41.5 9 42 15.5C42.5 24 35 31 24 38Z'));
    g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = 2.8; g.stroke(new Path2D('M24 38C24 42 22.5 44.5 19 45.5'));
    g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2; g.stroke(new Path2D('M24 36V15'));
    g.lineWidth = 1.7; g.stroke(new Path2D('M24 22L16.5 16M24 22L31.5 16M24 29L16 23.5M24 29L32 23.5'));
    return c;
  }
  // the share image (Ben, 6/12/2026): the photo filling the frame and, along the bottom, the Do Good Noosa badge, one
  // line saying why the rider is posting it, and the handle of the brand they rode with
  var dgFontP = null;
  function dgFonts() {
    if (!dgFontP) {
      dgFontP = Promise.resolve();
      if (window.FontFace && document.fonts) {
        dgFontP = Promise.all([['700', 'montserrat-700'], ['500', 'montserrat-500']].map(function (x) {
          var ff = new FontFace('DGMont', 'url(card/assets/' + x[1] + '.woff2)', { weight: x[0] });
          return ff.load().then(function (l) { document.fonts.add(l); }, function () {});
        })).catch(function () {});
      }
    }
    return dgFontP;
  }
  function dgWrap(g, t, maxW) {
    var L = [], c = '';
    t.split(' ').forEach(function (w) { var n = c ? c + ' ' + w : w; if (g.measureText(n).width > maxW && c) { L.push(c); c = w; } else c = n; });
    if (c) L.push(c); return L;
  }
  function dgPaid(f) { return !!(f && f.done && (f.done.status === 'paid' || f.done.status === 'offline' || f.done.status === 'test')); }
  // the line under the heading: only the project the rider picked, straight from the projects list, so a new partner
  // names itself (Ben, 6/12/2026): its name, with "Noosa " in front unless the name already says Noosa
  function dgPhotoSub(f) {
    var p = f && f.done ? dgProject(f.done.p) : null, n = p ? p.name : 'Noosa Landcare';
    return fmt((dgPaid(f) ? DG.overlaySub : DG.overlaySubUnpaid) || '', { project: /noosa/i.test(n) ? n : 'Noosa ' + n });
  }
  // the rider's own words, tidied for the photo, or '' when they don't fit (too long, a blocked word, a web or @ address)
  function dgNoteHeading(n) {
    n = String(n || '').replace(/\s+/g, ' ').trim().replace(/[.!,;:\s]+$/, '');
    n = n.replace(/^i\s+(?=\w)/i, '');   // "I removed fishing line" reads "Removed fishing line"
    if (n.length < 4 || n.length > (DG.noteMax || 45)) return '';
    var low = n.toLowerCase(), bad = (DG.noteBlock || []).some(function (w) {
      w = String(w).toLowerCase(); if (!/^[a-z]+$/.test(w)) return low.indexOf(w) >= 0;
      return new RegExp('(^|[^a-z])' + w + '(s|es|ed|ing|y)?($|[^a-z])').test(low);
    });
    if (bad || /https?:|www\.|\.(com|au|net|org)\b|@/.test(low)) return '';
    return n.charAt(0).toUpperCase() + n.slice(1);
  }
  // the heading on the photo (Ben, 8/12/2026): their own words if they typed some, otherwise a random one for their deed,
  // mixed with the ones that suit any deed, so posts don't all say the same thing
  function dgHeading(f) {
    var own = f && f.done ? dgNoteHeading(f.done.n) : ''; if (own) return own;
    var H = DG.headings || {}, k = f && f.done ? f.done.k : '';
    var list = (H[k] || []).concat(H.any || []);
    return list.length ? list[Math.floor(Math.random() * list.length)] : (DG.overlayUnpaid || '');
  }
  // Visit Sunshine Coast photos must be credited to Visit Sunshine Coast; our own say Element Outdoors (Ben, 8/12/2026)
  function dgCredit(ph) { var o = (ph && ph.owner) || DG.creditDefault || ''; return o ? (DG.creditPrefix || '') + o : ''; }
  // the share image (Ben, 8/12/2026): quiet branding. The heading and project line, then a small leaf with DO GOOD NOOSA
  // and the initiative line, bottom left, and a tiny photo credit bottom right. Light shading only behind the words.
  function dgCompose(ph, story, cb, head, sub) {
    var W = 1080, H = story ? 1920 : 1350;
    var img = new Image();
    img.onload = function () { dgFonts().then(function () {
      var c = document.createElement('canvas'); c.width = W; c.height = H; var g = c.getContext('2d');
      var s = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = img.naturalWidth * s, h = img.naturalHeight * s;
      g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      var bottom = H - (story ? 250 : 66);   // clear of Instagram's reply bar on a story
      var gr = g.createLinearGradient(0, bottom - 360, 0, H);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, 'rgba(0,0,0,.38)'); gr.addColorStop(1, 'rgba(0,0,0,.5)');
      g.fillStyle = gr; g.fillRect(0, bottom - 360, W, H - bottom + 360);
      var font = 'DGMont, Montserrat, system-ui, sans-serif', x = 56, maxW = W - x * 2 - 40;
      var hf = story ? 50 : 46, lh = story ? 60 : 56, sf = story ? 31 : 29, sh = story ? 40 : 38, ls = 60;
      // sized to read on a phone, where the image shows about a third of its size (Ben, 8/12/2026: small but legible)
      g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 12;
      // the small lockup
      var l2y = bottom, l1y = bottom - 36, tx = x + ls + 16;
      g.drawImage(dgLeafCanvas(ls), x, l1y - ls + 22, ls, ls);
      g.font = '700 34px ' + font; g.fillText(DG.overlayBrand || 'DO GOOD NOOSA', tx, l1y);
      g.font = '500 26px ' + font; g.globalAlpha = 0.92; g.fillText(DG.overlayInitiative || '', tx, l2y); g.globalAlpha = 1;
      // heading and project line above it; a long heading wraps into even lines
      g.font = '700 ' + hf + 'px ' + font;
      var one = g.measureText(head || '').width, hw = one > maxW ? Math.min(maxW, one / Math.ceil(one / maxW) * 1.18) : maxW;
      var L = dgWrap(g, head || '', hw);
      g.font = '500 ' + sf + 'px ' + font; var S = sub ? dgWrap(g, sub, maxW) : [];
      var y = l1y - ls - 30 - S.length * sh, hy = y - (L.length - 1) * lh;
      g.font = '700 ' + hf + 'px ' + font; L.forEach(function (t, i) { g.fillText(t, x, hy + i * lh); });
      g.font = '500 ' + sf + 'px ' + font; g.globalAlpha = 0.95; S.forEach(function (t, i) { g.fillText(t, x, y + (story ? 48 : 46) + i * sh); }); g.globalAlpha = 1;
      // the credit, small, bottom right: in the corner of a post; on a story level with DO GOOD NOOSA, so the reply bar
      // never covers it and it stays clear of the initiative line
      var cr = dgCredit(ph);
      if (cr) { g.shadowBlur = 6; g.font = '500 21px ' + font; g.globalAlpha = 0.8; g.textAlign = 'right'; g.fillText(cr, W - 36, story ? l1y : H - 22); g.globalAlpha = 1; g.textAlign = 'left'; }
      c.toBlob(function (bl) { cb(bl); }, 'image/jpeg', 0.9);
    }); };
    img.onerror = function () { cb(null); };
    img.src = ph.src;
  }
  // ----- 7 and 7B: share -----
  // ----- 7: share (Ben, 6/12/2026): two choices. A: your own photo, posted in Instagram as usual; we copy our hashtags
  // and tags (or the whole caption) and open Instagram. B: one of our photos; pick it, Share copies our caption and
  // hashtags and opens the phone's share sheet with the photo (a web page can't put a photo into Instagram itself) -----
  function dgOpenInstagram() {
    // the app if it is on the phone (its camera, where the camera roll is one tap away), otherwise instagram.com
    var gone = false, hide = function () { if (document.hidden) gone = true; };
    document.addEventListener('visibilitychange', hide);
    setTimeout(function () { document.removeEventListener('visibilitychange', hide); if (!gone && !document.hidden) window.open('https://www.instagram.com/', '_blank', 'noopener'); }, 1500);
    location.href = 'instagram://camera';
  }
  function dgShare(f, first) {
    if (!f.done) return;
    dgFonts();
    if (!first) dgOrder = null;
    var photos = dgShuffled(), sel = first || photos[0], story = true;
    if (first) { photos = [first].concat(photos.filter(function (p) { return p !== first; })); }
    var cap = dgCaptionBody(f), tags = dgTags(), full = cap + '\n\n' + tags;
    var head = dgHeading(f);   // one heading per visit to this screen
    openSheet(function (b) {
      dgHead(b, tu('Share your good deed'));
      b.appendChild(el('p', { class: 'dg-sub', text: tu('Two ways to post. Either way, our hashtags help more people find Do Good Noosa.') }));
      // A: your own photo
      var a = el('div', { class: 'dg-choice' });
      a.appendChild(el('div', { class: 'dg-choice-t' }, svg('camera') + '<span></span>')); a.lastChild.querySelector('span').textContent = tu('Use your own photo');
      a.appendChild(el('p', { text: tu('Post it in Instagram the usual way. We copy our hashtags and tags so you can paste them in.') }));
      a.appendChild(el('div', { class: 'dg-tags', text: tags }));
      var msgA = el('p', { class: 'note dg-small dg-msg', role: 'status' });
      var goA = el('button', { class: 'btn full dg-btn', type: 'button', text: tu('Copy hashtags and open Instagram') });
      goA.addEventListener('click', function () {
        countTick('share', 'u' + rid());
        dgCopy(tags).then(function (ok) { msgA.textContent = ok ? tu('Hashtags copied. Paste them into your caption.') : tu('Press and hold the hashtags above to copy them.'); dgOpenInstagram(); });
      });
      var capA = el('button', { class: 'dg-link dark', type: 'button', text: tu('Copy our full caption instead') });
      capA.addEventListener('click', function () { dgCopy(full).then(function (ok) { msgA.textContent = ok ? tu('Caption and hashtags copied. Paste them in when you post.') : tu('Press and hold the hashtags above to copy them.'); }); });
      a.appendChild(goA); a.appendChild(capA); a.appendChild(msgA);
      b.appendChild(a);
      // B: one of our photos
      var o = el('div', { class: 'dg-choice' });
      o.appendChild(el('div', { class: 'dg-choice-t' }, dgLeaf() + '<span></span>')); o.lastChild.querySelector('span').textContent = tu('Use one of our photos');
      o.appendChild(el('p', { text: tu('Tap a photo. When you share, our caption and hashtags are copied for you.') }));
      var strip = el('div', { class: 'dg-strip' });
      function pick(p, node) { sel = p; Array.prototype.forEach.call(strip.children, function (n) { n.classList.toggle('on', n === node); }); }
      photos.forEach(function (p, i) {
        var t = el('button', { class: 'dg-ph' + (i === 0 ? ' on' : ''), type: 'button', 'aria-label': p.name || '' });
        t.appendChild(el('img', { alt: '', loading: i < 3 ? 'eager' : 'lazy', src: p.thumb }));
        t.appendChild(el('span', { class: 'dg-ph-badge' }, dgLeaf()));   // the small leaf, as on the shared photo
        t.appendChild(el('span', { class: 'dg-tick' }, svg('check')));
        t.addEventListener('click', function () { pick(p, t); });
        strip.appendChild(t);
      });
      o.appendChild(strip);
      var row = el('div', { class: 'dg-row' });
      var fmtBtns = el('div', { class: 'dg-seg', role: 'group' });
      [['Story', true], ['Post', false]].forEach(function (x) {
        var sb = el('button', { type: 'button', class: x[1] === story ? 'on' : '', text: tu(x[0]) });
        sb.addEventListener('click', function () { story = x[1]; Array.prototype.forEach.call(fmtBtns.children, function (n) { n.classList.toggle('on', n === sb); }); });
        fmtBtns.appendChild(sb);
      });
      row.appendChild(el('span', { class: 'dg-hint', text: tu('Swipe for more') })); row.appendChild(fmtBtns);
      o.appendChild(row);
      var msgB = el('p', { class: 'note dg-small dg-msg', role: 'status' });
      var goB = el('button', { class: 'btn full dg-btn', type: 'button', text: tu('Share this photo') });
      goB.addEventListener('click', function () {
        if (!sel) return;
        var isStory = story, copied = dgCopy(isStory ? dgStoryText() : full);
        countTick('share', 's' + rid());
        dgCompose(sel, story, function (blob) {
          copied.then(function (ok) {
            msgB.textContent = ok ? (isStory ? tu('Story text copied. Pick Instagram, then paste it into a text box.') : tu('Caption and hashtags copied. Pick Instagram, then paste them in.')) : tu('Pick Instagram. Our hashtags are in the box above.');
            if (!blob) return;
            var fl = new File([blob], 'do-good-noosa.jpg', { type: 'image/jpeg' });
            if (navigator.canShare && navigator.canShare({ files: [fl] })) { navigator.share({ files: [fl] }).catch(function () {}); return; }
            var dl = el('a', { href: URL.createObjectURL(blob), download: 'do-good-noosa.jpg' }); document.body.appendChild(dl); dl.click(); dl.remove();
            msgB.textContent += ' ' + tu('The photo is saved to your phone. Open Instagram and pick it.');
          });
        }, head, dgPhotoSub(f));
      });
      o.appendChild(goB); o.appendChild(msgB);
      b.appendChild(o);
      dgFollow(b);
    }, 'dogood');
  }
  function tripIdeasBtn(cls) {
    var bt = el('button', { class: 'btn ' + cls + ' trip-ideas', type: 'button' }, svg('spark'));
    bt.appendChild(el('span', { text: tu('More ideas for your Noosa trip') }));
    bt.addEventListener('click', openIdeas);
    return bt;
  }
  // ---------- trip ideas (Ben, 18/11/2026) ----------
  // The experiences list: our tours (booked through Checkfront with the rider code, which the link carries), the
  // multi-day experience (enquiry, no discount), coaching (call or email) and partner activities (their own deals).
  // Food and drink stays a rider offer on the finish card and is never in this list. It opens from the finish card,
  // from Ride ended, from Trip ideas on the route page and from the Offers list. Booking needs signal: with none the
  // buttons are greyed and say so. Checkfront will not show inside the app, so Book now opens a new tab; the ride page
  // stays where it was in this one.
  function ideaBtn(href, label, cls, icon, inApp) {
    var a = el('a', { class: 'btn ' + cls + ' needs-net', href: href, target: '_blank', rel: 'noopener' }, icon ? svg(icon) : '');
    a.appendChild(el('span', { text: label }));
    a.addEventListener('click', function (e) {
      if (!navigator.onLine) { e.preventDefault(); a.classList.add('no-net'); noSignal(); return; }
      // Open straight away (Ben, 19/11/2026: the buttons needed several taps). The old way checked the page could be
      // reached first, with a 4 second limit and nothing on screen; the tour pages can take longer than that on a first
      // visit, so the first taps did nothing. Now the viewer opens at once with "Loading the page", and only if the page
      // still cannot be reached after 15 seconds does it say there is no signal (with its Back button).
      if (inApp) {
        e.preventDefault();
        openViewer(href);
        canReach(href, 15000).then(function (ok) { if (!ok && !$('viewer').hidden && $('viewer-frame').src === href) viewerOffline(true); });
      }
    });
    if (!navigator.onLine) a.classList.add('no-net');
    return a;
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return legacyCopy(t); });
    return Promise.resolve(legacyCopy(t));
  }
  function legacyCopy(t) {
    var ta = el('textarea', { readonly: 'readonly' }); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove(); return ok;
  }
  function copyBtn(code, cls) {
    var bt = el('button', { class: 'btn ' + (cls || 'primary small') + ' copy-code', type: 'button', text: tu('Copy') });
    bt.addEventListener('click', function () {
      copyText(code).then(function (ok) {
        bt.textContent = ok ? tu('Copied') : code;
        if (ok) setTimeout(function () { bt.textContent = tu('Copy'); }, 2500);
      });
    });
    return bt;
  }
  function ideaPrice(c) {
    var p = el('div', { class: 'idea-price' });
    p.appendChild(el('span', { class: 'ip-from', text: tu('From') }));
    p.appendChild(el('span', { class: 'ip-v', text: '$' + Number(c.price).toLocaleString('en-AU') }));
    if (c.per) p.appendChild(el('span', { class: 'ip-per', text: tu(c.per) }));
    return p;
  }
  function ideaCard(c) {
    var card = el('div', { class: 'idea' + (c.type === 'partner' ? ' partner' : '') });
    if (c.type === 'partner') {
      if (c.logo) { var lw = el('div', { class: 'idea-logo' }); lw.appendChild(el('img', { src: c.logo, alt: c.partner })); card.appendChild(lw); }
    } else {
      var ph = el('div', { class: 'idea-photo' });
      ph.appendChild(el('img', { src: c.photo, alt: '', loading: 'lazy' }));
      if (c.tag) ph.appendChild(el('span', { class: 'idea-tag', text: tu(c.tag) }));
      card.appendChild(ph);
    }
    var body = el('div', { class: 'idea-body' });
    body.appendChild(el('h3', { text: c.type === 'partner' ? tu(c.title) : tu(c.title) }));
    if (c.line) body.appendChild(el('p', { text: tu(c.line) }));
    var acts = el('div', { class: 'idea-acts' });
    if (c.type === 'tour') {
      body.appendChild(ideaPrice(c));
      if (c.save) {   // the card's own offer (Ben, 18/11/2026: the discount is listed on each card, nothing else explains it)
        var sv = el('div', { class: 'idea-save' });
        var st = el('div'); st.appendChild(el('div', { text: fmt(tu('{n}% off with code {code}'), { n: c.save, code: IDEAS.code }) }));
        st.appendChild(el('div', { class: 'idea-save-how', text: tu('Paste it in the Promo box when you book.') }));
        sv.appendChild(st);
        sv.appendChild(copyBtn(IDEAS.code, 'outline small'));
        body.appendChild(sv);
      }
      if (c.page) acts.appendChild(ideaBtn(c.page, tu('Details'), 'outline', null, c.frame));
      acts.appendChild(ideaBtn(c.book, tu('Book now'), 'primary', null, c.frame));
    } else if (c.type === 'enquiry') {
      body.appendChild(ideaPrice(c));
      acts.appendChild(ideaBtn(c.page, tu(c.button || 'Find out more'), 'primary one', null, c.frame));
    } else if (c.type === 'contact') {
      if (c.phoneHref) { var call = el('a', { class: 'btn primary', href: c.phoneHref }, svg('phone')); call.appendChild(el('span', { text: tu('Call us') })); acts.appendChild(call); }
      if (c.email) { var em = el('a', { class: 'btn outline', href: 'mailto:' + c.email + '?subject=' + encodeURIComponent(tu('Private mountain bike coaching')) }, svg('mail')); em.appendChild(el('span', { text: tu('Email us') })); acts.appendChild(em); }
      body.appendChild(el('p', { class: 'idea-contact', text: [c.phone, c.email].filter(Boolean).join('  ·  ') }));
    } else if (c.type === 'partner') {
      if (c.phoneHref) { var pc = el('a', { class: 'btn primary', href: c.phoneHref }, svg('phone')); pc.appendChild(el('span', { text: tu('Call') })); acts.appendChild(pc); }
      if (c.url) acts.appendChild(ideaBtn(c.url, tu('Visit website'), 'outline', null, false));
    }
    body.appendChild(acts);
    card.appendChild(body);
    return card;
  }
  function openIdeas() {
    if (!IDEAS || !IDEAS.cards || !IDEAS.cards.length) { notice(tu('Trip ideas'), [tu('Needs mobile signal')]); return; }
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('Trip ideas') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('More ideas for your Noosa trip') }));
      var ours = IDEAS.cards.filter(function (c) { return c.type !== 'partner'; }), partners = IDEAS.cards.filter(function (c) { return c.type === 'partner'; });
      b.appendChild(el('div', { class: 'kicker idea-k', text: tu('Our experiences') }));
      ours.forEach(function (c) { b.appendChild(ideaCard(c)); });
      if (partners.length) {
        b.appendChild(el('div', { class: 'kicker idea-k', text: tu('More to do in Noosa: partner deals') }));
        partners.forEach(function (c) { b.appendChild(ideaCard(c)); });
      }
      if (IDEAS.allTours) { var all = el('div', { class: 'sheet-actions' }); all.appendChild(ideaBtn(IDEAS.allTours, tu('See all our tours'), 'outline full', null, true)); b.appendChild(all); }
      b.appendChild(el('p', { class: 'note', text: tu('Prices in AUD, including GST.') }));
    }, 'ideas');
  }
  function inspireBtn(cls) {
    var bt = el('button', { class: 'btn ' + (cls || 'primary full') + ' inspire', type: 'button' }, svg('spark'));
    bt.appendChild(el('span', { text: tu('Inspire my next activity') }));
    bt.addEventListener('click', openIdeas);
    return bt;
  }
  // End ride while riding (Ben, 18/11/2026, mock 2a): a check first, with Pause as the other way to stop for a while.
  function confirmEndRide() {
    if (!ride.active) return endRide();
    openSheet(function (b) {
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('End your ride?') }));
      b.appendChild(el('p', { text: tu('Your route stays saved on this phone.') }));
      b.appendChild(el('p', { class: 'note', text: tu('Stopping for a coffee or a swim? Pause keeps your place and stops the off route warnings.') }));
      var acts = el('div', { class: 'sheet-actions' });
      var end = el('button', { class: 'btn primary full', type: 'button', text: tu('End ride') });
      end.addEventListener('click', function () { closeSheet(); endRide({ early: true }); });
      var pause = el('button', { class: 'btn outline full', type: 'button', text: tu('Pause instead') });
      pause.addEventListener('click', function () { closeSheet(); pauseRide(); });
      var keep = el('button', { class: 'btn outline full', type: 'button', text: tu('Keep riding') });
      keep.addEventListener('click', closeSheet);
      [end, pause, keep].forEach(function (x) { acts.appendChild(x); });
      b.appendChild(acts);
    });
  }
  // After ending early (mock 2b): no Land and Sea card, straight to the ideas.
  // Do Good shows here too once the rider has ridden enough of the route (DG.earlyShare, half by default; Ben, 6/12/2026:
  // riders who stop short of the finish still get their good deed)
  function openEnded(share) {
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('Ride ended') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Thanks for riding with us.') }));
      b.appendChild(el('p', { text: tu('Your route is still saved on this phone, so you can pick it up again any time.') }));
      if ((share || 0) >= (DG && DG.earlyShare != null ? DG.earlyShare : 0.5)) dgFinishBlock(b);
      if (IDEAS && IDEAS.cards && IDEAS.cards.length) {
        b.appendChild(el('div', { class: 'kicker idea-k', text: tu('More ideas for your Noosa trip') }));
        b.appendChild(el('p', { text: tu('Kayak with stingrays, ride with a guide, or try something new.') }));
        var acts = el('div', { class: 'sheet-actions' }); acts.appendChild(inspireBtn()); b.appendChild(acts);
      }
    });
  }
  // ---------- GPX download (Ben, 15/11/2026: make it obvious). A button on the ride page under Start riding and the
  // first thing in Settings, on rides whose Ride Desk card has it switched on. The file is not kept on the phone, so
  // with no signal the rider is told instead of getting a failed download. ----------
  function gpxTap(e) {
    if (navigator.onLine) return;
    e.preventDefault();
    notice(tu('Download this ride as a GPX file'), [tu('Needs mobile signal')]);
  }
  function gpxLink(cls, label) {
    var a = el('a', { class: 'btn ' + cls + ' gpx-btn', href: R.gpx, download: R.slug + '.gpx' }, svg('download'));
    a.appendChild(el('span', { text: label }));
    a.addEventListener('click', gpxTap);
    return a;
  }
  function openSettings() {
    openSheet(function (b) {
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Settings') }));
      function group(label) { var g = el('div', { class: 'set-group' }); g.appendChild(el('div', { class: 'set-label', text: label })); b.appendChild(g); return g; }
      // The GPX download comes first, as a solid button (Ben, 15/11/2026: at the very bottom of this sheet nobody
      // could find it). Every ride has it since 16/11/2026 (Ben).
      if (R && R.gpx) {
        var gg = group(tu('Bike computer'));
        gg.appendChild(gpxLink('primary full', tu('Download this ride as a GPX file')));
        gg.appendChild(el('p', { class: 'note', text: tu('For Garmin, Wahoo and other bike computers. The file holds the route line only.') }));
      }
      function seg(g, opts, val, onPick) {
        var s = el('div', { class: 'seg' });
        opts.forEach(function (o) {
          var bt = el('button', { type: 'button', 'aria-pressed': String(o[0] === val), text: o[1] });
          bt.addEventListener('click', function () { onPick(o[0]); openSettings(); });
          s.appendChild(bt);
        });
        g.appendChild(s);
      }
      seg(group(tu('Units')), [['metric', tu('Metric (km)')], ['imperial', tu('Imperial (miles)')]], S.units, function (v) { S.units = v; saveSettings('units'); refreshAll(); });
      var lg = group(tu('Language')), grid = el('div', { class: 'lang-grid' });
      LANGS.forEach(function (l) {
        var bt = el('button', { type: 'button', 'aria-pressed': String(l[0] === S.lang), lang: l[0], text: l[1] });
        bt.addEventListener('click', function () { S.lang = l[0]; saveSettings('lang'); refreshAll(); precacheVoice(); openSettings(); });
        grid.appendChild(bt);
      });
      lg.appendChild(grid);
      if (S.lang !== 'en' && !(S.natural && VOICE[S.lang]) && !pickVoice(S.lang) && voices.length) lg.appendChild(el('p', { class: 'note', text: tu('This phone has no voice for this language, so directions are shown on screen and spoken in English.') }));
      var vg = group(tu('Voice and screen')), cl = el('div', { class: 'card-list' });
      function toggle(title, sub, key, after) {
        var row = el('div', { class: 'toggle-row' }), t = el('div');
        t.appendChild(el('div', { class: 'tr-t', text: title })); if (sub) t.appendChild(el('div', { class: 'tr-s', text: sub }));
        var sw = el('button', { class: 'switch', type: 'button', 'aria-pressed': String(!!S[key]), 'aria-label': title });
        sw.addEventListener('click', function () { S[key] = !S[key]; if (key === 'stories') saveStoryPick(); else saveSettings(key); sw.setAttribute('aria-pressed', String(S[key])); if (after) after(); });
        row.appendChild(t); row.appendChild(sw); cl.appendChild(row);
      }
      toggle(tu('Spoken directions'), null, 'voice', updateVoiceBtn);
      toggle(tu('Natural voice'), tu("Clearer recorded voice. Turn off to use your phone's own voice."), 'natural', function () { stopSpeech(); precacheVoice(); });
      toggle(tu('Chime at turns'), tu('A short ding as you reach each turn'), 'chime', function () { if (S.chime) { var a = new Audio(CHIME_URL); try { var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} } });
      toggle(tu('Point of interest stories'), tu('Hear a short overview as you reach each point of interest'), 'stories', explainStories);
      toggle(tu('Battery saver'), tu('Blacks out the map between turns'), 'saver', saverTick);
      vg.appendChild(cl);
      seg(group(tu('Map')), [[false, tu('Standard')], [true, tu('Satellite')]], S.sat, function (v) { setSatellite(v); });
      var mg = b.lastChild; mg.appendChild(el('p', { class: 'note', text: tu('Satellite view needs signal.') }));
      seg(group(tu('Map direction')), [['travel', tu('Turns with you')], ['north', tu('North at the top')]], S.mapUp, function (v) { setMapUp(v); });
      if (R && CHECK) {
        var chkBtn = el('button', { class: 'btn primary full', type: 'button', text: 'Check directions step by step' });
        chkBtn.addEventListener('click', function () { closeSheet(); openCheck(); });
        b.appendChild(chkBtn);
        var demo = el('button', { class: 'btn outline full', type: 'button', text: tu('Test drive: watch the route play through') });
        demo.addEventListener('click', function () { closeSheet(); startSim(); });
        b.appendChild(demo);
      }
      b.appendChild(el('div', { class: 'ver', text: 'Ride Guide ' + BUILD + (R ? ' · ' + R.version : '') }));
    });
  }

  // ---------- staff check: step through every direction and stop ----------
  var chk = { i: 0, items: null, ring: null, box: null };
  function checkItems() {
    var out = [];
    R.cues.forEach(function (c) { out.push({ d: c.d, cue: c }); });
    R.stops.forEach(function (s) {
      if (FACILITY[s.kind] || s.kind === 'finish') return;
      if (s.kind === 'caution') (s.ds || [s.d]).forEach(function (d, k, all) { out.push({ d: d, stop: s, pass: all.length > 1 ? k + 1 : 0, of: all.length }); });
      else out.push({ d: s.d, stop: s });
    });
    // a direction given at a stop (turn around, or leaving an arrival stop) is heard after the stop, so list it after it
    var at = {}; R.stops.forEach(function (s) { at[s.id] = s.d; });
    out.forEach(function (it) { it.o = it.d; if (it.cue && it.cue.after && at[it.cue.after] !== undefined) it.o = Math.max(it.d, at[it.cue.after] + 0.01); });
    out.sort(function (a, b) { return a.o - b.o || (a.cue ? -1 : 1); });
    return out;
  }
  function openCheck() {
    if (!R || !map) return;
    if (ride.active) { ride.active = false; stopGps(); stopSim(); }
    closeSheet();
    chk.items = checkItems();
    show('check');
    if (!chk.box) {
      chk.box = el('div', { id: 'check-panel' });
      document.body.appendChild(chk.box);
    }
    if (!chk.ring) { var rw = el('div', { class: 'check-ring-wrap' }); rw.appendChild(el('div', { class: 'check-ring' })); chk.ring = new maplibregl.Marker({ element: rw }).setLngLat(pointAt(0)).addTo(map); }
    stepCheck(Math.min(chk.i, chk.items.length - 1));
  }
  function closeCheck() {
    stopSpeech();
    if (chk.ring) { chk.ring.remove(); chk.ring = null; }
    openRoute();
  }
  function hearCheck(it) {
    stopSpeech();
    var was = S.voice; S.voice = true;
    if (it.cue) sayContent(it.cue.n, it.cue.t === 'danger' ? tu('Caution.') : null, { interrupt: true });
    else if (it.stop.kind === 'caution') { sayContent(it.stop.name, tu('Caution.'), { interrupt: true }); if (it.stop.text) sayContent(it.stop.text); }
    else {
      // exactly what a rider hears on arrival (name, then the pin's words)
      if (!it.stop.plain && it.stop.kind !== 'turn') say(tu('You have reached a point of interest.'), { interrupt: true });
      sayContent(it.stop.name);
      if (it.stop.text) sayContent(it.stop.text);
    }
    S.voice = was;
  }
  function stepCheck(i) {
    var items = chk.items; if (!items || !items.length) return;
    chk.i = i = Math.max(0, Math.min(items.length - 1, i));
    var it = items[i], p = pointAt(it.d), b = chk.box;
    chk.ring.setLngLat(p);
        b.innerHTML = '';
    var top = el('div', { class: 'ck-top' });
    var back = el('button', { class: 'ck-link', type: 'button', text: 'Back to route' });
    back.addEventListener('click', closeCheck);
    top.appendChild(back);
    top.appendChild(el('span', { class: 'ck-count', text: (i + 1) + ' of ' + items.length }));
    b.appendChild(top);
    var kind, icon, text, sub;
    var km = distText(it.d);
    if (it.cue) {
      kind = it.cue.t === 'danger' ? 'Caution (direction)' : 'Direction';
      icon = cueIcon(it.cue.t); text = it.cue.n;
      var prev = items.slice(0, i).reverse().filter(function (x) { return x.cue; })[0];
      sub = 'At ' + km + (prev ? ', ' + distText(it.d - prev.d) + ' after the last direction' : '') + '. The ring is where the turn is.';
    } else {
      var s = it.stop;
      kind = s.kind === 'caution' ? 'Caution' + (it.pass ? ' (pass ' + it.pass + ' of ' + it.of + ')' : '') : 'Stop: ' + kindLabel(s.kind);
      icon = s.kind; text = s.name;
      sub = 'At ' + km + (s.kind === 'caution' ? '. Read about ' + CFG.stops.cautionWarningMetres + ' m before the ring.' : '. Read when the rider reaches it.') + (s.off ? ' Pin is ' + s.off + ' m off the route.' : '');
    }
    var row = el('div', { class: 'ck-row' });
    row.appendChild(el('div', { class: 'ck-icon' + (it.cue ? '' : ' ' + it.stop.kind) }, svg(icon)));
    var m = el('div', { class: 'ck-main' });
    m.appendChild(el('div', { class: 'ck-kind', text: kind }));
    m.appendChild(el('div', { class: 'ck-text', text: text }));
    m.appendChild(el('div', { class: 'ck-sub', text: sub }));
    row.appendChild(m); b.appendChild(row);
    var nav = el('div', { class: 'ck-nav' });
    var pv = el('button', { class: 'btn outline', type: 'button', text: '‹ Back' });
    var hr = el('button', { class: 'btn outline', type: 'button', text: 'Hear it' });
    var nx = el('button', { class: 'btn primary', type: 'button', text: 'Next ›' });
    pv.disabled = i === 0; nx.disabled = i === items.length - 1;
    // each step is spoken as soon as it is shown (a tap, so phones allow the sound); Hear it repeats it
    pv.addEventListener('click', function () { stepCheck(chk.i - 1); hearCheck(chk.items[chk.i]); });
    nx.addEventListener('click', function () { stepCheck(chk.i + 1); hearCheck(chk.items[chk.i]); });
    hr.addEventListener('click', function () { hearCheck(it); });
    nav.appendChild(pv); nav.appendChild(hr); nav.appendChild(nx);
    b.appendChild(nav);
    // fixes are made in Ride with GPS (the master); the app picks them up within the hour
    var links = el('div', { class: 'ck-links' });
    if (!it.cue) {
      var op = el('button', { class: 'ck-link', type: 'button', text: 'Open the stop card' });
      op.addEventListener('click', function () { openStop(it.stop); });
      links.appendChild(op);
    }
    var cueNo = it.cue ? R.cues.indexOf(it.cue) + 1 : 0;
    var fix = el('a', { class: 'ck-link', target: '_blank', rel: 'noopener',
      href: it.cue ? 'https://ridewithgps.com/routes/' + R.rwgps + '/edit' : 'https://ridewithgps.com/organizations/15663-by-earth-and-ocean/poi_library',
      text: it.cue ? 'Fix in Ride with GPS (cue ' + cueNo + ')' : 'Fix in the POI Library' });
    if (R.rwgps || !it.cue) links.appendChild(fix);
    b.appendChild(links);
    map.easeTo({ center: p, zoom: Math.max(map.getZoom(), 17), duration: 500, offset: [0, -Math.round((b.offsetHeight || 240) / 2)] });
  }

  // ---------- simulator (test drive) ----------
  function startSim() {
    if (!ride.active) startRide(false);
    stopGps(); stopSim();
    ride.dgTest = doGoodOn();   // ends on the finish card with Do Good in test mode: nothing counted (Ben, 6/12/2026)
    // about a minute for any route (Ben, 6/12/2026), never under the old 12 m a step
    var d = 0, step = Math.max(12, Math.min(150, Math.ceil((R.distance || 0) / 150)));
    ride.sim = setInterval(function () {
      d += step;
      if (d > R.distance + 20) { stopSim(); return; }
      var p = pointAt(Math.min(d, R.distance));
      onFix({ coords: { latitude: p[1], longitude: p[0], accuracy: 8, heading: null, speed: step / 0.4 } });
    }, 400);
    banner(tu('Test drive running. Tap End ride to stop.'), 'caution', 6000);
  }
  function stopSim() { if (ride.sim) { clearInterval(ride.sim); ride.sim = null; } }

  // ---------- route page ----------
  function applyBrand() {
    var c = R.brand.colors, root = document.documentElement.style;
    ['primary', 'primary2', 'accent', 'line', 'ground', 'surface', 'sand', 'ink', 'muted'].forEach(function (k) { if (c[k]) root.setProperty('--' + k, c[k]); });
    var m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', c.primary);
    var wm = $('route-wordmark'); wm.innerHTML = ''; wm.classList.toggle('has-logo', !!R.brand.logo);
    if (R.brand.logo) wm.appendChild(el('img', { src: R.brand.logo, alt: R.brand.name }));
    else R.brand.wordmark.forEach(function (w) { wm.appendChild(el('span', { text: w })); });
    document.title = R.name + ' | ' + R.brand.name;
  }
  function renderRoute() {
    $('route-name').textContent = tc(R.name);
    $('st-dist').textContent = S.units === 'imperial' ? (R.distance / 1609.344).toFixed(1) + ' mi' : (R.distance / 1000).toFixed(1) + ' km';
    $('st-gain').textContent = climbText(R.gain);
    $('st-time').textContent = timeText(R.distance / rideSpeed());
    $('route-about').hidden = !tc(R.description || '');
    // Ben, 16/10/2026: no offer card on the ride page (it read like an ad). Coupons open from their own button
    // (6/12/2026), come up near partners, and are shown again on the finish card.
    var ow = $('route-offers'); ow.innerHTML = ''; ow.hidden = true;
    var nc = coupons().length;
    $('route-coupons-n').textContent = nc ? String(nc) : '';
    $('b-offers-n').textContent = nc ? String(nc) : '';
    applyDoGood();
    $('route-lang').textContent = S.lang.toUpperCase();
    $('route-units').textContent = S.units === 'imperial' ? 'mi' : 'km';
    var p = lsGet(progressKey(), null);
    var resumable = p && p.version === R.version && p.d > 150 && Date.now() - p.ts < 8 * 3600 * 1000;
    $('start-label').textContent = tu(resumable ? 'Continue my ride' : 'Start riding');
    $('start-btn').dataset.resume = resumable ? '1' : '';
    // Your routes (Ben, 9/11/2026): always shown on the route page, from the first scan, so riders know every route
    // they open is kept in one list on the phone. The icon carries the count.
    var nRoutes = Math.max(1, Object.keys(routeIndex).length);
    // 6/12/2026 (Ben): one Your routes button, top right beside language and km: a small map and the number
    $('route-back-count').textContent = String(nRoutes);
    $('route-back').setAttribute('aria-label', fmt(tu('Your routes ({n})'), { n: nRoutes }));
  }
  function refreshAll() {
    applyStaticText();
    if (R) { renderRoute(); addMarkers(); if (ride.active) renderRide(); }
    renderHome();
  }
  function openRoute() {
    closeSheet();
    show('route');
    renderRoute();
    if (map) { fitRoute(); }
    // the Before you start notice comes up once the opening screen or welcome has gone (4/12/2026)
    // then the Do Good intro, once per phone (afterOpening, 6/12/2026)
    if ((needNotice() || dgIntroDue() || dgPending) && !ride.active) { if (introOpen()) intro.after = afterOpening; else setTimeout(afterOpening, 300); }
  }
  function useRoute(key, data) {
    R = data; R.key = key;
    setRouteClips();
    applyRouteSettings();
    applyBrand();
    applyStaticText();
    if (!map) initMap(); else { addRouteLayers(); fitRoute(); }
    addMarkers();
    openRoute();
    if (CHECK) openCheck();
    saveOffline();
    precacheVoice();
    countOpen();
    setTimeout(checkArrival, 1500);
  }

  // ---------- in-app page viewer (the ride keeps running underneath) ----------
  function viewerOffline(on) {
    var bar = document.getElementById('viewer-offline');
    if (!on) { if (bar) bar.hidden = true; return; }
    if (!bar) {
      bar = el('div', { class: 'viewer-offline', id: 'viewer-offline', role: 'status' });
      bar.appendChild(el('span', { text: tu('No signal. This page needs mobile signal.') }));
      var bk = el('button', { class: 'btn accent small', type: 'button', text: tu(ride.active ? 'Back to my ride' : 'Back to the route') });
      bk.addEventListener('click', function () { closeViewer(false); });
      bar.appendChild(bk);
      $('viewer').insertBefore(bar, $('viewer').children[1] || null);
    }
    bar.hidden = false;
  }
  function openViewer(url) {
    viewerOffline(false);
    closeSheet();
    $('viewer-frame').src = url;
    $('viewer-ext').href = url;
    $('viewer-back-label').textContent = tu(ride.active ? 'Back to my ride' : 'Back to the route');
    $('viewer').hidden = false;
    updateViewerCue();
    try { history.pushState({ rgViewer: 1 }, ''); } catch (e) {}
  }
  function closeViewer(fromPop) {
    if ($('viewer').hidden) return;
    $('viewer').hidden = true;
    $('viewer-frame').src = 'about:blank';
    if (!fromPop) { try { if (history.state && history.state.rgViewer) history.back(); } catch (e) {} }
  }
  function updateViewerCue() {
    var v = $('viewer-cue');
    if (!v || $('viewer').hidden) return;
    v.textContent = ride.active && ride.fix ? ($('cue-dist').textContent ? $('cue-dist').textContent + ': ' : '') + $('cue-text').textContent : '';
  }

  // ---------- getting back to a route ----------
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; });
  function isStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function siteAddress() { return location.origin + location.pathname.replace(/index\.html$/, ''); }
  // ---------- before you ride (Ben, 20/10/2026) ----------
  // A short risk card, shown the first time a ride is started on a phone; "I understand" starts the ride and is kept for
  // that ride on that phone. The same card opens from the line under Start riding. Test drive and staff check links skip it.
  function riskKey() { return baseRoute().slug || baseRoute().key; }
  function riskSeen() { var m = lsGet('rg.risk', {}); return !!m[riskKey()]; }
  function openRisk(go) {
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('Before you ride') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('You ride at your own risk') }));
      b.appendChild(el('p', { text: tu('Check the conditions on the day, including weather, tracks and traffic, and choose a ride that suits your fitness and riding ability.') }));
      b.appendChild(el('p', { text: tu('Never ride through flood water or flooded creeks. If conditions look unsafe or beyond your ability, turn back and use your phone\'s maps app to find a safe way back.') }));
      b.appendChild(el('p', { text: tu('Follow the road rules and wear your helmet. Queensland law says your phone must be in a phone mount while you ride. Never hold it or rest it on your body.') }));
      var acts = el('div', { class: 'sheet-actions' });
      var ok = el('button', { class: 'btn primary full', type: 'button', text: tu('I understand') });
      ok.addEventListener('click', function () {
        var m = lsGet('rg.risk', {}); m[riskKey()] = Date.now(); lsSet('rg.risk', m);
        closeSheet();
        if (go) go();
      });
      acts.appendChild(ok); b.appendChild(acts);
    }, 'riskcard');
  }
  // ---------- before you start: don't lose your map (Ben, 11/11/2026) ----------
  // Customers who aren't tech savvy kept losing the map (private tabs, closed tabs, location off). A red notice comes up
  // first when a route opens in a browser tab, until the rider taps the button for that route on that phone. A home
  // screen icon, staff check links and Test drive skip it. The fourth point shows on loops only.
  function noticeSeen() { var m = lsGet('rg.notice', {}); return !!m[riskKey()]; }
  // a home screen app skips it (the rider saw it in the browser first), except on a ?fresh open, which Android hands to
  // the installed app (Ben, 4/12/2026)
  function needNotice() { return !CHECK && (FRESH || !isStandalone()) && !noticeSeen(); }
  // The button waits 20 seconds (Ben, 4/12/2026, first 15, then 20; it replaced the "did you really read it?" check of 12/11/2026). The
  // 20 s run from when the notice first came up on this phone and are worked out from the clock, so time spent away
  // (a notification, Settings to turn location on), a reload or closing the notice with X all count. Once a phone has
  // waited, the button is live straight away on every later ride. It can never stay greyed out longer than 20 s: the
  // wait is the smaller of the clock and the page's own timer, a clock that has gone backwards counts as waited, and if
  // the phone won't keep anything (some private tabs) the worst case is another 20 s. Change the wording only with Ben.
  var NOTICE_WAIT = 20000, noticeT0 = 0, noticePerf0 = 0, noticeTick = null;
  function noticeWaited() { return !!lsGet('rg.noticeWaited', 0) || noticeT0 === -1; }
  function noticeStartWait() {
    if (noticeWaited() || noticeT0) return;
    var t = lsGet('rg.noticeT0', 0);
    noticeT0 = t && t <= Date.now() ? t : Date.now();
    if (!t) lsSet('rg.noticeT0', noticeT0);
    noticePerf0 = window.performance && performance.now ? performance.now() : 0;
  }
  function noticeLeft() {
    if (noticeWaited()) return 0;
    if (!noticeT0) noticeStartWait();
    var byClock = Date.now() - noticeT0;
    if (byClock < 0) byClock = NOTICE_WAIT;                       // clock moved backwards: don't hold the rider
    var byPage = noticePerf0 && window.performance ? performance.now() - noticePerf0 : byClock;
    var left = NOTICE_WAIT - Math.max(byClock, byPage);
    if (left <= 0) { noticeT0 = -1; lsSet('rg.noticeWaited', Date.now()); return 0; }
    return Math.min(left, NOTICE_WAIT);
  }
  var noticeNudge = 0;   // when an early tap's "Please read all the notes first" stops showing
  function noticeWaitText(left) {
    if (Date.now() < noticeNudge) return tu('Please read all the notes first');
    var n = Math.ceil(left / 1000);
    return n === 1 ? tu('This button will be ready in 1 second') : fmt(tu('This button will be ready in {n} seconds'), { n: n });
  }
  // updates whichever notice button is showing (the notice is redrawn when the location answer arrives)
  function noticeUpdate() {
    var ok = document.querySelector('#sheet .notice-ok');
    if (!ok || !isNoticeOpen()) { if (noticeTick) { clearInterval(noticeTick); noticeTick = null; } return; }
    var left = noticeLeft(), lbl = ok.querySelector('.nw-label'), fill = ok.querySelector('.nw-fill');
    if (left > 0) {
      ok.classList.add('waiting'); ok.setAttribute('aria-disabled', 'true');   // not disabled, so an early tap can be answered
      if (lbl) lbl.textContent = noticeWaitText(left);
      if (fill) fill.style.width = Math.round((1 - left / NOTICE_WAIT) * 100) + '%';
    } else if (ok.classList.contains('waiting')) {
      ok.classList.remove('waiting'); ok.removeAttribute('aria-disabled');
      if (lbl) lbl.textContent = tu('I\'ve read this. I\'ve done it, or chosen not to.');
      if (fill) fill.remove();
    }
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) noticeUpdate(); });
  window.addEventListener('focus', noticeUpdate);
  window.addEventListener('pageshow', noticeUpdate);
  function acceptNotice() {
    var m = lsGet('rg.notice', {}); m[riskKey()] = Date.now(); lsSet('rg.notice', m);
    if (noticeTick) { clearInterval(noticeTick); noticeTick = null; }
    closeSheet();
    if (dgIntroDue() && !ride.active) setTimeout(function () { if (!sheetOpen()) openDoGood(); }, 350);   // the Do Good intro comes next (6/12/2026)
  }
  // What the phone can tell us (12/11/2026): private tab, location permission, battery. Each is true/false/null
  // (null = can't tell, so the point is shown in full). Private tab detection follows the detectIncognito library's
  // tests (WebKit storage error, Chromium storage quota, Firefox storage error); each test fails safe to null.
  function noticeChecks(cb) {
    var out = { priv: null, loc: null, batt: null, perm: null }, left = 3, done = false;
    function one() { if (--left === 0 && !done) { done = true; cb(out); } }
    setTimeout(function () { if (!done) { done = true; cb(out); } }, 1500);
    // private tab
    (function () {
      function set(v) { out.priv = v; one(); }
      try {
        var ua = navigator.userAgent, webkit = /AppleWebKit/.test(ua) && !/Chrome|CriOS|Android/.test(ua) || /iPhone|iPad|iPod/.test(ua);
        if (webkit || /Firefox|FxiOS/.test(ua) && !/iPhone|iPad/.test(ua)) {
          if (navigator.storage && typeof navigator.storage.getDirectory === 'function') {
            navigator.storage.getDirectory().then(function () { set(false); }, function (e) {
              var m = String(e && e.message || e);
              set(/unknown transient reason|Security error/i.test(m) ? true : null);
            });
          } else set(null);
        } else if (navigator.webkitTemporaryStorage && navigator.webkitTemporaryStorage.queryUsageAndQuota) {
          navigator.webkitTemporaryStorage.queryUsageAndQuota(function (u, quota) {
            var lim = (performance && performance.memory && performance.memory.jsHeapSizeLimit) || 1073741824;
            set(Math.round(quota / 1048576) < Math.round(lim / 1048576) * 2);
          }, function () { set(null); });
        } else set(null);
      } catch (e) { set(null); }
    })();
    // location (12/11/2026): ask the phone straight away, so its own "Allow location?" question comes up first.
    // The answer updates the notice when it arrives: granted, denied (blocked for this page), off (no location from
    // the phone) or null (can't tell). Until then st.loc is 'asking' (or the permission hint if the browser gives one).
    out.loc = 'asking';
    try {
      navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
        if (out.loc === 'asking' && (p.state === 'granted' || p.state === 'denied')) out.loc = p.state;
        out.perm = p; one();
      }, function () { one(); });
    } catch (e) { one(); }
    askLocation(function (state) { out.loc = state; if (noticeState && isNoticeOpen()) openNotice(); });
    // battery (Android Chrome; iPhones don't share it)
    try {
      if (navigator.getBattery) navigator.getBattery().then(function (bt) { out.batt = { level: bt.level, charging: bt.charging }; one(); }, function () { one(); });
      else one();
    } catch (e) { one(); }
  }
  var noticeState = null;
  function askLocation(cb) {
    if (!('geolocation' in navigator)) { cb(null); return; }
    try {
      navigator.geolocation.getCurrentPosition(function () { cb('granted'); },
        function (err) { cb(err.code === 1 ? 'denied' : err.code === 2 ? 'off' : null); },
        { enableHighAccuracy: false, maximumAge: 600000, timeout: 20000 });
    } catch (e) { cb(null); }
  }
  // How to turn location on, for the rider's own phone and browser (notice How? and the map's location help)
  function locSteps() {
    var ua = navigator.userAgent;
    if (isIOS()) return [tu('Open your phone\'s Settings app.'), tu('Tap Privacy & Security, then Location Services, and turn it on.'),
      /CriOS/.test(ua) ? tu('Scroll down to Chrome and choose While Using the App.') : tu('Scroll down to Safari Websites and choose While Using the App.')]
      // Safari's own Location setting (Settings, Apps, Safari, Location) set to Deny blocks every site silently, with no
      // question on screen (Ben's test, 12/11/2026), so the Safari steps cover it too
      .concat(/CriOS|FxiOS|EdgiOS/.test(ua) ? [] : [tu('Go back to Settings, tap Apps, then Safari, then Location, and choose Ask or Allow.')])
      .concat([tu('Come back to this page and reload it.')]);
    return [tu('Swipe down from the top of the screen and turn on Location.'), tu('In your browser, tap the icon at the left of the address bar, then Permissions or Site settings, and allow Location.'),
      tu('Reload this page.')];
  }
  function openLocHelp() {
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('Location') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Turn on location') }));
      b.appendChild(el('p', { text: tu('The map needs your location to show the blue dot and guide you.') }));
      b.appendChild(stepsList(locSteps()));
      var acts = el('div', { class: 'sheet-actions' });
      var rl = el('button', { class: 'btn primary full', type: 'button', text: tu('Reload this page') });
      rl.addEventListener('click', function () { saveProgress(true); location.replace(location.pathname + '#' + R.key); location.reload(); });
      var done = el('button', { class: 'btn outline full', type: 'button', text: tu('Done') });
      done.addEventListener('click', closeSheet);
      acts.appendChild(rl); acts.appendChild(done); b.appendChild(acts);
    });
  }
  function openNotice() {
    noticeStartWait();
    try { history.replaceState(null, '', location.pathname + '#' + R.key); } catch (e) {}   // so Add to Home Screen opens this route
    if (!noticeState) { noticeChecks(function (st) { noticeState = st; if (st.perm) st.perm.onchange = function () { st.loc = st.perm.state; if (isNoticeOpen()) openNotice(); }; openNotice(); }); return; }
    var st = noticeState;
    openSheet(function (b) {
      // language picker inside the notice: the top bar's language button sits under the sheet's backdrop (11/11/2026)
      var top = el('div', { class: 'notice-top' });
      top.appendChild(el('div', { class: 'kicker notice-kicker', text: tu('Important') }));
      var sel = el('select', { class: 'notice-lang', 'aria-label': tu('Language') });
      LANGS.forEach(function (l) { var o = el('option', { value: l[0], lang: l[0], text: l[1] }); if (l[0] === S.lang) o.selected = true; sel.appendChild(o); });
      sel.addEventListener('change', function () { S.lang = sel.value; saveSettings('lang'); refreshAll(); precacheVoice(); openNotice(); });
      top.appendChild(sel);
      b.appendChild(top);
      b.appendChild(el('h2', { id: 'sheet-title', class: 'notice-title', text: tu('Before you start: don\'t lose your map') }));
      b.appendChild(el('p', { text: tu('Please check these now so you don\'t get lost.') }));
      var ol = el('ol', { class: 'notice-list' }), doneList = [];
      // how: steps tucked behind a small "How?" link (open from the start when bad); bad: the phone told us it needs fixing
      function item(head, text, how, extra, bad, open) {
        var li = el('li', bad ? { class: 'bad' } : {});
        li.appendChild(el('div', { class: 'ni-head', text: head }));
        li.appendChild(el('div', { class: 'ni-text', text: text }));
        if (how && open) {   // steps always shown, no How? button (Ben, 6/12/2026: home screen steps)
          li.appendChild(Array.isArray(how) ? stepsList(how, 'ni-how ni-steps') : el('div', { class: 'ni-how', text: how }));
        } else if (how) {
          var hb = el('button', { class: 'ni-howbtn', type: 'button', text: tu('How?'), 'aria-expanded': String(!!bad) });
          var hd = Array.isArray(how) ? stepsList(how, 'ni-how ni-steps') : el('div', { class: 'ni-how', text: how });
          if (!bad) hd.hidden = true;
          hb.addEventListener('click', function () { hd.hidden = !hd.hidden; hb.setAttribute('aria-expanded', String(!hd.hidden)); });
          li.appendChild(hb); li.appendChild(hd);
        }
        if (extra) extra(li);
        ol.appendChild(li);
      }
      // 1. normal tab
      if (st.priv === false) doneList.push(tu('Normal browser tab'));
      else if (st.priv === true) item(tu('You are in a private tab'), tu('Private tabs forget the map when they close. Close this tab and open your ride again from your booking email or the QR code, in a normal tab.'), null, null, true);
      else item(tu('Use a normal browser tab'), tu('Not a private or incognito tab. Private tabs forget the map when they close.'));
      // 2. home screen: the page can't tell whether they've added it, so it is always shown in a browser tab
      item(tu('Save the map to your home screen'), tu('If you close this tab, the map is gone. Saved to your home screen, it is one tap away. Closing the browser app itself is fine.'),
        homeSteps(),
        function (li) {
          if (!installEvt) return;
          var ins = el('button', { class: 'btn outline small ni-btn', type: 'button', text: tu('Add to my home screen') });
          ins.addEventListener('click', function () { installEvt.prompt(); installEvt = null; ins.remove(); });
          li.appendChild(ins);
        }, false, true);
      // 3. location
      if (st.loc === 'granted') doneList.push(tu('Location is on'));
      else if (st.loc === 'denied') item(tu('Location is blocked for this page'), tu('The map can\'t guide you without it. Follow these steps, then reload this page.'), locSteps(), null, true);
      else if (st.loc === 'off') item(tu('Location is off on this phone'), tu('The map can\'t guide you without it. Follow these steps, then reload this page.'), locSteps(), null, true);
      else if (st.loc === 'asking') item(tu('Location must be on'), tu('Your phone will ask to use your location. Tap Allow.'));
      else item(tu('Location must be on'), tu('Your phone needs to share your location with your browser. If a question pops up, tap Allow. If not, switch it on in your phone\'s Settings.'), locSteps());
      // 4. battery
      var pct = st.batt ? Math.round(st.batt.level * 100) : null;
      if (pct !== null && (pct >= 80 || st.batt.charging && pct >= 50)) doneList.push(tu('Battery {n}%').replace('{n}', pct));
      else if (pct !== null) item(tu('Charge your phone'), tu('Your battery is at {n}%. Navigating uses a lot of battery. Start with a full, or nearly full, charge.').replace('{n}', pct), null, null, pct < 50);
      else item(tu('Charge your phone'), tu('Navigating uses a lot of battery. Start with a full, or nearly full, charge.'));
      // 5. loops
      if (isLoop(baseRoute())) item(tu('Ride the loop in one direction'), tu('Follow the directions as given. It will not work in reverse.'));
      b.appendChild(ol);
      if (doneList.length) {
        var dw = el('div', { class: 'notice-done' });
        dw.appendChild(el('div', { class: 'nd-head', text: tu('Already done on this phone') }));
        doneList.forEach(function (t) { dw.appendChild(el('div', { class: 'nd-row', text: t })); });
        b.appendChild(dw);
      }
      b.appendChild(el('p', { class: 'notice-foot', text: tu('If you choose not to do these things and lose the map, you will need to find your own way back.') }));
      var waiting = noticeLeft() > 0;
      // no explanation of the wait (Ben, 4/12/2026): an early tap just says "Please read all the notes first"
      b.appendChild(el('p', { class: 'notice-why', text: tu('If you\'re unsure how to use the app or have any questions, please ask us before you set off.') }));
      var acts = el('div', { class: 'sheet-actions' });
      var ok = el('button', { class: 'btn full notice-ok', type: 'button' });
      if (waiting) ok.appendChild(el('span', { class: 'nw-fill', 'aria-hidden': 'true' }));
      ok.appendChild(el('span', { class: 'nw-label', text: tu('I\'ve read this. I\'ve done it, or chosen not to.') }));
      ok.addEventListener('click', function () { if (noticeLeft() > 0) { noticeNudge = Date.now() + 2500; noticeUpdate(); return; } acceptNotice(); });
      acts.appendChild(ok); b.appendChild(acts);
    }, 'notice');
    ride.keepOpen = true;
    noticeUpdate();
    if (!noticeTick && noticeLeft() > 0) noticeTick = setInterval(noticeUpdate, 250);
  }
  function isNoticeOpen() { return !$('sheet').hidden && !!document.querySelector('#sheet .notice-list'); }
  // ---------- do not lock your screen (Ben, 13/11/2026) ----------
  // A big red card that comes up every time a rider taps Start riding or Resume ride: locking the phone stops the
  // navigation. It took the place of the spoken line at the start of the ride. "I understand" starts the ride (that tap
  // is also what lets an iPhone speak). With battery saver on it adds that the dark screen is normal and is woken with a
  // tap, not the side button: a rider who takes the black screen for a phone gone to sleep and presses the button locks
  // the phone. Staff check links and Test drive skip it. Change the wording only with Ben.
  var LOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><path d="M3 3l18 18"/></svg>';
  function openLockNote(go) {
    openSheet(function (b) {
      var hero = el('div', { class: 'lock-hero' }, LOCK_ICON);
      hero.appendChild(el('div', { class: 'lock-kicker', text: tu('Read this') }));
      hero.appendChild(el('h2', { id: 'sheet-title', class: 'lock-title', text: tu('Do not lock your screen') }));
      b.appendChild(hero);
      b.appendChild(el('p', { class: 'lock-lead', text: tu('If your phone locks, the app will stop navigating.') }));
      if (S.saver) b.appendChild(el('p', { class: 'lock-more', text: tu('The screen goes dark between turns to save battery. That is normal. Tap the screen to light it up. Do not press the button on the side of your phone.') }));
      var acts = el('div', { class: 'sheet-actions' });
      var ok = el('button', { class: 'btn full lock-ok', type: 'button', text: tu('I understand') });
      ok.addEventListener('click', function () { closeSheet(); if (go) go(); });
      acts.appendChild(ok); b.appendChild(acts);
    }, 'lockcard');
  }
  // every ride start a rider taps goes through here: the risk card the first time, then the lock card every time
  function beginRide(resume) {
    if (CHECK) { startRide(resume); return; }
    function go() { openLockNote(function () { startRide(resume); }); }
    if (resume || riskSeen()) go(); else openRisk(go);
  }

  // ---------- directions to the route (Ben, 20/10/2026) ----------
  // Riders staying elsewhere get directions to the start, or to the nearest point on the route, in their own maps app.
  // A web page cannot bring itself back once the maps app is in front, so the rider is asked to come back to this page;
  // when they do, it checks where they are and either gets them riding or offers the directions again.
  function mapsLinks(lat, lng) {
    var a = baseRoute().activity, ll = lat.toFixed(6) + ',' + lng.toFixed(6);
    return {
      google: 'https://www.google.com/maps/dir/?api=1&destination=' + ll + '&travelmode=' + (a === 'walk' ? 'walking' : a === 'kayak' ? 'driving' : 'bicycling'),
      apple: 'https://maps.apple.com/?daddr=' + ll + (a === 'walk' ? '&dirflg=w' : a === 'kayak' ? '&dirflg=d' : '')
    };
  }
  function nearestOnRoute(lat, lng) {
    var save = R; R = baseRoute();
    var n = candidates(lat, lng, 0).nearest, p = n ? pointAt(n.d) : null;
    R = save;
    return n ? { d: n.d, dist: n.dist, lng: p[0], lat: p[1] } : null;
  }
  function locate(ok, fail) {
    if (!('geolocation' in navigator)) { fail(); return; }
    navigator.geolocation.getCurrentPosition(function (pos) { ok(pos.coords.latitude, pos.coords.longitude); }, fail,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }
  function directionsTo(b, target) {
    b.innerHTML = '';
    var loop = isLoop(baseRoute());
    b.appendChild(el('div', { class: 'kicker', text: tu('Directions') }));
    var toStart = target.kind === 'start';
    b.appendChild(el('h2', { id: 'sheet-title', text: tu(toStart ? 'Directions to the start' : 'Directions to the nearest point') }));
    b.appendChild(el('p', { text: tu('Your maps app opens with the directions. When it says you have arrived, come back to this page and it will be ready to start.') }));
    if (!toStart) b.appendChild(el('p', { text: tu(loop ? 'Join the loop there and ride the whole loop. Your ride finishes back where you joined.' : 'Join the ride there and ride on to the finish.') }));
    var acts = el('div', { class: 'sheet-actions' }), L = mapsLinks(target.lat, target.lng);
    function link(href, label, first) {
      var a = el('a', { class: 'btn ' + (first ? 'primary' : 'outline') + ' full', href: href, target: '_blank', rel: 'noopener', text: label });
      a.addEventListener('click', function () { lsSet('rg.approach', { key: baseRoute().key, kind: target.kind, lat: target.lat, lng: target.lng, ts: Date.now() }); });
      acts.appendChild(a);
    }
    if (isIOS()) link(L.apple, tu('Open in Apple Maps'), true);
    link(L.google, tu('Open in Google Maps'), !isIOS());
    b.appendChild(acts);
  }
  function openGetThere() {
    openSheet(function (b) {
      var loop = isLoop(baseRoute());
      b.appendChild(el('div', { class: 'kicker', text: tu('Directions') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Directions to the route') }));
      b.appendChild(el('p', { text: tu(loop ? 'Staying somewhere else? You can join this loop at any point. You ride the whole loop from there and finish back where you joined.'
        : 'Staying somewhere else? Get directions to the start, or join part way and ride from there to the finish.') }));
      var acts = el('div', { class: 'sheet-actions' });
      var near = el('button', { class: 'btn primary full', type: 'button', text: tu('To the nearest point on the route') });
      var start = el('button', { class: 'btn outline full', type: 'button', text: tu('To the start of the route') });
      var msg = el('p', { class: 'muted' }); msg.hidden = true;
      near.addEventListener('click', function () {
        msg.hidden = false; msg.textContent = tu('Finding your location');
        locate(function (lat, lng) {
          var n = nearestOnRoute(lat, lng);
          if (!n) { msg.textContent = tu('Your location could not be found. Try the start instead.'); return; }
          if (n.dist < 120) { closeSheet(); openArrived(); return; }
          directionsTo(b, { kind: 'near', lat: n.lat, lng: n.lng });
        }, function () { msg.textContent = tu('Your location could not be found. Turn on location for your browser, or use the start instead.'); });
      });
      start.addEventListener('click', function () { var T = baseRoute().track; directionsTo(b, { kind: 'start', lat: T.lat[0], lng: T.lng[0] }); });
      acts.appendChild(near); acts.appendChild(start);
      b.appendChild(acts); b.appendChild(msg);
    });
  }
  function openArrived() {
    var loop = isLoop(baseRoute());
    if (S.chime) { try { var a = new Audio(CHIME_URL); var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('Directions') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu("You're on the route") }));
      b.appendChild(el('p', { text: tu(loop ? 'Tap Start riding. The directions start from here, and your ride finishes back here after the whole loop.' : 'Tap Start riding. The directions start from here.') }));
      var acts = el('div', { class: 'sheet-actions' });
      var go = el('button', { class: 'btn primary full', type: 'button', text: tu('Start riding from here') });
      go.addEventListener('click', function () { closeSheet(); beginRide(false); });
      acts.appendChild(go); b.appendChild(acts);
    });
  }
  function openOnTheWay(a, dist) {
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('Directions') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Still on your way?') }));
      b.appendChild(el('p', { text: fmt(tu('The route is {dist} away.'), { dist: distText(dist) }) }));
      var acts = el('div', { class: 'sheet-actions' });
      var again = el('button', { class: 'btn primary full', type: 'button', text: tu('Open the directions again') });
      again.addEventListener('click', function () { directionsTo(b, a); });
      var stop = el('button', { class: 'btn outline full', type: 'button', text: tu('Stop showing this') });
      stop.addEventListener('click', function () { lsDel('rg.approach'); closeSheet(); });
      acts.appendChild(again); acts.appendChild(stop); b.appendChild(acts);
    });
  }
  // back from the maps app: are they at the route yet?
  function checkArrival() {
    if (!R || ride.active || CHECK || document.visibilityState !== 'visible') return;
    var a = lsGet('rg.approach', null);
    if (!a || a.key !== baseRoute().key || Date.now() - a.ts > 6 * 3600 * 1000) return;
    locate(function (lat, lng) {
      if (ride.active || !R || baseRoute().key !== a.key) return;
      var n = nearestOnRoute(lat, lng); if (!n) return;
      var atStart = hav(lat, lng, baseRoute().track.lat[0], baseRoute().track.lng[0]);
      if (n.dist < 120 || atStart < 150) openArrived();
      else if (Date.now() - a.ts > 60000) openOnTheWay(a, a.kind === 'start' ? atStart : n.dist);
    }, function () {});
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(checkArrival, 600); });

  // Add to Home Screen steps for the rider's own browser (12/11/2026). iOS 26 Safari's Compact layout hides Share
  // behind the ••• button, so the Safari steps cover both. Used by the Before you start notice and Getting back to this route.
  function homeSteps() {
    var ua = navigator.userAgent;
    if (isIOS()) {
      if (/CriOS/.test(ua)) return [tu('Tap the Share button at the top right, beside the address bar.'), tu('Scroll down and tap Add to Home Screen.'), tu('Tap Add. The ride opens from the new icon.')];
      if (/FxiOS|EdgiOS/.test(ua)) return [tu('Tap the Share button. If you can\'t see it, tap the ••• menu first, then Share.'), tu('Scroll down and tap Add to Home Screen.'), tu('Tap Add. The ride opens from the new icon.')];
      return [tu('Tap the Share button (a square with an arrow). If you can\'t see it, tap ••• next to the address bar first, then Share.'), tu('Scroll down and tap Add to Home Screen.'), tu('Tap Add. The ride opens from the new icon.')];
    }
    if (/SamsungBrowser/.test(ua)) return [tu('Tap the menu (three lines) at the bottom right.'), tu('Tap Add page to, then Home screen.'), tu('Tap Add. The ride opens from the new icon.')];
    return [tu('Tap the menu (three dots) at the top right.'), tu('Tap Add to Home screen, or Install app.'), tu('Tap Add or Install. The ride opens from the new icon.')];
  }
  function stepsList(arr, cls) { var ol = el('ol', { class: cls || 'steps' }); arr.forEach(function (t) { ol.appendChild(el('li', { text: t })); }); return ol; }
  function openKeep() {
    // While this sheet is open the address carries the route, so "Add to Home Screen" opens this route.
    try { history.replaceState(null, '', location.pathname + '#' + R.key); } catch (e) {}
    openSheet(function (b) {
      b.appendChild(el('div', { class: 'kicker', text: tu('Route code') }));
      b.appendChild(el('h2', { id: 'sheet-title', text: tu('Save this route to my phone') }));
      b.appendChild(el('p', { text: tu('This route is saved on this phone. If you close the page, open the same web address again, or type this route code at the address below.') }));
      if (R.code) b.appendChild(el('div', { class: 'code-big', text: R.code, 'aria-label': tu('Route code') + ' ' + R.code.split('').join(' ') }));
      var ad = el('p'); ad.appendChild(el('span', { class: 'addr', text: siteAddress() })); b.appendChild(ad);
      var acts = el('div', { class: 'sheet-actions' });
      if (!isStandalone()) {
        if (installEvt) {
          var ins = el('button', { class: 'btn primary full', type: 'button' }, svg('pin') + '<span></span>');
          ins.querySelector('span').textContent = tu('Add to my home screen');
          ins.addEventListener('click', function () { installEvt.prompt(); installEvt = null; });
          acts.appendChild(ins);
        } else {
          b.appendChild(el('div', { class: 'set-label', text: tu('Add it to your home screen') }));
          b.appendChild(stepsList(homeSteps()));
        }
      }
      var done = el('button', { class: 'btn outline full', type: 'button', text: tu('Done') });
      done.addEventListener('click', closeSheet);
      acts.appendChild(done);
      b.appendChild(acts);
    });
    ride.keepOpen = true;
  }
  function openCode(raw) {
    var err = $('code-error');
    var k = (raw || '').match(/#([A-Za-z0-9_-]{8,64})/);
    if (k) { err.hidden = true; return openKey(k[1]); }   // a whole link pasted in
    var code = (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (code.length !== 6) { err.textContent = tu('Route codes have 6 letters and numbers.'); err.hidden = false; return; }
    fetchJson('c/' + code + '.json').then(function (j) { err.hidden = true; openKey(j.k); }, function () {
      err.textContent = navigator.onLine ? tu("That code doesn't match a route. Check it with our team.") : tu('Opening a new route needs signal. Try again when you have reception.');
      err.hidden = false;
    });
  }

  // ---------- home ----------
  // The ride's own scenery photo: the photo on its Ride Desk card (website featured image or a link picked there),
  // else its Ride with GPS route photo, else none (a plain card). Ben 6/12/2026: the ride itself, no people.
  function ridePhoto(slug, hero) {
    var p = PHOTOS && slug && PHOTOS[slug];
    return (p && safeUrl(p.url)) || safeUrl(hero) || '';
  }
  function renderHome() {
    var keys = Object.keys(routeIndex).sort(function (a, b) { return routeIndex[b].saved - routeIndex[a].saved; });
    $('home-list-wrap').hidden = !keys.length;
    $('home-empty').hidden = !!keys.length;
    var list = $('home-list'); list.innerHTML = '';
    var filled = false;
    keys.forEach(function (k) {
      var r = routeIndex[k];
      if (r.hero === undefined) { var d0 = lsGet('rg.route.' + k, null); r.hero = (d0 && d0.hero) || null; filled = true; }
      if (r.dist == null) {   // routes saved before 9/11/2026: fill logo and distance from the saved route
        var d = lsGet('rg.route.' + k, null);
        if (d) { r.dist = d.distance || 0; r.logo = d.brand && d.brand.logo; r.hero = d.hero || null; filled = true; }
      }
      var ph = ridePhoto(r.slug, r.hero);
      var it = el('button', { class: 'route-card-ph' + (ph ? '' : ' nophoto'), type: 'button' });
      if (ph) {
        var im = el('img', { class: 'rc-img', src: ph, alt: '', loading: 'lazy' });
        im.addEventListener('error', function () { im.remove(); it.classList.add('nophoto'); });
        it.appendChild(im);
      }
      var cap = el('div', { class: 'rc-cap' });
      if (r.logo) cap.appendChild(el('img', { class: 'rc-logo', src: r.logo, alt: '' }));
      var m = el('div', { class: 'rc-main' }); m.appendChild(el('div', { class: 'rc-title', text: r.name }));
      if (r.dist) m.appendChild(el('div', { class: 'rc-sub', text: distText(r.dist) }));
      cap.appendChild(m);
      cap.appendChild(el('span', { class: 'rc-go' }, svg('chev')));
      it.appendChild(cap);
      it.addEventListener('click', function () { openKey(k); });
      list.appendChild(it);
    });
    if (filled) lsSet('rg.routes', routeIndex);
  }
  function openHome() { R = null; renderHome(); applyStaticText(); show('home'); }

  // A pack link: save every ride in it to Your routes, then show the list. Each ride's map, photos and voice save in the
  // background, one ride at a time, so they work with no signal later.
  function openPack(pk) {
    show('loading');
    fetchJson('p/' + pk + '.json').then(function (pack) {
      var rides = (pack && pack.rides) || [];
      if (!rides.length) throw new Error('empty pack');
      return Promise.all(rides.map(function (x) {
        return getRoute(x.k).then(function (d) { return { k: x.k, d: d }; }, function () { return null; });
      })).then(function (got) {
        got = got.filter(Boolean);
        if (!got.length) throw new Error('no rides');
        var now = Date.now();
        got.forEach(function (g, i) { if (routeIndex[g.k]) routeIndex[g.k].saved = now + got.length - i; });   // pack order, top down
        lsSet('rg.routes', routeIndex);
        // the welcome shows Do Good when any ride in the pack has it (Ben, 8/12/2026)
        lsSet('rg.doGood', got.some(function (g) { return g.d && g.d.doGood; }));
        dgPill();
        openHome();
        var say = function () { notice(fmt(tu('{n} rides saved to your phone'), { n: got.length }), [
          tu('They are in Your routes. Tap one to open it.'),
          tu('Keep this page open for a minute while the maps save, so every ride works with no signal.')]); };
        if (introOpen()) intro.after = say; else say();
        got.reduce(function (p, g) {
          return p.then(function () { g.d.key = g.k; precacheVoice(g.d); return cacheRoute(g.d); });
        }, Promise.resolve()).catch(function () {});
      });
    }).catch(function () {
      openHome();
      if (Object.keys(routeIndex).length) return;
      $('home-empty').hidden = false;
      $('home-empty-title').textContent = tu(navigator.onLine ? 'This route link is no longer active' : 'This link needs mobile signal the first time');
      $('home-empty-text').textContent = tu(navigator.onLine ? 'Please ask our team for a new QR code.' : 'Open it again when you have signal and your rides will save to your phone.');
    });
  }
  function openKey(key) {
    show('loading');
    getRoute(key).then(function (data) { useRoute(key, data); }).catch(function () {
      delete routeIndex[key]; lsSet('rg.routes', routeIndex);
      openHome();
      $('home-empty').hidden = false;
      $('home-empty-title').textContent = tu('This route link is no longer active');
      $('home-empty-text').textContent = tu('Please ask our team for a new QR code.');
    });
  }

  // ---------- wiring ----------
  function wire() {
    $('start-btn').addEventListener('click', function () { beginRide(!!this.dataset.resume); });
    $('end-btn').addEventListener('click', confirmEndRide);
    $('pause-btn').addEventListener('click', function () { if (ride.paused) resumeRide(); else pauseRide(); });
    $('b-stops').addEventListener('click', openStops);
    $('b-offers').addEventListener('click', function () { openCoupons('food'); });
    $('b-more').addEventListener('click', openMore);
    $('b-dogood').addEventListener('click', function () { openDoGood(); });
    $('route-coupons').addEventListener('click', function () { openCoupons('food'); });
    $('route-exp').addEventListener('click', function () { openCoupons('exp'); });
    $('route-dogood').addEventListener('click', function () { openDoGood(); });
    $('route-more-btn').addEventListener('click', openMore);
    $('route-about').addEventListener('click', openAbout);
    $('home-settings').addEventListener('click', openSettings);
    $('btn-ride-settings').addEventListener('click', openSettings);
    $('route-lang').addEventListener('click', openSettings);
    $('route-units').addEventListener('click', function () { S.units = S.units === 'imperial' ? 'metric' : 'imperial'; saveSettings('units'); refreshAll(); });
    $('route-back').addEventListener('click', openHome);
    $('sheet-close').addEventListener('click', closeSheet);
    $('scrim').addEventListener('click', closeSheet);
    $('btn-voice').addEventListener('click', function () { S.voice = !S.voice; saveSettings('voice'); updateVoiceBtn(); if (!S.voice) { stopSpeech(); } else say(tu('Voice on.')); });
    $('btn-follow').addEventListener('click', function () { ride.follow = true; updateFollowBtn(); if (map && ride.fix) { ride.zoom = Math.max(map.getZoom(), 15.5); lastCentre = null; followMap(ride.fix.lat, ride.fix.lng, false); } });
    $('btn-compass').addEventListener('click', function () { setMapUp(S.mapUp === 'travel' ? 'north' : 'travel', true); });
    $('btn-compass').setAttribute('aria-pressed', String(S.mapUp === 'travel'));
    $('cue-repeat').addEventListener('click', function () {
      if (ride.paused) { stopSpeech(); var w = S.voice; S.voice = true; say(tu('Ride paused. Directions are off until you tap Resume.')); S.voice = w; return; }
      var i = nextCueIndex(); if (i < 0) return;
      stopSpeech();
      var was = S.voice; S.voice = true;
      sayContent(R.cues[i].n, fmt(tu('In {dist},'), { dist: distParts(Math.max(R.cues[i].d - ride.d, 10)).say }));
      S.voice = was;
    });
    $('saver').addEventListener('click', wakeSaver);
    ['touchstart', 'mousedown'].forEach(function (ev) { document.addEventListener(ev, function () { ride.lastTouch = Date.now(); requestWake(true); }, { passive: true }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheetOpen()) closeSheet(); });
    window.addEventListener('hashchange', function () { if (ride.keepOpen) return; var pk = packFromUrl(); if (pk) { scrubUrl(); openPack(pk); return; } var k = keyFromUrl(); if (k) { scrubUrl(); openKey(k); } });
    $('getthere-btn').addEventListener('click', openGetThere);
    $('viewer-back').addEventListener('click', function () { closeViewer(false); });
    window.addEventListener('popstate', function () { closeViewer(true); });
    $('code-form').addEventListener('submit', function (e) { e.preventDefault(); openCode($('code-input').value); });
  }


  // ---------- opening screen (Ben, 4/12/2026; reworked 6/12/2026) ----------
  // #intro covers the app while it loads: one photo, the boardwalk at sunset from the multi-day tour (Ben's pick,
  // 6/12/2026), easing out from a slight zoom over about 4 seconds. On every open it then becomes the welcome: what the
  // app does, Let's ride (and Do Good Noosa when that is switched on). A tap anywhere, Skip or Let's ride closes it.
  // Never in the way of a ride: a ride under way on this phone (or a staff check link) goes straight in. The video tried
  // first was dropped (6/12/2026: cropping the wide film for a phone and slowing it down made it soft and jerky).
  // The Before you start notice waits until it is gone. Safety: it closes itself after 15 s unless it is the welcome,
  // and an inline script in index.html does the same if this file never runs.
  var intro = { on: true, welcome: false, after: null, t0: Date.now() };
  function introEl() { return document.getElementById('intro'); }
  function introOpen() { var i = introEl(); return !!(i && intro.on && !i.hidden); }
  // a ride is under way when this phone saved progress on the route in the last 8 hours (the same test as Continue my ride)
  function rideUnderway(key) {
    if (!key) return false;
    var p = lsGet('rg.progress.' + key, null);
    return !!(p && p.d > 150 && Date.now() - p.ts < 8 * 3600 * 1000);
  }
  function wantWelcome(key) { return !CHECK && !rideUnderway(key); }
  function introStart(key) {
    var i = introEl();
    if (!i) { intro.on = false; return; }
    if (CHECK) { i.hidden = true; intro.on = false; return; }
    i.addEventListener('click', function (e) { if (e.target.closest && !e.target.closest('#intro-dogood')) done(); });
    if (!wantWelcome(key)) { setTimeout(function () { if (!intro.welcome) introClose(); }, 15000); return; }
    intro.welcome = true;
    i.classList.add('first');
    var first = !lsGet('rg.welcomed', 0);
    i.querySelector('.intro-kick').hidden = !first;
    dgPill();
    // the name shows for a moment, then the welcome builds over the photo
    setTimeout(function () {
      if (!intro.on) return;
      i.classList.add('welcome');
      $('intro-welcome').hidden = false; $('intro-skip').hidden = false;
    }, 1100);
    function done() { lsSet('rg.welcomed', Date.now()); intro.welcome = false; introClose(); }
    $('intro-dogood').addEventListener('click', function (e) { e.stopPropagation(); dgPending = true; intro.after = afterOpening; done(); });   // the intro first, then Before you start (Ben, 6/12/2026)
  }
  // called by show(): a view is ready, so the plain loading screen can go (the welcome stays until it is tapped)
  function introReady() {
    if (!intro.on || intro.welcome) return;
    var wait = Math.max(0, 600 - (Date.now() - intro.t0));   // no flash of the photo on a fast open
    setTimeout(function () { if (!intro.welcome) introClose(); }, wait);
  }
  function introClose() {
    var i = introEl();
    if (!intro.on) return;
    intro.on = false;
    if (i) {
      i.classList.add('out');
      setTimeout(function () { i.hidden = true; }, 470);
    }
    var fn = intro.after; intro.after = null;
    if (fn) setTimeout(fn, 350);
  }
  function boot() {
    wire();
    setTimeout(sendCounts, 3000);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js?v=' + BUILD).catch(function () {});
    var pk = packFromUrl();
    var key = pk ? null : keyFromUrl();
    if (key || pk) scrubUrl();
    if (!key) { try { var again = sessionStorage.getItem('rg.reopen'); sessionStorage.removeItem('rg.reopen'); if (again && routeIndex[again]) key = again; } catch (e) {} }
    try { introStart(key); } catch (e) { var ie = introEl(); if (ie) ie.hidden = true; intro.on = false; }
    loadUi().then(function () {
      applyStaticText();
      if (pk) return openPack(pk);
      if (key) return openKey(key);
      var keys = Object.keys(routeIndex);
      if (keys.length === 1) return openKey(keys[0]);
      openHome();
    });
  }
  boot();
})();
