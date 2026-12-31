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
let top = 1;
for (const win of desk.querySelectorAll('.win')) {
  let grab = null;
  win.addEventListener('pointerdown', (e) => {
    win.setPointerCapture(e.pointerId);
    win.style.zIndex = String(++top);
    win.classList.add('held');
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, left: win.offsetLeft, top: win.offsetTop };
  });
  win.addEventListener('pointermove', (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    // Keep a strip of the title bar on the desk, so a window can't be lost.
    const left = Math.min(Math.max(grab.left + (e.clientX - grab.x) / scale, 60 - win.offsetWidth), DESK_W - 60);
    const topPx = Math.min(Math.max(grab.top + (e.clientY - grab.y) / scale, 0), 488 - 22);
    win.style.left = `${left}px`;
    win.style.top = `${topPx}px`;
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
// Pip's own take, as the store shots use it: a still from his camera with
// the room softened by the app's Light background blur.
const src = document.createElement('canvas');
src.width = src.height = 512;
const face = new Image();
face.onload = () => {
  src.getContext('2d').drawImage(face, 0, 0, 512, 512);
  const bubble = playBubble({
    stage: screen,
    source: src,
    size: Math.round(Math.min(180, screen.clientWidth * 0.2)),
    at: { x: 0.72, y: 0.36 },
  });
  curses(bubble);
};
face.src = 'assets/bubble-face.jpg';

// ---------- the Sea Witch's Curses ----------
function curses(bubble) {
  const jelly = document.getElementById('jellySwitch');
  const jellyCard = document.getElementById('curseJelly');
  const picks = [...document.querySelectorAll('.helm-pick')];
  let helm = picks.find((p) => p.classList.contains('on'))?.dataset.helm ?? 'anchor';
  const cast = () => {
    jellyCard.classList.toggle('on', jelly.checked);
    for (const p of picks) {
      const on = p.dataset.helm === helm;
      p.classList.toggle('on', on);
      p.setAttribute('aria-checked', String(on));
    }
    bubble.cast({ stretch: jelly.checked, helm });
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
