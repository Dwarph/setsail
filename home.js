// The homepage's playground: the store shots' desktop with movable windows,
// the app's own camera bubble on it, and the Sea Witch's Curses to cast.
//
// The bubble is the app's code, not a copy of it: assets/bubble-play.js is
// built from Dwarph/Porthole design/site-homepage/bubble-play.ts, which runs
// the app's Jellyfish stretch, Cannonball throw and DiscGl renderer.

import { playBubble } from './assets/bubble-play.js';

const screen = document.getElementById('screen');
const desk = document.getElementById('desk');
const DESK_W = 752;

// Windows visitors get the Windows-flavoured desktop, everyone else the Mac one.
if (/Windows/.test(navigator.userAgent)) screen.dataset.os = 'win';

// ---------- the desk, scaled to the screen ----------
let scale = 1;
const fit = () => {
  scale = screen.clientWidth / DESK_W;
  desk.style.transform = `scale(${scale})`;
};
new ResizeObserver(fit).observe(screen);
fit();

// ---------- movable windows ----------
// Desk units (752 wide), so the demo cursor and a visitor's pointer move a
// window the same way.
let top = 1;
const raise = (win) => {
  win.style.zIndex = String(++top);
};
const placeWin = (win, left, topPx) => {
  // Keep a strip of the title bar on the desk, so a window can't be lost.
  win.style.left = `${Math.min(Math.max(left, 60 - win.offsetWidth), DESK_W - 60)}px`;
  win.style.top = `${Math.min(Math.max(topPx, 0), 488 - 22)}px`;
};
for (const win of desk.querySelectorAll('.win')) {
  let grab = null;
  win.addEventListener('pointerdown', (e) => {
    win.setPointerCapture(e.pointerId);
    raise(win);
    win.classList.add('held');
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, left: win.offsetLeft, top: win.offsetTop };
  });
  win.addEventListener('pointermove', (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    placeWin(win, grab.left + (e.clientX - grab.x) / scale, grab.top + (e.clientY - grab.y) / scale);
  });
  const drop = (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    grab = null;
    win.classList.remove('held');
  };
  win.addEventListener('pointerup', drop);
  win.addEventListener('pointercancel', drop);
}

// ---------- the bubble ----------
// Pip talking: a silent 12s loop of Pip's acting bits from the demo footage (the
// bubble as Set Sail drew it, so already square, mirrored and softened by the
// app's Light background blur, hence cropped: true). If the clip can't play,
// the still from the store shots stands in. Under reduced motion the clip
// holds on its first frame.
let started = false;
const start = (source, cropped) => {
  if (started) return;
  started = true;
  const bubble = playBubble({
    stage: screen,
    source,
    cropped,
    size: Math.round(Math.min(180, screen.clientWidth * 0.2)),
    at: { x: 0.72, y: 0.36 },
  });
  curses(bubble);
  demo(bubble.hand);
};
const still = () => {
  const src = document.createElement('canvas');
  src.width = src.height = 512;
  const face = new Image();
  face.onload = () => {
    src.getContext('2d').drawImage(face, 0, 0, 512, 512);
    start(src, true);
  };
  face.src = 'assets/bubble-face.jpg';
};
const clip = document.createElement('video');
Object.assign(clip, { muted: true, loop: true, playsInline: true, preload: 'auto' });
clip.setAttribute('muted', '');
clip.setAttribute('playsinline', '');
clip.setAttribute('aria-hidden', 'true');
clip.className = 'bubble-clip';
clip.poster = 'assets/pip-talking-poster.jpg';
clip.src = 'assets/pip-talking.mp4';
document.body.appendChild(clip);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
clip.addEventListener('loadeddata', () => {
  start(clip, true);
  if (!calm) clip.play().catch(() => {});
}, { once: true });
clip.addEventListener('error', still, { once: true });
// A browser that won't load it in time (data saver, say) gets the still.
setTimeout(() => {
  if (!started) still();
}, 4000);

// ---------- the Sea Witch's Curses ----------
let helmNow = 'cannonball'; // which curse has the helm, for the demo cursor
const HINTS = {
  anchor: 'Drag the bubble, or the windows. It stays where you drop it.',
  cannonball: 'Drag the bubble and fling it. The windows move too.',
  skimming: 'Press the bubble, pull back and let go to skim it.',
  barnacle: 'Move your pointer past the bubble and it follows.',
};
function curses(bubble) {
  const jelly = document.getElementById('jellySwitch');
  const jellyCard = document.getElementById('curseJelly');
  const picks = [...document.querySelectorAll('.helm-pick')];
  let helm = picks.find((p) => p.classList.contains('on'))?.dataset.helm ?? 'anchor';
  const hint = document.getElementById('playHint');
  const cast = () => {
    jellyCard.classList.toggle('on', jelly.checked);
    for (const p of picks) {
      const on = p.dataset.helm === helm;
      p.classList.toggle('on', on);
      p.setAttribute('aria-checked', String(on));
    }
    bubble.cast({ stretch: jelly.checked, helm });
    helmNow = helm;
    hint.textContent = HINTS[helm];
  };
  jelly.addEventListener('change', cast);
  for (const p of picks) {
    p.addEventListener('click', () => {
      helm = p.dataset.helm;
      cast();
    });
  }
  cast();
}

// ---------- the demo cursor ----------
// While nobody is playing, a pretend cursor shows what the playground does:
// it drags a window, casts the next curse at the helm, then does what that
// curse does: throws the bubble, skims it, or walks off with it on the
// Barnacle's leash. It goes through the same paths as a real pointer (placeWin, and the bubble's hand, which
// runs the app's own drag and throw). Any real pointer or key in the
// playground hands it over at once, and so does a mouse hovering over it;
// the demo comes back IDLE_MS after the last touch or after the mouse
// leaves. It doesn't run with reduced motion, or while the playground is off
// screen.
const IDLE_MS = 6000;
/** The curses the demo cursor takes turns casting. */
const DEMO_HELMS = ['cannonball', 'skimming', 'barnacle'];

function demo(hand) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const play = document.querySelector('.play');
  const cursor = document.createElement('div');
  cursor.className = 'demo-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  cursor.innerHTML =
    '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M5 3l14 8.2-6.1 1.3 3.6 7.1-2.7 1.4-3.6-7.1L5 18.3z" fill="#fff" stroke="#1c1c1a" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  // It lives beside the desk, not in it, so it can reach the curses panel too.
  const col = screen.closest('.col');
  col.appendChild(cursor);

  let run = 0; // bumps to cancel the loop in flight
  let idle = 0;
  let visible = false;
  let holding = null; // what the cursor is holding, so a hand-over can drop it
  let pos = { x: screen.clientWidth * 0.9, y: screen.clientHeight * 1.1 };

  const show = (on) => cursor.classList.toggle('on', on);
  const press = (on) => cursor.classList.toggle('down', on);
  const put = (p) => {
    pos = p;
    // pos is in the desk's px (what the bubble's hand speaks); the cursor is
    // drawn in the column's, so add where the desk sits in it.
    const s = screen.getBoundingClientRect();
    const c = col.getBoundingClientRect();
    cursor.style.transform = `translate(${p.x + s.left - c.left}px, ${p.y + s.top - c.top}px)`;
    // The Barnacle clings to every pointer, the pretend one included: wherever
    // the cursor goes (a window's title bar, the curses panel), it tows.
    if (helmNow === 'barnacle') hand.move(p.x, p.y);
  };
  const frame = () => new Promise(requestAnimationFrame);
  const wait = (ms, me) =>
    new Promise((ok) => setTimeout(ok, ms)).then(() => {
      if (me !== run) throw 'stopped';
    });
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  // Glide to `to` over `ms`, calling `each` with every point on the way.
  async function glide(to, ms, me, each, curve = ease) {
    const from = pos;
    const start = performance.now();
    for (;;) {
      await frame();
      if (me !== run) throw 'stopped';
      const t = Math.min(1, (performance.now() - start) / ms);
      const k = curve(t);
      put({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
      each?.(pos);
      if (t === 1) return;
    }
  }
  const stagePt = (deskX, deskY) => ({ x: deskX * scale, y: deskY * scale });

  async function loop(me) {
    const wins = [...desk.querySelectorAll('.win')];
    let turn = 0;
    put({ x: screen.clientWidth * 0.92, y: screen.clientHeight * 1.05 });
    show(true);
    for (;;) {
      // 1. Drag a window by its title bar, out and back on alternate turns.
      const win = wins[turn % wins.length];
      const grabAt = { x: win.offsetLeft + win.offsetWidth * 0.45, y: win.offsetTop + 11 };
      await glide(stagePt(grabAt.x, grabAt.y), 900, me);
      await wait(150, me);
      press(true);
      raise(win);
      win.classList.add('held');
      holding = () => win.classList.remove('held');
      const left0 = win.offsetLeft;
      const top0 = win.offsetTop;
      const out = turn % 2 === 0 ? 1 : -1;
      const dx = (win.classList.contains('doc') ? -70 : 60) * out;
      const dy = 46 * out;
      await glide(stagePt(grabAt.x + dx, grabAt.y + dy), 1100, me, () => {
        placeWin(win, left0 + pos.x / scale - grabAt.x, top0 + pos.y / scale - grabAt.y);
      });
      win.classList.remove('held');
      holding = null;
      press(false);
      await wait(500, me);

      // 2. Cast the next curse at the helm, by clicking it, where the panel
      //    sits beside the desk. (Stacked on a phone, it's out of the way,
      //    so the demo keeps whatever is cast.)
      const panel = document.querySelector('.curses').getBoundingClientRect();
      const desk = screen.getBoundingClientRect();
      if (panel.left >= desk.right) {
        const next = DEMO_HELMS[(DEMO_HELMS.indexOf(helmNow) + 1) % DEMO_HELMS.length];
        const pick = document.querySelector(`.helm-pick[data-helm="${next}"]`);
        const r = pick.getBoundingClientRect();
        await glide({ x: r.left + r.width * 0.3 - desk.left, y: r.top + r.height / 2 - desk.top }, 1000, me);
        await wait(200, me);
        press(true);
        await wait(140, me);
        pick.click();
        await wait(260, me);
        press(false);
        await wait(500, me);
      }

      // 3. Then whatever the helm's curse does, done as a visitor would.
      const W = screen.clientWidth;
      const H = screen.clientHeight;
      const c = hand.centre();
      const right = c.x > W / 2;
      if (helmNow === 'barnacle') {
        // No press: the pointer comes to the bubble and walks off with it.
        await glide({ x: c.x + (right ? -1 : 1) * 30, y: c.y + 20 }, 900, me);
        await wait(300, me);
        const away = { x: right ? W * 0.22 : W * 0.78, y: H * (turn % 2 ? 0.3 : 0.7) };
        await glide(away, 1600, me, (p) => hand.move(p.x, p.y));
        await glide({ x: away.x + (right ? 1 : -1) * W * 0.08, y: away.y + (turn % 2 ? 1 : -1) * H * 0.2 }, 900, me, (p) => hand.move(p.x, p.y));
      } else if (helmNow === 'skimming') {
        // Press the middle, pull back (the stones show where it'll land), let go.
        await glide({ x: c.x, y: c.y }, 900, me);
        await wait(150, me);
        press(true);
        hand.grab(pos.x, pos.y);
        holding = () => hand.release();
        const back = { x: (right ? 1 : -1) * W * 0.12, y: (turn % 2 ? 1 : -1) * H * 0.1 };
        await glide({ x: pos.x + back.x, y: pos.y + back.y }, 700, me, (p) => hand.move(p.x, p.y));
        await wait(600, me);
        hand.release(pos.x, pos.y);
        holding = null;
        press(false);
      } else {
        // Pick up the bubble, wobble it about (jelly), then throw it.
        await glide({ x: c.x, y: c.y + 6 }, 900, me);
        await wait(150, me);
        press(true);
        hand.grab(pos.x, pos.y);
        holding = () => hand.release();
        // Carry it to a launch spot on the near side, wobbling on the way.
        const launch = { x: right ? W * 0.66 : W * 0.34, y: H * (turn % 2 ? 0.32 : 0.62) };
        await glide(launch, 1100, me, (p) => hand.move(p.x, p.y));
        await wait(200, me);
        // Wind up: draw back, away from where it's going...
        const dir = { x: right ? -1 : 1, y: turn % 2 ? 0.55 : -0.55 };
        await glide({ x: pos.x - dir.x * W * 0.07, y: pos.y - dir.y * W * 0.07 }, 380, me, (p) => hand.move(p.x, p.y), (t) => 1 - (1 - t) ** 3);
        await wait(120, me);
        // ...then let fly: a fast, straight flick across the desk, so the
        // Cannonball carries it into the far wall and it bounces off.
        const flick = { x: pos.x + dir.x * W * 0.3, y: pos.y + dir.y * W * 0.3 };
        await glide(flick, 85, me, (p) => hand.move(p.x, p.y), (t) => t);
        hand.release();
        holding = null;
        press(false);
      }
      await wait(400, me);
      while (hand.flying) await wait(100, me);
      await wait(1400, me);
      turn++;
    }
  }

  let hovering = false; // a mouse resting over the playground keeps it stopped
  const start = () => {
    if (!visible || document.hidden || hovering) return;
    const me = ++run;
    loop(me).catch((e) => { if (e !== "stopped") console.error(e); });
  };
  const stop = () => {
    run++;
    holding?.();
    holding = null;
    press(false);
    show(false);
  };
  const handOver = (ms = IDLE_MS) => {
    stop();
    clearTimeout(idle);
    idle = setTimeout(start, ms);
  };
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) {
    play.addEventListener(ev, (e) => {
      // A synthetic event or a mouse that only brushes past the edges of
      // the section doesn't count; anything over the screen or the curses does.
      if (e.isTrusted) handOver();
    }, { passive: true });
  }
  play.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    hovering = true;
    stop();
    clearTimeout(idle);
  });
  play.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    hovering = false;
    handOver();
  });
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    // Coming into view starts it soon; only a visitor's own play earns the long wait.
    if (visible) handOver(1200);
    else stop();
  }, { threshold: 0.4 }).observe(screen);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : handOver(1200)));
}
