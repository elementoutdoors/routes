"""Screenshots for the Ride Guide manual in EO Crew (EO-HI-10, Parts 1 and 2), taken every night.

Every screen of the app on a phone-sized browser, ridden on a real ride with a simulated GPS, and the Ride Desk with
made-up data. Each screenshot has numbered markers (Bike On colours) and a key saying what each number is, so the
manual's pictures and words always match the app as it is. Retaken by the build, so a change to the app or the Ride Desk
shows in the manual the next morning.

Usage: python3 scripts/staff_screens.py <base_url> <outdir>   (after a build; reads qr/links.json and dist/)
Writes JPEGs and screens.json ({ride, taken, screens: [{file, group, title, caption, lead, keys: [[n, text]]}]}) to <outdir>.
They show a live ride, so they are only ever published locked (scripts/staff_bundle.mjs).
Groups: setup (getting a customer going), getthere (directions to the route), riding, stops, finish, settings (the phone's settings), desk (the Ride Desk).
The list of screens is also what the manual's drift check fingerprints (scripts/manual_facts.mjs).
"""
import json, os, re, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright

base, out = sys.argv[1].rstrip('/') + '/', sys.argv[2]
SLUG = os.environ.get('SCREENS_RIDE', 'kids-and-family')
STOP = os.environ.get('SCREENS_STOP', 'Lake Doonella')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(out, exist_ok=True)
link = json.load(open(f'{ROOT}/qr/links.json'))[SLUG]
key = link.split('#', 1)[1]
ONLY = set(filter(None, os.environ.get('SCREENS_ONLY', '').split(',')))   # for testing: take only these files

QUIET = """
Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: function(){}, cancel: function(){}, getVoices: function(){ return [{lang:'en-AU',localService:true,name:'x'}]; }, onvoiceschanged:null } });
Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: function(t){ this.text=t; } });
HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
// the Do Good Noosa intro opens full screen once per phone and covers the page (7/12/2026, run #824): mark it seen
try { if (!localStorage.getItem('rg.dgIntro')) localStorage.setItem('rg.dgIntro', String(Date.now())); } catch (e) {}
"""

# Numbered markers drawn over the page: a black circle with a white ring (Bike On black), and a Bike On blue box round
# the thing it points at. marks: [[n, css selector or "text:<words>", where]] where = tl, tr, l, r (side of the box).
MARK = """(marks) => {
  document.querySelectorAll('.zz-mark').forEach(e => e.remove());
  const found = [];
  // the shortest visible element whose text starts with the words: as written first (so a label wins over an
  // upper case badge saying the same thing), then ignoring case (headings drawn in capitals)
  const byText = (t) => {
    const vis = [...document.querySelectorAll('body *')].filter(e => e.offsetParent !== null && e.children.length < 4 && !e.classList.contains('zz-mark'));
    const pick = (f) => vis.filter(e => f((e.innerText || '').trim())).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length)[0];
    return pick(x => x.startsWith(t)) || pick(x => x.toLowerCase().startsWith(t.toLowerCase()));
  };
  for (const [n, sel, where] of marks) {
    const el = sel.startsWith('text:') ? byText(sel.slice(5)) : [...document.querySelectorAll(sel)].find(e => e.getClientRects().length);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    found.push(n);
    const box = document.createElement('div'); box.className = 'zz-mark';
    Object.assign(box.style, { position: 'fixed', left: (r.left - 3) + 'px', top: (r.top - 3) + 'px', width: (r.width + 6) + 'px', height: (r.height + 6) + 'px',
      border: '3px solid #0C5AA9', borderRadius: '10px', boxShadow: '0 0 0 2px rgba(255,255,255,.9)', zIndex: 2147483646, pointerEvents: 'none' });
    document.body.appendChild(box);
    const c = document.createElement('div'); c.className = 'zz-mark'; c.textContent = n;
    const s = 28, w = where || 'tl';
    let x = w.includes('r') ? r.right - s * 0.35 : r.left - s * 0.65, y = r.top - s * 0.65;
    if (w === 'l') { x = r.left - s - 4; y = r.top + r.height / 2 - s / 2; }
    if (w === 'r') { x = r.right + 4; y = r.top + r.height / 2 - s / 2; }
    x = Math.max(2, Math.min(innerWidth - s - 2, x)); y = Math.max(2, Math.min(innerHeight - s - 2, y));
    Object.assign(c.style, { position: 'fixed', left: x + 'px', top: y + 'px', width: s + 'px', height: s + 'px', borderRadius: '50%',
      background: '#231F20', color: '#fff', border: '2px solid #fff', boxShadow: '0 1px 4px rgba(0,0,0,.5)', font: '800 14px/24px Montserrat, Arial, sans-serif',
      textAlign: 'center', zIndex: 2147483647, pointerEvents: 'none' });
    document.body.appendChild(c);
  }
  return found;
}"""

taken = []


def shot(page, f, group, title, caption, keys=(), marks=None, element=None, quality=62):
    """keys: [(n, selector, text, where)]; numbers with nothing found on screen are left out of the key."""
    if ONLY and f not in ONLY:
        return
    found = page.evaluate(MARK, [[n, sel, where] for n, sel, _, where in keys]) if keys else []
    time.sleep(0.15)
    target = page.locator(element).first if element else page
    target.screenshot(path=f'{out}/{f}', type='jpeg', quality=quality)
    page.evaluate("() => document.querySelectorAll('.zz-mark').forEach(e => e.remove())")
    k = [[n, text] for n, _, text, _ in keys if n in found]
    full = caption + (' ' + ' '.join(f'{n} {t}' for n, t in k) if k else '')
    # caption: the lead line and the key in one (what EO Crew showed before groups); lead and keys: the two apart
    taken.append({'file': f, 'group': group, 'title': title, 'caption': full, 'lead': caption, 'keys': k})
    missing = [n for n, *_ in keys if n not in found]
    print('took', f, f'(markers not found: {missing})' if missing else '')


def wait_visible(page, sel, timeout=8):
    end = time.time() + timeout
    while time.time() < end:
        if page.is_visible(sel):
            return True
        time.sleep(0.2)
    return False


def close_sheet(page):
    if page.is_visible('#sheet'):
        if page.is_visible('#sheet-close'):
            page.click('#sheet-close', timeout=5000)
        else:
            page.keyboard.press('Escape')
        time.sleep(0.4)


def set_saver(page, on):
    """Battery saver on or off from the ride menu, whatever it was. It is on by default (27/10/2026), so the pictures
    turn it off for the riding screens, where a black screen would spoil them, and on only for its own picture."""
    page.click('#btn-ride-settings'); time.sleep(0.8)
    sw = page.locator('.toggle-row', has_text='Battery saver').locator('.switch')
    if (sw.get_attribute('aria-pressed') == 'true') != on:
        sw.click(); time.sleep(0.3)
    close_sheet(page)


def off_point(T, i, metres):
    """A point this far to the side of the route line at track index i."""
    import math
    j = min(i + 3, len(T['lat']) - 1)
    dlat, dlng = T['lat'][j] - T['lat'][i], (T['lng'][j] - T['lng'][i]) * math.cos(math.radians(T['lat'][i]))
    n = math.hypot(dlat, dlng) or 1
    off = metres / 111320
    return T['lat'][i] + (-dlng / n) * off, T['lng'][i] + (dlat / n) * off / math.cos(math.radians(T['lat'][i]))


# ---------------------------------------------------------------- the app, on a phone
def app_screens(p):
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1.5, is_mobile=True, has_touch=True,
                        geolocation={'latitude': -26.4078, 'longitude': 153.0434, 'accuracy': 10}, permissions=['geolocation'], locale='en-AU')
    ctx.add_init_script(QUIET)
    # staff screenshots never count in the ride counts
    ctx.route('**/script.google.com/**', lambda r: r.abort())
    ctx.route('**/script.googleusercontent.com/**', lambda r: r.abort())
    page = ctx.new_page()

    page.goto(base)
    page.wait_for_selector('#v-home', state='visible', timeout=20000); time.sleep(2)
    shot(page, '01-home.jpg', 'setup', 'Home page',
         'What a customer sees if they open the Ride Guide without a ride.',
         [(1, '#home-empty', 'Scan the QR code: the ride opens on its own.', 'tl'),
          (2, '#code-form', 'Have a route code? Type the 6 character code and tap Open.', 'tl'),
          (3, '#home-settings', 'Settings: language and units.', 'tl')])

    page.goto(f'{base}#{key}')
    # the first time a phone opens a ride, a short welcome plays over the opening photo and video (Ben, 4/12/2026)
    if wait_visible(page, '#intro-welcome', 8):
        time.sleep(4.5)
        shot(page, '01a-welcome.jpg', 'setup', 'Welcome',
             'Comes up the first time a phone opens a ride in a browser tab, over photos of our bike rides. Shown once per phone; not from a home screen icon or a staff check link.',
             [(1, '.intro-title', 'What the Ride Guide is.', 'tl'),
              (2, '.intro-feat', 'What it does, one line at a time.', 'tl'),
              (3, '#intro-go', "Let's ride (or Skip at the top) opens the ride.", 'tl')])
        page.click('#intro-go'); time.sleep(1)
    page.wait_for_selector('body.view-route', timeout=20000); time.sleep(7)
    route = page.evaluate(f"fetch('r/{key}.json').then(r=>r.json())")
    # the red Before you start notice comes up first in a browser tab (Ben, 11/11/2026). Its button waits 20 seconds the
    # first time on a phone (Ben, 4/12/2026), so the shot shows the countdown.
    if wait_visible(page, '.notice-ok', 4):
        shot(page, '01b-before-you-start.jpg', 'setup', 'Before you start',
             'Comes up first when a ride opens in a browser tab, until the rider taps the red button. Not shown from a home screen icon. The first time on a phone the button is grey for 20 seconds, counting down, so the rider reads it.',
             [(1, '#sheet-title', "Don't lose your map: the things to check before leaving the shop.", 'tl'),
              (2, '.notice-list li:nth-child(1)', 'A normal browser tab, not private or incognito.', 'tl'),
              (3, '.notice-list li:nth-child(2)', 'Save the ride to the home screen, with the steps for their phone.', 'tl'),
              (4, '.notice-list li:nth-child(3)', 'Location must be on for the browser.', 'tl'),
              (5, '.notice-list li:nth-child(4)', 'Charge the phone.', 'tl'),
              (6, '.notice-ok', 'Ready in 20 seconds, counting down. After that it is live, and on later rides on this phone it is live straight away.', 'tl')])
        try: page.wait_for_selector('.notice-ok:not(.waiting)', timeout=20000)
        except Exception: pass
        page.click('.notice-ok'); time.sleep(0.8)
    shot(page, '02-route.jpg', 'setup', 'Ride page',
         "The ride's own page, opened from its QR code, link or route code.",
         [(1, '#route-wordmark', "The ride's brand: Bike On or By Earth and Ocean.", 'tl'),
          (2, '#route-lang', 'Language (nine to choose from).', 'tl'),
          (12, '#route-back', 'Your routes: every ride saved on this phone, with how many.', 'tr'),
          (3, '#route-units', 'Kilometres or miles.', 'tr'),
          (4, '#route-name', 'Ride name.', 'tl'),
          (5, '.stats', 'Distance, climbing and riding time (time on the bike only, not stops).', 'tl'),
          (6, '#route-about', 'About this ride: the ride description.', 'tl'),
          (7, '#route-coupons', 'Coupons: food and drink offers on this ride, with how far along the ride each one is.', 'tl'),
          (8, '#route-exp', 'Noosa experiences: our tours and partner deals.', 'tr'),
          (9, '#start-btn', 'Start riding: tap it at the shop, then allow location.', 'tl'),
          (10, '#getthere-btn', 'Directions to the route, for riders starting somewhere else.', 'tl'),
          (11, '#route-more-btn', 'More: stops, directions, saving the route, GPX, settings, help and the risk note.', 'tr')])

    # More (6/12/2026): everything that used to sit under Start riding
    page.click('#route-more-btn'); time.sleep(1)
    shot(page, '03-route-lower.jpg', 'setup', 'More',
         'The More sheet, from the ride page or the riding bar.',
         [(1, 'text:Stops', 'Stops: every place on the ride.', 'tl'),
          (2, 'text:Directions', 'Directions: every turn, in order.', 'tl'),
          (3, 'text:Save this route to my phone', 'The route code and adding the ride to the home screen.', 'tl'),
          (4, 'text:Need help? Call us', 'Rings the shop, with the note that collection is not on demand.', 'tl'),
          (5, '.more-item.risk', 'You ride at your own risk: opens the Before you ride card.', 'tl')])

    page.click('text=Save this route to my phone'); time.sleep(1.2)
    # the build serves the site locally: show the address riders actually see
    page.evaluate("() => document.querySelectorAll('#sheet-body .addr').forEach(e => e.textContent = 'elementoutdoors.github.io/routes')")
    shot(page, '04-getting-back.jpg', 'setup', 'Save this route to my phone',
         'How a rider gets back to their ride on another day or another phone.',
         [(1, '.code-big', 'Their 6 character route code. Typing it on the home page reopens the ride.', 'tl'),
          (2, '#sheet-body .addr', 'The web address to type it at.', 'tl'),
          (3, 'text:Add it to your home screen', 'Add the ride to the home screen, so it opens like an app.', 'tl')])
    close_sheet(page)

    # Getting to the route from somewhere else (20/10/2026): the directions sheet, the maps app links, and what the ride
    # page shows when the rider comes back from the maps app
    T0 = route['track']
    page.click('#getthere-btn'); time.sleep(1)
    shot(page, '04b-directions.jpg', 'getthere', 'Directions to the route',
         'Directions to the route, under Start riding, for riders starting somewhere else.',
         [(1, 'text:To the nearest point on the route', 'The nearest point on the ride, from where they are now.', 'tl'),
          (2, 'text:To the start of the route', 'The start of the ride.', 'tl')])
    page.click('text=To the start of the route'); time.sleep(1)
    shot(page, '04c-directions-open.jpg', 'getthere', 'Opening the maps app',
         'Their maps app opens with the directions set. On an iPhone there is an Apple Maps button above this one.',
         [(1, 'text:Your maps app opens', 'Come back to this page when the maps app says they have arrived.', 'tl'),
          (2, 'text:Open in Google Maps', 'Opens the maps app with the directions.', 'tl')])
    close_sheet(page)
    far = off_point(T0, 0, 1500)
    ctx.set_geolocation({'latitude': far[0], 'longitude': far[1], 'accuracy': 8})
    page.evaluate("""(a) => { localStorage.setItem('rg.approach', JSON.stringify({ key: a.key, kind: 'start', lat: a.lat, lng: a.lng, ts: Date.now() - 300000 }));
        document.dispatchEvent(new Event('visibilitychange')); }""", {'key': key, 'lat': T0['lat'][0], 'lng': T0['lng'][0]})
    wait_visible(page, '#sheet'); time.sleep(1)
    shot(page, '04d-on-the-way.jpg', 'getthere', 'Back from the maps app, not there yet',
         'Came back to the ride before reaching it.',
         [(1, '#sheet-title', 'Still on your way, and how far the route is.', 'tl'),
          (2, 'text:Open the directions again', 'The directions again.', 'tl')])
    close_sheet(page)
    j = min(len(T0['d']) - 1, 25)
    ctx.set_geolocation({'latitude': T0['lat'][j], 'longitude': T0['lng'][j], 'accuracy': 8})
    page.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")
    wait_visible(page, '#sheet'); time.sleep(1)
    shot(page, '04e-on-the-route.jpg', 'getthere', 'Back from the maps app, on the route',
         'Came back to the ride once they reached it.',
         [(1, '#sheet-title', "You're on the route.", 'tl'),
          (2, 'text:Start riding from here', 'Start riding from here. On a loop they finish back where they joined.', 'tl')])
    close_sheet(page)
    page.evaluate("() => localStorage.removeItem('rg.approach')")
    ctx.set_geolocation({'latitude': -26.4078, 'longitude': 153.0434, 'accuracy': 10})

    page.click('#route-more-btn'); time.sleep(0.8); page.click('.more-item:has-text("Settings")'); time.sleep(1)
    shot(page, '05-settings.jpg', 'settings', 'Settings, top',
         'Settings, from the ride page or the menu button while riding.',
         [(3, '#sheet-body a.gpx-btn', 'Download this ride as a GPX file, for a Garmin or Wahoo: the first button, on every ride.', 'tl'),
          (1, 'text:Metric (km)', 'Kilometres or miles.', 'tl'),
          (2, '.lang-grid', 'Language. Directions, stops and stories change language too.', 'tl')])
    page.evaluate("() => { const b = document.querySelector('#sheet-body'); b.scrollTop = b.scrollHeight; }"); time.sleep(0.6)
    shot(page, '06-settings-lower.jpg', 'settings', 'Settings, further down',
         'The voice, screen and map settings.',
         [(1, '.toggle-row:nth-child(1)', 'Spoken directions on or off. Off still shows them on screen.', 'tl'),
          (2, '.toggle-row:nth-child(2)', 'Natural voice: our recorded voice. Off uses the phone\'s own voice.', 'tl'),
          (3, '.toggle-row:nth-child(3)', 'Chime: a short ding at each turn.', 'tl'),
          (4, '.toggle-row:nth-child(4)', 'Stories: hear a short overview at each place.', 'tl'),
          (5, '.toggle-row:nth-child(5)', 'Battery saver: blacks the screen out between turns.', 'tl'),
          (6, 'text:Satellite', 'Standard or satellite map (satellite needs signal).', 'tl')])
    close_sheet(page)

    # Riding: start a little way from the start of the route, so the app shows "head to the start"
    T = route['track']; n = len(T['d'])
    la, ln = off_point(T, 0, 350)
    ctx.set_geolocation({'latitude': la, 'longitude': ln, 'accuracy': 8})
    page.click('#start-btn'); time.sleep(1)
    # the first Start riding on a phone shows the Before you ride card (20/10/2026); I understand starts the ride
    if wait_visible(page, 'text=I understand', 4) and not page.is_visible('.lock-ok'):
        shot(page, '06b-before-you-ride.jpg', 'setup', 'Before you ride',
             'The first time a ride is started on a phone. I understand starts the ride; it is not shown again for that ride.',
             [(1, '#sheet-title', 'Riding is at their own risk.', 'tl'),
              (2, 'text:Never ride through flood water', 'Never ride through flood water; turn back if it looks unsafe.', 'tl'),
              (3, 'text:Follow the road rules', 'Road rules, helmet, and the phone in a mount.', 'tl'),
              (4, 'text:I understand', 'I understand: goes on to the Do not lock your screen card.', 'tl')])
        page.click('text=I understand')
    # every Start riding or Continue my ride then shows the red Do not lock your screen card (13/11/2026)
    if wait_visible(page, '.lock-ok', 4):
        shot(page, '06c-do-not-lock.jpg', 'setup', 'Do not lock your screen',
             'Comes up every time a ride is started or continued. I understand starts the ride.',
             [(1, '#sheet-title', 'Locking the phone stops the navigation.', 'tl'),
              (2, '.lock-more', 'With Battery saver on: the dark screen between turns is normal. Tap it, never the side button.', 'tl'),
              (3, '.lock-ok', 'I understand: starts the ride.', 'tl')])
        page.click('.lock-ok')
    time.sleep(3)
    close_sheet(page)
    set_saver(page, False)
    ctx.set_geolocation({'latitude': la + 0.00001, 'longitude': ln, 'accuracy': 8}); time.sleep(1.5)
    shot(page, '07-to-start.jpg', 'riding', 'Before reaching the route',
         'Started away from the route. Nothing is wrong: directions start once they reach the line.',
         [(1, '#cue-card', 'How far to the route. On a loop they can join the line anywhere; on a one way ride, head for the green marker at the start.', 'tl')])

    # ride along to just before a turn, a few hundred metres in
    step = max(1, n // 220)
    cues = route['cues']
    target = next((c['d'] for c in cues if c['d'] > 400), T['d'][n // 5]) - 120
    i = 0
    while i < n and T['d'][i] < target:
        ctx.set_geolocation({'latitude': T['lat'][i], 'longitude': T['lng'][i], 'accuracy': 8}); time.sleep(0.12)
        close_sheet(page)
        i += step
    time.sleep(1.5); close_sheet(page)
    page.evaluate("() => { const b = document.getElementById('banner'); if (b) b.hidden = true; }")
    shot(page, '08-riding.jpg', 'riding', 'Riding',
         'The riding screen. Everything a rider needs is on it; the phone stays in the mount.',
         [(1, '.cue-main', 'Next direction and how far to it. It is also spoken.', 'tl'),
          (2, '#cue-next-text', 'The direction after that.', 'tl'),
          (3, '#cue-repeat', 'Repeat the last thing said.', 'tr'),
          (4, '#btn-voice', 'Voice on or off.', 'l'),
          (5, '#btn-follow', 'Centre the map on me.', 'l'),
          (6, '#btn-ride-settings', 'Settings.', 'l'),
          (7, '.me', 'Where the rider is. The line turns grey behind them.', 'tr'),
          (8, '#remain', 'Distance to go, and time at an easy pace.', 'tl'),
          (9, '#pause-btn', 'Pause: for a coffee, a swim or a detour.', 'tl'),
          (10, '#end-btn', 'End ride.', 'tr'),
          (11, '#b-stops', 'Stops list.', 'tl'),
          (12, '#b-offers', 'Coupons and Noosa experiences.', 'tl'),
          (13, '#b-more', 'More: directions, saving the route, settings, help.', 'tr')])

    # 'text=Directions' also matched the hidden 'Directions to the route' button and timed out (7/12/2026, build
    # 47748059544): click the Directions item inside the More sheet itself
    close_sheet(page)
    page.click('#b-more'); time.sleep(0.8)
    page.locator('#sheet-body .more-item', has=page.locator('.mi-t', has_text=re.compile(r'^\s*Directions\s*$'))).first.click(timeout=10000)
    time.sleep(1)
    shot(page, '09-directions.jpg', 'riding', 'Directions list',
         'Every turn in order. The next one is highlighted and the ones ridden are greyed out.',
         [(1, '.list-item.current', 'The next direction.', 'tl')])
    close_sheet(page)
    page.click('#b-stops'); time.sleep(1)
    shot(page, '10-stops.jpg', 'stops', 'Stops list',
         'Every place on the ride with how far along it is. Tap one to read about it or hear its story.',
         [(1, '#sheet-body .list-item', 'A stop. Toilets, cafes and water show here and on the map, but never pop up.', 'tl')])
    close_sheet(page)

    # off route: move well off the line for a few readings
    for k in range(6):
        la, ln = off_point(T, i, 140 + k * 5)
        ctx.set_geolocation({'latitude': la, 'longitude': ln, 'accuracy': 8}); time.sleep(0.9)
    close_sheet(page)
    shot(page, '11-off-route.jpg', 'riding', 'Off route',
         'More than 50 m from the line for a few seconds. The Ride Guide does not give directions back: riders use the map.',
         [(1, '#cue-card', 'Off route, and how far away the line is. Spoken as well.', 'tl'),
          (2, '#pause-btn', 'Stopped on purpose? Tap Pause and the warnings stop.', 'tl')])
    page.click('#pause-btn'); time.sleep(1)
    shot(page, '12-paused.jpg', 'riding', 'Paused',
         'While paused the map still shows where they are, but directions and warnings are off and the screen can sleep.',
         [(1, '#cue-card', 'Ride paused.', 'tl'),
          (2, '#pause-btn', 'Resume carries on from here.', 'tl')])
    page.click('#pause-btn'); time.sleep(0.5)
    for k in range(4):
        ctx.set_geolocation({'latitude': T['lat'][i], 'longitude': T['lng'][i], 'accuracy': 8}); time.sleep(0.6)
    close_sheet(page)

    # battery saver: turn it on from the ride menu, then wait for the screen to black out away from a turn
    set_saver(page, True)
    far = i
    while far < n - 1 and not any(0 < c['d'] - T['d'][far] < 400 for c in cues) and T['d'][far] - T['d'][i] < 1500:
        far += step
    # a stretch with no turn in the next 400 m
    best = None
    for j in range(i, n, step):
        if not any(-60 < c['d'] - T['d'][j] < 450 for c in cues):
            best = j; break
    j = best or i
    for k in range(i, j + 1, step):
        ctx.set_geolocation({'latitude': T['lat'][k], 'longitude': T['lng'][k], 'accuracy': 8}); time.sleep(0.12)
        close_sheet(page)
    i = j
    page.evaluate("() => { const b = document.getElementById('banner'); if (b) b.hidden = true; }")
    # the saver checks on each GPS reading: keep readings coming while the blackout delay runs out
    for k in range(40):
        ctx.set_geolocation({'latitude': T['lat'][i] + (k % 2) * 0.000005, 'longitude': T['lng'][i], 'accuracy': 8}); time.sleep(1)
        if page.is_visible('#saver'):
            break
    shot(page, '13-battery-saver.jpg', 'riding', 'Battery saver',
         'With Battery saver on, the screen goes black between turns (almost no power). It lights up before each turn and stays lit until just past it, and lights at stops and when off route. It still shows the next direction and how far it is.',
         [(1, '.saver-hint', 'Tap anywhere to wake the screen.', 'tl')])
    if page.is_visible('#saver'):
        page.click('#saver'); time.sleep(0.3)
    set_saver(page, False)

    # ride on to the stop with a story
    got = False
    while i < n:
        ctx.set_geolocation({'latitude': T['lat'][i], 'longitude': T['lng'][i], 'accuracy': 8}); time.sleep(0.12)
        if page.is_visible('#sheet'):
            title = page.inner_text('#sheet-title') if page.is_visible('#sheet-title') else ''
            if STOP.lower() in title.lower():
                got = True; time.sleep(1.2); break
            close_sheet(page)
        i += step
    if got:
        shot(page, '14-stop.jpg', 'stops', 'Stop card',
             'Pops up as the rider reaches a place, and its name and a short overview are read out (when stories are on).',
             [(1, '.photo-strip', 'Photos of the place.', 'tl'),
              (2, '#sheet-title', 'The place.', 'tl'),
              (3, 'text:Listen', 'Listen: reads the short overview again.', 'tl'),
              (4, '#story-btn', 'Hear the full story: about a minute on this place, in the natural voice.', 'tl'),
              (5, 'text:More about this place', 'More about this place: the place on our blog (needs signal).', 'tl'),
              (6, 'text:Back to my ride', 'Back to my ride.', 'tl')])
        if page.is_visible('#story-btn'):
            page.click('#story-btn'); time.sleep(1)
            shot(page, '15-story.jpg', 'stops', 'Full story playing',
                 'The full story playing. A direction or warning cuts in over it, then it carries on.',
                 [(1, '#story-btn', 'Tap again to stop the story.', 'tl')])
            page.click('#story-btn'); time.sleep(0.3)
        more = page.get_by_text('More about this place')
        if more.count():
            more.first.click(); time.sleep(7)
            if page.is_visible('#viewer'):
                shot(page, '16-place-page.jpg', 'stops', 'More about this place',
                     'Our blog opens inside the Ride Guide, so the ride, GPS and voice keep running underneath.',
                     [(1, '#viewer-back', 'Back to my ride.', 'tl'),
                      (2, '#viewer-cue', 'The next direction stays on top.', 'tl'),
                      (3, '#viewer-ext', 'Open in the browser instead.', 'tr')])
                page.click('#viewer-back'); time.sleep(0.5)
        close_sheet(page)

    page.click('#b-offers'); time.sleep(1)
    shot(page, '17-offers.jpg', 'finish', 'Rider offers',
         "Our partners' offers. Offers marked When you get back come up near the end of the ride and on the finish card.",
         [(1, '#sheet-body .list-item', 'An offer. Tap it for the voucher and how to claim it.', 'tl')])
    items = page.locator('#sheet-body .list-item')
    if items.count():
        items.first.click(); time.sleep(3)
        shot(page, '18-offer.jpg', 'finish', 'Offer card',
             'One offer: where it is, what it is, how to claim it and the conditions.',
             [(1, '.v-map', 'Where the partner is, on the ride.', 'tl'),
              (2, '.v-head', 'The offer.', 'tl'),
              (3, '.v-how', 'How to claim it. Land and Sea needs our voucher card.', 'tl'),
              (4, '.v-conds', 'Conditions.', 'tl')])
    close_sheet(page)

    # ride to the end
    while i < n:
        ctx.set_geolocation({'latitude': T['lat'][i], 'longitude': T['lng'][i], 'accuracy': 8}); time.sleep(0.1)
        if page.is_visible('#sheet') and i < n - 5 * step:
            close_sheet(page)
        i += step
    ctx.set_geolocation({'latitude': T['lat'][-1], 'longitude': T['lng'][-1], 'accuracy': 8}); time.sleep(2.5)
    if page.is_visible('.rate-faces'):
        shot(page, '19-finish.jpg', 'finish', 'Finish card',
             'Comes up once most of the ride (75%) has been ridden on that phone.',
             [(1, '.rate-faces', 'How was your ride? Loved it, It was OK or Not great.', 'tl'),
              (2, 'text:Before you go', 'Offers for the end of the ride.', 'tl')])
        page.locator('.face.good').first.click(); time.sleep(0.8)
        shot(page, '20-finish-loved.jpg', 'finish', 'Loved it',
             'Loved it asks for a Google or Tripadvisor review. It was OK or Not great offers email or a call first, then the same review links.',
             [(1, 'text:Thanks, we are so glad', 'Review links for the ride\'s own brand.', 'tl'),
              (2, '.rate-change', 'Change my answer.', 'tl')])
    b.close()
    return route


# ---------------------------------------------------------------- a ride with a GPX download
def place_after(f, after):
    """Move the picture just taken to sit straight after another one, so the manual shows it beside it."""
    i = next((k for k, t in enumerate(taken) if t['file'] == f), None)
    j = next((k for k, t in enumerate(taken) if t['file'] == after), None)
    if i is not None and j is not None and i != j + 1:
        t = taken.pop(i); taken.insert(next(k for k, x in enumerate(taken) if x['file'] == after) + 1, t)


def gpx_screens(p):
    """The GPX download (15/11/2026: a button on the ride page under Start riding, and the first button in Settings).
    The pictures above ride Kids and Family, which has no GPX download, so these two open a ride that has one:
    SCREENS_GPX_RIDE, or the first ride in name order whose data carries a GPX file (the test route only if nothing else)."""
    links = json.load(open(f'{ROOT}/qr/links.json'))
    want = os.environ.get('SCREENS_GPX_RIDE')
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1.5, is_mobile=True, has_touch=True,
                        geolocation={'latitude': -26.4078, 'longitude': 153.0434, 'accuracy': 10}, permissions=['geolocation'], locale='en-AU')
    ctx.add_init_script(QUIET)
    # staff screenshots never count in the ride counts
    ctx.route('**/script.google.com/**', lambda r: r.abort())
    ctx.route('**/script.googleusercontent.com/**', lambda r: r.abort())
    page = ctx.new_page()
    page.goto(base)
    page.wait_for_selector('#v-home', state='visible', timeout=20000); time.sleep(1)
    pick = None
    for slug in ([want] if want else sorted(links, key=lambda s: (s == 'bens-test-route', s))):
        if slug not in links or '#' not in links[slug]:
            continue
        k = links[slug].split('#', 1)[1]
        if page.evaluate("(k) => fetch('r/' + k + '.json').then(r => r.ok ? r.json() : null).then(j => !!(j && j.gpx)).catch(() => false)", k):
            pick = (slug, k); break
    if not pick:
        print('GPX pictures not taken: no ride with a GPX download was found')
        b.close(); return
    slug, k = pick
    # the Before you start notice and the Before you ride card belong to the pictures above: mark them seen for this ride
    page.evaluate("(s) => { const m = {}; m[s] = 1; localStorage.setItem('rg.notice', JSON.stringify(m)); localStorage.setItem('rg.risk', JSON.stringify(m)); localStorage.setItem('rg.welcomed', '1'); localStorage.setItem('rg.noticeWaited', '1'); }", slug)
    page.goto(base + '#' + k)
    page.wait_for_selector('body.view-route', timeout=20000); time.sleep(5)
    page.click('#route-more-btn'); time.sleep(1)
    gpx = 'text=Download this ride as a GPX file'
    if not page.is_visible(gpx):
        print('GPX pictures not taken: the More sheet shows no GPX download on', slug)
        b.close(); return
    shot(page, '03b-route-gpx.jpg', 'setup', 'More, on a ride with a GPX download',
         'Every ride has the GPX download in More.',
         [(1, gpx.replace('text=', 'text:'), 'Download this ride as a GPX file: the route line for a Garmin, Wahoo or other bike computer.', 'tl')])
    place_after('03b-route-gpx.jpg', '03-route-lower.jpg')
    page.click('.more-item:has-text("Settings")'); time.sleep(1)
    shot(page, '05b-settings-gpx.jpg', 'settings', 'Settings, on a ride with a GPX download',
         'On those rides the same download is the first button in Settings.',
         [(1, '#sheet-body a.gpx-btn', 'Download this ride as a GPX file.', 'tl')])
    place_after('05b-settings-gpx.jpg', '05-settings.jpg')
    b.close()


# ---------------------------------------------------------------- the Ride Desk, with made-up data
def desk_docs():
    cfg = json.load(open(f'{ROOT}/config/ride-desk.json'))['rides']
    sett = json.load(open(f'{ROOT}/config/settings.json'))
    offers = json.load(open(f'{ROOT}/config/offers.json'))['offers']
    docs = {}
    example = {'suits': 'Example: families and relaxed riders who want flat paths.', 'notFor': 'Example: anyone after a workout.',
               'timeToAllow': 'Example: 2 hours', 'soldAs': 'Example: Kids and Family e-Bike ride', 'bikes': 'Example: Cruiser e-Bikes, kids bikes, carriers',
               'startFinish': 'Example: the shop', 'staffNotes': 'Example: staff notes appear here.'}
    for slug, c in cfg.items():
        d = dict(c); d.pop('_note', None)
        d['staff'] = dict(example)
        docs[f'rides/{slug}'] = d
    groups = {g: {k: v for k, v in sett[g].items() if not k.startswith('_')} for g in ['announce', 'offRoute', 'stops', 'screen', 'speeds']}
    page_offers = []
    for o in offers:
        page_offers.append({'id': o['id'], 'active': o.get('active', True), 'allRoutes': o.get('allRoutes', False), 'showAt': o.get('showAt', 'anywhere'),
                            'partner': o.get('partner', ''), 'logo': o.get('logo', ''), 'headline': o.get('headline', ''), 'alt': o.get('alt') or '',
                            'about': o.get('about') or '', 'how': o.get('how') or '', 'conditions': '\n'.join(o['conditions']) if isinstance(o.get('conditions'), list) else (o.get('conditions') or ''),
                            'phone': o.get('phone') or '', 'where': o.get('where') or o.get('address') or '', 'url': o.get('url') or '', 'radius': o.get('radius', 500),
                            'validUntil': o.get('validUntil') or '', 'hideOn': o.get('hideOn') or [], 'lat': o.get('lat'), 'lng': o.get('lng'), 'onRoutes': []})
    docs['settings/current'] = dict(groups, rev=1, savedAt='2026-10-18T00:00:00Z', offers=page_offers)
    docs['settings/status'] = {'appliedRev': 1, 'appliedAt': '2026-10-18T00:05:00Z', 'result': 'live', 'message': 'Live on the site.'}
    docs['settings/config'] = {'triggerId': 'example'}
    docs['routes/offers'] = {'offers': page_offers}
    docs['routes/links'] = {'links': {s: {'link': 'https://elementoutdoors.github.io/routes/#EXAMPLE-LINK', 'code': 'EXAMPL'} for s in cfg}}
    docs['routes/counts'] = {'ok': True, 'asOf': '2026-10-18', 'startedOn': '2026-10-17',
                             'routes': {SLUG: {'phones': 12, 'phones30': 12, 'rides': 9, 'rides30': 9, 'lastRide': '2026-10-18'}}}
    tmp = tempfile.mkdtemp()
    for k, v in docs.items():
        os.makedirs(os.path.join(tmp, os.path.dirname(k)), exist_ok=True)
        json.dump(v, open(os.path.join(tmp, k + '.json'), 'w'))
    pub = tempfile.mkdtemp()
    env = dict(os.environ, SITE_BASE=base)
    subprocess.run(['node', f'{ROOT}/scripts/ride-desk.mjs', 'published', tmp, pub], check=False, env=env, capture_output=True)
    for d in ['rides', 'stories']:
        f = os.path.join(pub, 'published', d + '.json')
        if os.path.exists(f):
            docs[f'published/{d}'] = json.load(open(f))
    return docs


def desk_screens(p):
    subprocess.run([sys.executable, f'{ROOT}/ride-desk/build.py'], check=True, capture_output=True)
    docs = desk_docs()
    html = ('<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><script>'
            + open(f'{ROOT}/ride-desk/mock.js').read().replace('__DOCS__', json.dumps(docs)) + '</script></head><body>'
            + open(f'{ROOT}/ride-desk/ride-desk.html').read() + '</body></html>')
    f = os.path.join(tempfile.mkdtemp(), 'desk.html'); open(f, 'w').write(html)
    b = p.chromium.launch()
    page = b.new_page(viewport={'width': 760, 'height': 900}, device_scale_factor=1.25, color_scheme='light')
    page.goto('file://' + f); time.sleep(1.5)
    shot(page, '21-desk-top.jpg', 'desk', 'Ride Desk, top',
         'The Ride Desk: every ride, the partner offers and the rider settings on one page (made-up data in these pictures).',
         [(1, '#status', 'Whether the last save is live on the site.', 'tl'),
          (2, '#rideTools', 'Filter the rides (live, hidden, new, needs work) and search.', 'tl'),
          (3, '#cards .ride', 'One card per ride. Tap it to open it.', 'tl')])
    row = page.locator(f'#cards [data-slug="{SLUG}"]')
    if row.count():
        row.locator('.otoggle').first.click(); time.sleep(0.6)
        row.scroll_into_view_if_needed(); time.sleep(0.3)
        page.evaluate("(s) => document.querySelector(`#cards [data-slug=\"${s}\"]`).scrollIntoView({block: 'start'})", SLUG); time.sleep(0.3)
        shot(page, '22-desk-card.jpg', 'desk', 'A ride card, top',
             'Where the ride shows and how it looks in the app.',
             [(1, 'text:Live in the Ride Guide', 'Live in the Ride Guide: off takes the ride out of the app.', 'tl'),
              (2, 'text:Show on the hire desk iPad', 'Show on the hire desk iPad and in the booklet: off for private guide rides.', 'tl'),
              (3, 'text:In the Ride Guide app', 'Name in the app, brand, type, stories on or off.', 'tl')])
        for title, f2, text, marks in [
            ('Ride description', '23-desk-description.jpg', 'The ride description riders read on the ride page and in the booklet.',
             [(1, 'text:Ride description', 'The master copy of the description.', 'tl')]),
            ('Ride sheet, iPad and booklet', '24-desk-sheet.jpg', 'What the ride sheet, the iPad and the booklet show.',
             [(1, 'text:Ride sheet, iPad and booklet', 'Title, category, sell line, four highlights, level, surface and bike.', 'tl')]),
            ('Photo', '24b-desk-photo.jpg', 'The photo on the ride sheet, the iPad and in the booklet.',
             [(1, '.photo', 'The Bike On website photo by default, or one of the ride\'s own photos, an upload or a link.', 'tl')]),
            ('For staff', '25-desk-staff.jpg', 'Staff notes, shown to staff in EO Crew.',
             [(1, 'text:For staff', 'Who it suits, not for, time to allow, sold as, staff notes.', 'tl')]),
            ('Places the ride passes', '26-desk-places.jpg', 'Every place on the ride, in ride order, with its story.',
             [(1, 'text:Places the ride passes', 'The places come from Ride with GPS; the stories from the Story Library.', 'tl'),
              (2, 'text:Open in the Story Library', 'Edit a story in the Story Library.', 'tl')])]:
            loc = row.get_by_text(title, exact=False)
            if loc.count():
                loc.first.scroll_into_view_if_needed()
                page.evaluate("(t) => { const e = [...document.querySelectorAll('#cards *')].find(x => x.children.length < 3 && (x.innerText || '').trim().toLowerCase().startsWith(t.toLowerCase())); if (e) { e.scrollIntoView({block: 'start'}); window.scrollBy(0, -16); } }", title)
                time.sleep(0.3)
                shot(page, f2, 'desk', title, text, marks)
    page.evaluate("() => { const e = document.getElementById('offers'); if (e) e.scrollIntoView({block: 'start'}); }"); time.sleep(0.4)
    shot(page, '27-desk-offers.jpg', 'desk', 'Partner offers',
         'Each offer: when riders see it, the deal, how to claim it, where the partner is and which rides show it.',
         [(1, '#offers .offer', 'One offer. Open it to change it.', 'tl'),
          (2, '#addOffer', 'Add an offer.', 'tl')])
    page.evaluate("() => { const e = [...document.querySelectorAll('h2, h3')].find(x => /Spoken turn directions/.test(x.innerText)) || document.getElementById('groups'); if (e) e.scrollIntoView({block: 'start'}); }"); time.sleep(0.4)
    shot(page, '28-desk-settings.jpg', 'desk', 'Rider settings',
         'How the Ride Guide behaves on every phone. Each slider shows what riders will hear.',
         [(1, '#groups', 'Each setting, with an example of what riders hear.', 'tl'),
          (2, '#undo', 'Undo changes: throws away anything not saved yet.', 'tl'),
          (3, '#reset', 'Recommended rider settings: puts our recommended values back (press Save to use them).', 'tl'),
          (4, '#save', 'Save: every change on the page goes live, usually within 10 minutes.', 'tr')])
    b.close()


with sync_playwright() as p:
    route = app_screens(p)
    try:
        gpx_screens(p)
    except Exception as e:   # the pictures above matter most: keep them even if these two fail
        print('GPX screenshots failed:', e)
    try:
        desk_screens(p)
    except Exception as e:   # the app pictures matter most: keep them even if the Ride Desk ones fail
        print('Ride Desk screenshots failed:', e)

json.dump({'ride': route.get('name', SLUG), 'taken': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'screens': taken},
          open(f'{out}/screens.json', 'w'), indent=1)
print(f'{len(taken)} screenshots taken')
if len(taken) < 12 and not ONLY:
    sys.exit(1)
