// Sohol — Living ASCII Portrait.
// Drives the living-ascii engine (src/) against whatever image is loaded,
// and swaps it live when the owner picks a new photo — no code edits needed.
import * as THREE from 'three';
import { loadImage, deriveMaps } from './src/maps.js';
import { buildField } from './src/field.js';
import { makePost } from './src/post.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && q.get(k) !== '' ? Number(q.get(k)) : d);

const canvas = document.getElementById('stage');
const statusEl = document.getElementById('status');
const fileInput = document.getElementById('photo-input');
const hero = document.getElementById('hero');
const dropHint = document.getElementById('drop-hint');
const videoStage = document.getElementById('video-stage');
const changePhotoBtn = document.getElementById('change-photo');
const addVideoBtn = document.getElementById('add-video');
const videoInput = document.getElementById('video-input');
const backToPhotoBtn = document.getElementById('back-to-photo');

const MODES = ['ascii', 'flow'];
const even = (v) => Math.max(2, Math.round(v / 2) * 2);
const MAX_W = 1280;   // caps the strand count (~96k strands at 1280×720)

const DEFAULT_IMG = q.get('img') || 'assets/face.jpg';

const LOOP = num('loop', 12);
let mode = MODES.includes(q.get('mode')) ? q.get('mode') : 'ascii';
let paused = q.has('t');
const frozen = num('t', 0);
const FOCUS = (q.get('focus') || '0.5,0.34').split(',').map(Number);
const AMP = num('amp', 1);
const LIGHT = (num('light', 130) * Math.PI) / 180;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);

let session = null;      // { field, post, image, W, H }
let currentImage = null;
let frame = 0;
const start = performance.now();
const phase = () => (((performance.now() - start) / 1000) % LOOP) / LOOP;

const setStatus = (html) => { statusEl.innerHTML = html; };

function targetSize() {
  const w = hero.clientWidth || window.innerWidth;
  const h = hero.clientHeight || window.innerHeight;
  const W = even(Math.min(MAX_W, w));
  return { W, H: even((W * h) / w) };
}

// Cut the largest W:H window out of the image, placed by focus (0–1 each way).
function cropTo(img, aspect, [fx = 0.5, fy = 0.5]) {
  let w = img.width, h = img.height;
  if (w / h > aspect) w = Math.round(h * aspect); else h = Math.round(w / aspect);
  const clamp = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(img, (img.width - w) * clamp(fx), (img.height - h) * clamp(fy), w, h, 0, 0, w, h);
  return cv;
}

function disposeSession(s) {
  if (!s) return;
  try {
    s.field.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const u of Object.values(m.uniforms || {})) {
          if (u && u.value && u.value.isTexture) u.value.dispose();
        }
        m.dispose();
      }
    });
    const a = s.post.ascii;
    s.post.rt.dispose();
    s.post.dirRT.dispose();
    a.cellRT.dispose();
    a.atlas.tex.dispose();
    a.reduceMat.dispose();
    a.drawMat.dispose();
    a.quad.geometry.dispose();
    s.post.finalMat.dispose();
    s.post.quad.geometry.dispose();
  } catch (e) {
    console.warn('dispose failed', e);
  }
}

// Build a full portrait session (maps → strands → ascii post) from an image
// and swap it in. This is the single code path used for the default photo,
// the ?img= URL parameter and the Change Photo upload alike.
function setPortrait(image, label) {
  const { W, H } = targetSize();
  const cropped = cropTo(image, W / H, FOCUS);
  const maps = deriveMaps(cropped);
  const field = buildField(renderer, {
    image: cropped, maps, width: W, height: H,
    wind: maps.dominant, light: LIGHT, amp: AMP, density: num('density', 1),
  });
  renderer.setSize(W, H, false);
  const post = makePost(renderer, W, H, field);
  disposeSession(session);
  session = { field, post, W, H };
  currentImage = image;
  setStatus(`${W}×${H} · ${field.count.toLocaleString()} strands · ${label}`);
}

async function loadFromUrl(url, label) {
  setStatus('loading image…');
  try {
    setPortrait(await loadImage(url), label);
  } catch (e) {
    setStatus(`could not load ${label}`);
    throw e;
  }
}

async function loadFromFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    setStatus("that file isn't an image — try a photo or a clip");
    return;
  }
  setStatus(`loading ${file.name}…`);
  const url = URL.createObjectURL(file);
  try {
    setPortrait(await loadImage(url), file.name);
  } catch (e) {
    setStatus(`couldn't read ${file.name} — try another image`);
    console.error(e);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---- Video mode: plain 2D colour-ASCII renderer over the first 5s of a clip
const VIDEO_MAX = 5;
const GLYPHS = ' .:-=+*#%@';
const V_FPS = 28;
const vctx = videoStage.getContext('2d');
const grid = document.createElement('canvas');
const gctx = grid.getContext('2d', { willReadFrequently: true });

let videoMode = false;
let videoEl = null;
let videoUrl = null;
let seeking = false;
let lastVideoDraw = 0;
let vCols = 130;

const videoLoopLen = () => {
  const d = videoEl.duration;
  return Number.isFinite(d) && d > 0 ? Math.min(VIDEO_MAX, d) : VIDEO_MAX;
};
const seekVideo = (t) => { seeking = true; videoEl.currentTime = t; };
const onVideoTime = () => { if (!seeking && videoEl.currentTime >= videoLoopLen()) seekVideo(0); };

function sizeVideoStage() {
  const w = hero.clientWidth || window.innerWidth;
  const h = hero.clientHeight || window.innerHeight;
  // lighter DPR on small screens — keeps the per-frame glyph count cheap on phones
  const dpr = Math.min(w < 700 ? 1.5 : 2, window.devicePixelRatio || 1);
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (videoStage.width !== pw || videoStage.height !== ph) { videoStage.width = pw; videoStage.height = ph; }
  // ~6 px of screen per glyph: 150 columns on desktop, ~64 on a phone
  vCols = Math.round(Math.max(64, Math.min(150, w / 6)));
}

function renderVideoAscii() {
  const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
  if (!vw || !vh) return;
  const cw = videoStage.width, ch = videoStage.height;
  if (!cw || !ch) return;
  const aspect = cw / ch;
  let sw = vw, sh = vh;
  if (vw / vh > aspect) sw = vh * aspect; else sh = vw / aspect;
  const cols = vCols, rows = Math.max(2, Math.round((cols * ch) / cw));
  if (grid.width !== cols || grid.height !== rows) { grid.width = cols; grid.height = rows; }
  gctx.drawImage(videoEl, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, cols, rows);
  const px = gctx.getImageData(0, 0, cols, rows).data;
  vctx.fillStyle = '#060607';
  vctx.fillRect(0, 0, cw, ch);
  const cellW = cw / cols, cellH = ch / rows;
  vctx.font = `${Math.floor(Math.min(cellW / 0.6, cellH))}px monospace`;
  vctx.textAlign = 'center';
  vctx.textBaseline = 'middle';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      const lum = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
      const g = GLYPHS[Math.min(GLYPHS.length - 1, Math.floor((lum / 255) * GLYPHS.length))];
      if (g === ' ') continue;
      vctx.fillStyle = `rgb(${px[i]},${px[i + 1]},${px[i + 2]})`;
      vctx.fillText(g, x * cellW + cellW / 2, y * cellH + cellH / 2);
    }
  }
}

async function startVideoMode(file) {
  if (!file || !file.type || !file.type.startsWith('video/')) {
    setStatus("that file isn't a video — try an .mp4 or .webm clip");
    return;
  }
  if (videoMode) stopVideoMode();
  setStatus(`loading ${file.name}…`);
  videoUrl = URL.createObjectURL(file);
  if (!videoEl) {
    videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.loop = false;
    videoEl.style.display = 'none';
    videoEl.addEventListener('seeked', () => { seeking = false; lastVideoDraw = 0; });
    document.body.appendChild(videoEl);
  }
  try {
    videoEl.src = videoUrl;
    if (videoEl.readyState < 1) {
      await new Promise((resolve, reject) => {
        videoEl.addEventListener('loadedmetadata', resolve, { once: true });
        videoEl.addEventListener('error', reject, { once: true });
      });
    }
    videoEl.currentTime = 0;
    await videoEl.play();
    lastVideoDraw = 0;
    videoMode = true;
    changePhotoBtn.hidden = true;
    addVideoBtn.hidden = true;
    backToPhotoBtn.hidden = false;
    videoStage.hidden = false;
    sizeVideoStage();
    videoEl.addEventListener('timeupdate', onVideoTime);
    setStatus(`video mode · first 5s on loop · ${file.name}`);
  } catch (e) {
    console.error(e);
    URL.revokeObjectURL(videoUrl);
    videoUrl = null;
    setStatus(`couldn't play ${file.name} — try an .mp4 or .webm clip`);
  }
}

function stopVideoMode() {
  videoMode = false;
  if (videoEl) {
    videoEl.pause();
    videoEl.removeEventListener('timeupdate', onVideoTime);
  }
  if (videoUrl) {
    URL.revokeObjectURL(videoUrl);
    videoUrl = null;
  }
  videoStage.hidden = true;
  vctx.clearRect(0, 0, videoStage.width, videoStage.height);
  changePhotoBtn.hidden = false;
  addVideoBtn.hidden = false;
  backToPhotoBtn.hidden = true;
  if (session && currentImage) {
    setStatus(`${session.W}×${session.H} · portrait restored`);
  } else {
    loadFromUrl(DEFAULT_IMG, 'Sohol').catch(() => {});
  }
}

// ---- Change Photo / Add Video controls
changePhotoBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) loadFromFile(fileInput.files[0]);
  fileInput.value = '';
});
addVideoBtn.addEventListener('click', () => videoInput.click());
videoInput.addEventListener('change', () => {
  if (videoInput.files[0]) startVideoMode(videoInput.files[0]);
  videoInput.value = '';
});
backToPhotoBtn.addEventListener('click', () => stopVideoMode());
addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dropHint.classList.add('show'); });
addEventListener('dragleave', (e) => { if (e.target === document || e.relatedTarget === null) dropHint.classList.remove('show'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  dropHint.classList.remove('show');
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (f.type.startsWith('video/')) startVideoMode(f);
  else {
    if (videoMode) stopVideoMode();
    loadFromFile(f);
  }
});
addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
  // don't hijack space while a button has focus — space should click it
  if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); paused = !paused; }
});

// ---- Cursor magic: strands part around the pointer, letters scramble,
// the title scatters, and glyphs trail behind the cursor
const fine = window.matchMedia('(pointer: fine)').matches;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = { tx: -9999, ty: -9999, x: -9999, y: -9999, s: 0, ts: 0 };
const heroEl = hero;

function spawnGlyph(x, y) {
  const s = document.createElement('span');
  s.className = 'glyph-particle';
  s.textContent = GLYPHS[Math.floor(Math.random() * (GLYPHS.length - 1)) + 1] || '*';
  s.style.left = `${x}px`;
  s.style.top = `${y}px`;
  s.style.setProperty('--dx', `${(Math.random() - 0.5) * 46}px`);
  s.style.setProperty('--dy', `${-24 - Math.random() * 42}px`);
  s.style.setProperty('--rot', `${(Math.random() - 0.5) * 70}deg`);
  heroEl.appendChild(s);
  setTimeout(() => s.remove(), 950);
}

let lastGlyphAt = 0;
if (fine && !reduced) {
  heroEl.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    if (r.width > 0) {
      const rx = (e.clientX - r.left) / r.width;
      const ry = (e.clientY - r.top) / r.height;
      if (session) { mouse.tx = rx * session.W; mouse.ty = (1 - ry) * session.H; mouse.ts = 1; }
      // hero tilt + a soft gold glow that follows the cursor
      heroEl.style.setProperty('--tiltX', `${((0.5 - ry) * 2.4).toFixed(2)}deg`);
      heroEl.style.setProperty('--tiltY', `${((rx - 0.5) * 3.2).toFixed(2)}deg`);
      heroEl.style.setProperty('--glowX', `${(rx * 100).toFixed(1)}%`);
      heroEl.style.setProperty('--glowY', `${(ry * 100).toFixed(1)}%`);
    }
    const now = performance.now();
    if (now - lastGlyphAt > 55 && !videoMode) {
      lastGlyphAt = now;
      const hr = heroEl.getBoundingClientRect();
      spawnGlyph(e.clientX - hr.left, e.clientY - hr.top);
    }
  });
  heroEl.addEventListener('pointerleave', () => {
    mouse.ts = 0;
    heroEl.style.setProperty('--tiltX', '0deg');
    heroEl.style.setProperty('--tiltY', '0deg');
  });
}

// letters of the big title scatter apart while hovered, then settle back
const titleEl = document.querySelector('.title-block h1');
if (titleEl) {
  const text = titleEl.textContent;
  titleEl.textContent = '';
  for (const ch of text) {
    const sp = document.createElement('span');
    sp.className = 't-letter';
    sp.textContent = ch;
    titleEl.appendChild(sp);
  }
  if (fine && !reduced) {
    titleEl.addEventListener('pointerenter', () => {
      titleEl.querySelectorAll('.t-letter').forEach((sp) => {
        sp.style.setProperty('--lx', `${(Math.random() - 0.5) * 34}px`);
        sp.style.setProperty('--ly', `${(Math.random() - 0.5) * 26}px`);
        sp.style.setProperty('--lr', `${(Math.random() - 0.5) * 36}deg`);
        sp.classList.add('scattered');
      });
    });
    titleEl.addEventListener('pointerleave', () => {
      titleEl.querySelectorAll('.t-letter').forEach((sp) => sp.classList.remove('scattered'));
    });
  }
}

// text scramble: on hover, a label dissolves into ASCII glyphs and re-forms
function addScramble(el) {
  if (!el || !fine || reduced) return;
  const original = el.textContent;
  let timer = null;
  el.addEventListener('pointerenter', () => {
    if (timer) return;
    const t0 = performance.now();
    timer = setInterval(() => {
      const p = (performance.now() - t0) / 420;
      if (p >= 1) { el.textContent = original; clearInterval(timer); timer = null; return; }
      el.textContent = original.split('').map((c, i) => {
        if (c === ' ') return ' ';
        return i / original.length < p ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      }).join('');
    }, 34);
  });
}
document.querySelectorAll('.controls button, .eyebrow, .wordmark, main h2').forEach(addScramble);

let resizeTimer = null;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (videoMode) { sizeVideoStage(); return; }
    if (!session || !currentImage) return;
    const { W, H } = targetSize();
    if (Math.abs(W - session.W) > 40) setPortrait(currentImage, 'resized');
  }, 350);
});

function tick() {
  if (videoMode && videoEl) {
    if (!seeking && videoEl.currentTime >= videoLoopLen()) seekVideo(0);
    const now = performance.now();
    if (!videoEl.paused && now - lastVideoDraw >= 1000 / V_FPS) {
      lastVideoDraw = now;
      renderVideoAscii();
    }
  } else if (session) {
    const t = paused ? frozen : phase();
    // ease the cursor parting in and out so it feels like brushed grass
    mouse.s += (mouse.ts - mouse.s) * 0.08;
    if (mouse.x < -999) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
    mouse.x += (mouse.tx - mouse.x) * 0.35;
    mouse.y += (mouse.ty - mouse.y) * 0.35;
    session.field.setMouse(mouse.x, mouse.y, mouse.s);
    session.field.update(t);
    session.post.renderScene(frame++);
    session.post.output(mode);
  }
  requestAnimationFrame(tick);
}

(async () => {
  try {
    await loadFromUrl(DEFAULT_IMG, q.has('img') ? q.get('img') : 'Sohol');
    tick();
  } catch (e) {
    console.error(e);
    setStatus('the portrait engine could not start — is WebGL available?');
  }
})();
