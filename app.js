(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const audio = $('audio');
  const SKIP = 15;
  const KEYS = { progress: 'podcast-progress-v1', volume: 'podcast-volume-v1', last: 'podcast-last-v1' };

  // localStorage can throw (private mode, blocked storage) — never let that break playback.
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch (_) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* ignore */ }
    },
  };

  let show = {};
  let episodes = [];
  let rows = [];
  let current = -1;          // index into episodes
  let pendingSeek = null;    // resume position to apply once metadata is loaded
  let dragging = false;
  let lastSave = 0;
  let lastPositionState = 0;
  let progress = store.get(KEYS.progress, {});
  if (!progress || typeof progress !== 'object') progress = {};

  /* ---------------- formatting ---------------- */
  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = String(sec % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }
  function fmtLong(sec) {
    const m = Math.round(sec / 60);
    if (m < 1) return `${Math.round(sec)} sec`;
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} hr ${m % 60} min`;
  }
  function fmtDate(iso) {
    const [y, mo, d] = String(iso).split('-').map(Number);
    const date = new Date(y, (mo || 1) - 1, d || 1);
    if (Number.isNaN(date.getTime())) return iso || '';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  const fullTitle = (ep) => `Episode ${ep.number}: ${ep.title}`;

  /* ---------------- rendering ---------------- */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function icon(cls, path, viewBox = '0 0 24 24') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add(cls);
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', path);
    svg.appendChild(p);
    return svg;
  }
  const PLAY_PATH = 'M7.05 3.606l13.49 7.788a.7.7 0 010 1.212L7.05 20.394A.7.7 0 016 19.788V4.212a.7.7 0 011.05-.606z';
  const PAUSE_PATH = 'M5.7 3a.7.7 0 00-.7.7v16.6a.7.7 0 00.7.7h2.6a.7.7 0 00.7-.7V3.7a.7.7 0 00-.7-.7H5.7zm10 0a.7.7 0 00-.7.7v16.6a.7.7 0 00.7.7h2.6a.7.7 0 00.7-.7V3.7a.7.7 0 00-.7-.7h-2.6z';
  const DL_PATH = 'M12 3a1 1 0 011 1v9.59l3.3-3.3a1 1 0 111.4 1.42l-5 5a1 1 0 01-1.4 0l-5-5a1 1 0 111.4-1.42l3.3 3.3V4a1 1 0 011-1zM5 19a1 1 0 100 2h14a1 1 0 100-2H5z';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function renderShow() {
    document.title = show.title || document.title;
    $('showTitle').textContent = show.title || '';
    $('showDesc').textContent = show.description || '';
    $('showAuthor').textContent = show.author || show.title || '';
    $('episodeCount').textContent = `${episodes.length} episode${episodes.length === 1 ? '' : 's'}`;
    $('nowShow').textContent = show.title || '';
    const latest = episodes[episodes.length - 1];
    if (latest) $('actionsHint').textContent = `Latest: ${fullTitle(latest)}`;
  }

  function renderList() {
    const list = $('episodeList');
    list.textContent = '';
    rows = episodes.map((ep, i) => {
      const li = el('li', 'episode');
      li.tabIndex = 0;
      li.setAttribute('role', 'button');
      li.setAttribute('aria-label', `Play ${fullTitle(ep)}`);
      li.dataset.index = String(i);

      const num = el('div', 'episode__num');
      num.appendChild(el('span', 'num-text', String(ep.number)));
      num.appendChild(icon('row-play', PLAY_PATH));
      num.appendChild(icon('row-pause', PAUSE_PATH));
      const eq = el('span', 'eq');
      for (let k = 0; k < 4; k++) eq.appendChild(el('span'));
      num.appendChild(eq);

      const main = el('div', 'episode__main');
      main.appendChild(el('h3', 'episode__title', ep.title));
      main.appendChild(el('p', 'episode__desc', ep.description || ''));
      const sub = el('div', 'episode__sub', `${fmtDate(ep.date)} · ${fmtLong(ep.duration)}`);
      main.appendChild(sub);

      const date = el('span', 'episode__date', fmtDate(ep.date));
      const dur = el('span', 'episode__dur', fmtTime(ep.duration));

      const dl = el('a', 'episode__dl');
      dl.href = ep.file;
      dl.setAttribute('download', '');
      dl.setAttribute('aria-label', `Download ${fullTitle(ep)}`);
      dl.title = 'Download';
      dl.appendChild(icon('dl', DL_PATH));
      dl.addEventListener('click', (e) => e.stopPropagation());
      dl.addEventListener('keydown', (e) => e.stopPropagation());

      const bar = el('div', 'episode__progress');
      bar.hidden = true;
      bar.appendChild(el('span'));

      li.append(num, main, date, dur, dl, bar);
      li.addEventListener('click', () => playIndex(i));
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          playIndex(i);
        }
      });
      list.appendChild(li);
      return { li, bar, dur, sub };
    });
    rows.forEach((_, i) => updateRowProgress(i));
  }

  function updateRowProgress(i) {
    const row = rows[i];
    const ep = episodes[i];
    if (!row || !ep) return;
    const p = progress[ep.file];
    const d = (p && p.d) || ep.duration;
    const partial = p && !p.done && p.t > 1 && d > 0;
    row.bar.hidden = !partial;
    if (partial) row.bar.firstChild.style.width = `${Math.min(100, (p.t / d) * 100)}%`;
  }

  function renderStates() {
    const playing = current >= 0 && !audio.paused && !audio.ended;
    rows.forEach((row, i) => {
      const isCur = i === current;
      row.li.classList.toggle('is-current', isCur);
      row.li.classList.toggle('is-playing', isCur && playing);
      row.li.setAttribute('aria-label', `${isCur && playing ? 'Pause' : 'Play'} ${fullTitle(episodes[i])}`);
      row.li.setAttribute('aria-current', isCur ? 'true' : 'false');
    });
    const playBtn = $('playBtn');
    playBtn.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    playBtn.title = playing ? 'Pause (Space)' : 'Play (Space)';

    const latestPlaying = playing && current === episodes.length - 1;
    const big = $('bigPlay');
    big.classList.toggle('is-playing', latestPlaying);
    big.setAttribute('aria-label', latestPlaying ? 'Pause' : 'Play latest episode');
    big.title = latestPlaying ? 'Pause' : 'Play latest episode';

    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = current < 0 ? 'none' : (playing ? 'playing' : 'paused'); } catch (_) {}
    }
  }

  function setRange(input, value, max) {
    const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
    input.style.setProperty('--pct', `${pct}%`);
  }

  function updateTimeUI() {
    const dur = Number.isFinite(audio.duration) ? audio.duration : (episodes[current] ? episodes[current].duration : 0);
    const seek = $('seek');
    seek.max = String(dur || 0);
    $('total').textContent = fmtTime(Math.round(dur));
    if (!dragging) {
      seek.value = String(audio.currentTime || 0);
      $('elapsed').textContent = fmtTime(audio.currentTime);
      setRange(seek, audio.currentTime, dur);
    }
    $('mobileProgress').style.width = dur ? `${Math.min(100, (audio.currentTime / dur) * 100)}%` : '0';
  }

  /* ---------------- playback ---------------- */
  function load(i) {
    current = i;
    const ep = episodes[i];
    const saved = progress[ep.file];
    pendingSeek = saved && !saved.done && saved.t > 3 ? saved.t : null;
    audio.src = ep.file;
    $('nowTitle').textContent = fullTitle(ep);
    $('seek').disabled = false;
    store.set(KEYS.last, ep.file);
    updateMediaMetadata(ep);
    updateTimeUI();
    renderStates();
  }

  function playIndex(i) {
    if (i < 0 || i >= episodes.length) return;
    if (i === current) { toggle(); return; }
    saveProgress(true);
    load(i);
    play();
  }

  function play() {
    if (current < 0) { playIndex(episodes.length - 1); return; }
    const p = audio.play();
    if (p && p.catch) p.catch((err) => { if (err.name !== 'AbortError') console.warn('Playback failed:', err); });
  }

  function toggle() {
    if (current < 0) { playIndex(episodes.length - 1); return; }
    if (audio.paused || audio.ended) play(); else audio.pause();
  }

  function skip(delta) {
    if (current < 0) return;
    const dur = Number.isFinite(audio.duration) ? audio.duration : Infinity;
    audio.currentTime = Math.max(0, Math.min(dur, (audio.currentTime || 0) + delta));
    updateTimeUI();
  }

  function saveProgress(force) {
    if (current < 0 || audio.ended) return; // 'ended' handler records finished episodes
    const ep = episodes[current];
    const now = Date.now();
    if (!force && now - lastSave < 3000) return;
    lastSave = now;
    const t = audio.currentTime || 0;
    const d = Number.isFinite(audio.duration) ? audio.duration : ep.duration;
    if (t < 1 && !(progress[ep.file] && progress[ep.file].t)) return; // nothing worth saving yet
    progress[ep.file] = { t: Math.round(t * 10) / 10, d: Math.round(d), done: false };
    store.set(KEYS.progress, progress);
    updateRowProgress(current);
  }

  audio.addEventListener('loadedmetadata', () => {
    if (pendingSeek != null && Number.isFinite(audio.duration) && pendingSeek < audio.duration - 3) {
      audio.currentTime = pendingSeek;
    }
    pendingSeek = null;
    // Trust the real file duration over the JSON value if they disagree.
    const ep = episodes[current];
    if (ep && Number.isFinite(audio.duration) && Math.abs(audio.duration - ep.duration) > 2) {
      console.info(`Duration for ${ep.file}: JSON says ${ep.duration}s, file says ${audio.duration.toFixed(1)}s`);
      rows[current].dur.textContent = fmtTime(audio.duration);
    }
    updateTimeUI();
    updatePositionState(true);
  });
  audio.addEventListener('durationchange', updateTimeUI);
  audio.addEventListener('timeupdate', () => {
    updateTimeUI();
    if (!audio.paused) saveProgress(false);
    updatePositionState(false);
  });
  audio.addEventListener('seeked', () => { updatePositionState(true); saveProgress(true); });
  audio.addEventListener('play', renderStates);
  audio.addEventListener('playing', renderStates);
  audio.addEventListener('pause', () => { saveProgress(true); renderStates(); });
  audio.addEventListener('ended', () => {
    const ep = episodes[current];
    progress[ep.file] = { t: 0, d: Math.round(audio.duration || ep.duration), done: true };
    store.set(KEYS.progress, progress);
    updateRowProgress(current);
    if (current < episodes.length - 1) playIndex(current + 1);
    else renderStates();
  });
  audio.addEventListener('error', () => {
    if (current < 0 || !audio.getAttribute('src')) return;
    console.error('Could not load audio:', episodes[current].file, audio.error);
    $('nowTitle').textContent = `Couldn't load ${fullTitle(episodes[current])}`;
    renderStates();
  });

  window.addEventListener('pagehide', () => saveProgress(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(true); });

  /* ---------------- controls ---------------- */
  $('playBtn').addEventListener('click', toggle);
  $('backBtn').addEventListener('click', () => skip(-SKIP));
  $('fwdBtn').addEventListener('click', () => skip(SKIP));
  $('bigPlay').addEventListener('click', () => {
    const latest = episodes.length - 1;
    if (latest < 0) return;
    if (current === latest) toggle(); else playIndex(latest);
  });

  const seek = $('seek');
  seek.disabled = true;
  seek.addEventListener('input', () => {
    dragging = true;
    seek.classList.add('is-dragging');
    const v = Number(seek.value);
    $('elapsed').textContent = fmtTime(v);
    setRange(seek, v, Number(seek.max));
  });
  seek.addEventListener('change', () => {
    if (current >= 0) audio.currentTime = Number(seek.value);
    dragging = false;
    seek.classList.remove('is-dragging');
    updateTimeUI();
  });

  const volume = $('volume');
  function updateVolumeUI() {
    const v = audio.muted ? 0 : audio.volume;
    volume.value = String(v);
    setRange(volume, v, 1);
    const muted = audio.muted || audio.volume === 0;
    $('muteBtn').classList.toggle('is-muted', muted);
    $('muteBtn').setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    $('muteBtn').title = muted ? 'Unmute' : 'Mute';
  }
  volume.addEventListener('input', () => {
    audio.volume = Number(volume.value);
    audio.muted = audio.volume === 0;
    store.set(KEYS.volume, audio.volume);
  });
  $('muteBtn').addEventListener('click', () => {
    if (audio.muted || audio.volume === 0) {
      audio.muted = false;
      if (audio.volume === 0) audio.volume = 0.5;
    } else {
      audio.muted = true;
    }
  });
  audio.addEventListener('volumechange', updateVolumeUI);
  {
    const v = Number(store.get(KEYS.volume, 1));
    audio.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
    updateVolumeUI();
  }

  // Keyboard: Space = play/pause, ←/→ = skip 15s.
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    const tag = t && t.tagName;
    const isText = t && (t.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' ||
      (tag === 'INPUT' && t.type !== 'range'));
    if (isText) return;

    if (e.key === ' ' || e.code === 'Space') {
      if (tag === 'BUTTON' || tag === 'A') return; // let the focused control handle it natively
      e.preventDefault();
      toggle();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (tag === 'INPUT') return; // sliders keep their own arrow-key behaviour
      e.preventDefault();
      skip(e.key === 'ArrowLeft' ? -SKIP : SKIP);
    }
  });

  /* ---------------- Media Session (lock screen / headphones) ---------------- */
  function updateMediaMetadata(ep) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const art = new URL(show.cover || 'cover.jpg', location.href).href;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: fullTitle(ep),
        artist: show.author || show.title || '',
        album: show.title || '',
        artwork: [
          { src: art, sizes: '512x512', type: 'image/jpeg' },
          { src: art, sizes: '1400x1400', type: 'image/jpeg' },
        ],
      });
    } catch (_) {}
  }

  function updatePositionState(force) {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    const now = Date.now();
    if (!force && now - lastPositionState < 1000) return;
    lastPositionState = now;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate || 1,
        position: Math.min(audio.currentTime || 0, audio.duration),
      });
    } catch (_) {}
  }

  if ('mediaSession' in navigator) {
    const handlers = {
      play: () => play(),
      pause: () => audio.pause(),
      seekbackward: (d) => skip(-((d && d.seekOffset) || SKIP)),
      seekforward: (d) => skip((d && d.seekOffset) || SKIP),
      seekto: (d) => {
        if (current < 0 || !d || d.seekTime == null) return;
        if (d.fastSeek && typeof audio.fastSeek === 'function') audio.fastSeek(d.seekTime);
        else audio.currentTime = d.seekTime;
      },
      previoustrack: () => {
        if (current > 0 && audio.currentTime < 5) playIndex(current - 1);
        else if (current >= 0) audio.currentTime = 0;
      },
      nexttrack: () => { if (current >= 0 && current < episodes.length - 1) playIndex(current + 1); },
      stop: () => { audio.pause(); },
    };
    Object.entries(handlers).forEach(([action, fn]) => {
      try { navigator.mediaSession.setActionHandler(action, fn); } catch (_) { /* unsupported action */ }
    });
  }

  /* ---------------- header colour from cover art ---------------- */
  function applyCoverColor() {
    const img = $('heroCover');
    const run = () => {
      try {
        const size = 48;
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const sat = max ? (max - min) / max : 0;
          if (max < 30 || (max > 235 && sat < 0.1)) continue; // skip near-black and white (text)
          const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5);
          const bk = buckets.get(key) || { n: 0, w: 0, r: 0, g: 0, b: 0 };
          const w = 0.2 + sat;
          bk.n++; bk.w += w; bk.r += r * w; bk.g += g * w; bk.b += b * w;
          buckets.set(key, bk);
        }
        let best = null;
        buckets.forEach((bk) => { if (!best || bk.w > best.w) best = bk; });
        if (!best) return;
        let [r, g, b] = [best.r / best.w, best.g / best.w, best.b / best.w];
        // Keep it dark enough for white text.
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const k = lum > 90 ? 90 / lum : 1;
        [r, g, b] = [r, g, b].map((v) => Math.round(v * k));
        document.documentElement.style.setProperty('--hero', `rgb(${r}, ${g}, ${b})`);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', `rgb(${r}, ${g}, ${b})`); // tints the phone's address bar
      } catch (err) {
        // Canvas can be tainted when opened from file:// — keep the default green gradient.
      }
    };
    if (img.complete && img.naturalWidth) run();
    else img.addEventListener('load', run, { once: true });
  }

  /* ---------------- boot ---------------- */
  async function init() {
    applyCoverColor();
    let data;
    try {
      const res = await fetch('episodes.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (err) {
      console.error('Failed to load episodes.json', err);
      $('loadError').hidden = false;
      return;
    }
    show = data.show || {};
    episodes = (Array.isArray(data) ? data : data.episodes || [])
      .filter((ep) => ep && ep.file)
      .map((ep) => ({ ...ep, number: Number(ep.number), duration: Number(ep.duration) || 0 }))
      .sort((a, b) => a.number - b.number);

    renderShow();
    renderList();

    // Reopen the last episode (paused) so the player picks up where the listener left off.
    const last = store.get(KEYS.last, null);
    const idx = episodes.findIndex((ep) => ep.file === last);
    if (idx >= 0) load(idx);
    renderStates();
  }

  init();
})();
