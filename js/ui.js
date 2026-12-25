/* Briques d'interface partagées */
'use strict';
const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useSyncExternalStore } = React;
const html = htm.bind((t, p, ...c) => { if (typeof t === 'string' && p && p.class != null) { const { class: k, ...r } = p; p = { ...r, className: k }; } return React.createElement(t, p, ...c); });
const cx = (...a) => a.filter(Boolean).join(' ');

/* ----- Langue et formats ----- */
const lang = () => Store.prefs.lang === 'en' ? 'en' : 'fr';
const L = (fr, en) => lang() === 'en' ? en : fr;
const plur = (n, fr1, frN, en1, enN) => { const one = lang() === 'fr' ? Math.abs(n) < 2 : n === 1; return `${fmt(n)} ${lang() === 'fr' ? (one ? fr1 : frN) : (one ? en1 : enN)}`; };
const word = (n, a, b, c, d) => lang() === 'fr' ? (Math.abs(n) < 2 ? a : b) : (n === 1 ? c : d); // l'accord seul, sans le nombre
const W = { games: n => word(n, 'partie', 'parties', 'game', 'games'), rounds: n => word(n, 'manche', 'manches', 'round', 'rounds'), wins: n => word(n, 'victoire', 'victoires', 'win', 'wins'), losses: n => word(n, 'défaite', 'défaites', 'loss', 'losses'), draws: n => word(n, 'nul', 'nuls', 'draw', 'draws') };
const _nf = {};
const fmt = (v, d = 3) => v == null ? '–' : (_nf[lang() + d] || (_nf[lang() + d] = new Intl.NumberFormat(lang() === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: d }))).format(v).replace('-', '−');
const signed = v => v == null ? '–' : v > 0 ? '+' + fmt(v) : fmt(v);
const pc = v => v == null ? '–' : fmt(Math.round(v * 100)) + (lang() === 'fr' ? ' %' : '%');
const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, z = x => String(x).padStart(2, '0'); return h ? `${h}:${z(m)}:${z(s % 60)}` : `${m}:${z(s % 60)}`; };
const dur = ms => { const m = Math.round(ms / 60000); return m < 1 ? '< 1 min' : m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const loc = () => lang() === 'fr' ? 'fr-FR' : 'en-GB';
function dateStr(t, long) {
  const d = new Date(t), p = Store.prefs.date, z = x => String(x).padStart(2, '0');
  if (p === 'iso') return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  if (p === 'dmy') return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()}`;
  const days = Math.round((periodStart('day') - periodStart('day', t)) / 864e5);
  if (!long && days === 0) return L("Aujourd’hui", 'Today');
  if (!long && days === 1) return L('Hier', 'Yesterday');
  return d.toLocaleDateString(loc(), { day: 'numeric', month: long ? 'long' : 'short', ...(d.getFullYear() !== new Date().getFullYear() || long ? { year: 'numeric' } : {}) });
}
const timeStr = t => new Date(t).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });

/* ----- Couleurs ----- */
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const inkOn = h => { const l = lum(hexOk(h)); return (l + .05) / .0533 > 1.05 / (l + .05) ? '#0B0B0D' : '#FFFFFF'; };
// Une couleur trop proche du fond est éclaircie ou foncée selon le thème, pour rester visible dans les graphiques.
const mark = c => { c = hexOk(c, ''); if (!c) return 'var(--ink)'; const l = lum(c); return l < .045 ? `light-dark(${c}, color-mix(in oklab, ${c} 45%, white))` : l > .62 ? `light-dark(color-mix(in oklab, ${c} 62%, black), ${c})` : c; };
const paint = c => ({ background: hexOk(c), color: inkOn(c) });

/* ----- Store dans React ----- */
const useStore = () => useSyncExternalStore(Store.sub, () => Store.ver);
const players = () => Store.list('players');
const activePlayers = () => players().filter(p => !p.archived).sort((a, b) => (b.fav - a.fav) || a.name.localeCompare(b.name));
// Profil à jour si le joueur existe encore, sinon l'instantané gardé dans la partie.
const who = (m, id) => Store.get('players', id) || (m && m.players.find(p => p.id === id)) || { id, name: L('Joueur supprimé', 'Deleted player'), color: '#64748B' };
// Deux homonymes ? On ajoute un repère pour les distinguer.
function pname(p) { const same = players().filter(q => q.name.trim().toLowerCase() === p.name.trim().toLowerCase()); if (same.length < 2) return p.name; const i = same.sort((a, b) => a.createdAt - b.createdAt).findIndex(q => q.id === p.id); return i < 1 ? p.name : `${p.name} (${i + 1})`; }
const unitView = (m, u) => u.team ? { id: u.id, name: u.team.name, color: u.team.color, team: true, members: u.members.map(i => who(m, i)) } : (p => ({ ...p, id: u.id, name: pname(p) }))(who(m, u.id));
const games = () => { const own = Store.list('games'), ids = new Set(Store.maps.games.keys()); return [...own, ...PRESETS.filter(p => !ids.has(p.id))]; };
const gameById = id => id ? Store.get('games', id) || PRESETS.find(p => p.id === id && !Store.maps.games.has(id)) || null : null;
const matches = () => Store.list('matches');
const liveMatches = () => matches().filter(m => m.status === 'live' && !m.archived).sort((a, b) => (b.lastAct || b.startedAt) - (a.lastAct || a.startedAt));
const doneMatches = () => matches().filter(isDone).sort((a, b) => byEnd(b, a));
const gname = m => { const g = gameById(m.gameId); return g ? g.name : m.game.name; };

/* ----- Navigation par ancre : le bouton retour du téléphone fonctionne ----- */
const readRoute = () => { const h = location.hash.slice(1); const [a, ...r] = h.split('-'); return { name: a || 'accueil', id: r.join('-') }; };
// Remplace l'entrée d'historique. replaceState d'abord, sinon simple changement d'ancre si le cadre le refuse.
function swapHash(h, tell) {
  try { history.replaceState(history.state, '', location.href.split('#')[0] + h); } catch { /* cadre restreint */ }
  if (location.hash !== h) { location.hash = h; return; }
  if (tell) { window._navs = (window._navs || 0) - 1; window.dispatchEvent(new Event('hashchange')); }
}
const go = (name, id, replace) => { const h = '#' + name + (id ? '-' + id : ''); if (location.hash === h) return; if (replace) swapHash(h, true); else location.hash = h; };
const back = to => { if (history.length > 1 && window._navs > 0) { window._navs -= 2; history.back(); } else go(to || 'accueil', null, true); };

/* ----- Retours sonores, haptiques ----- */
let _ac = null;
function beep(notes, type = 'triangle', vol = .08) {
  if (!Store.prefs.sound) return;
  try {
    _ac = _ac || new (window.AudioContext || window.webkitAudioContext)(); if (_ac.state === 'suspended') _ac.resume();
    let t = _ac.currentTime + .01;
    notes.forEach(([f, d]) => { const o = _ac.createOscillator(), g = _ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0008, t + d); o.connect(g).connect(_ac.destination); o.start(t); o.stop(t + d + .02); t += d * .72; });
  } catch { /* son indisponible */ }
}
const SND = { ok: () => beep([[523, .09], [784, .16]]), win: () => beep([[523, .14], [659, .14], [784, .14], [1047, .5]]), end: () => beep([[880, .18], [880, .18], [880, .4]], 'square', .04), undo: () => beep([[440, .08], [330, .12]]), tick: () => beep([[700, .04]], 'sine', .05) };
const buzz = (p = 8) => { if (Store.prefs.haptic && navigator.vibrate) { try { navigator.vibrate(p); } catch { /* rien */ } } };
const calm = () => !Store.prefs.motion || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

/* ----- Petits composants ----- */
const Icon = ({ n, s = 20, class: k }) => html`<svg class=${cx('ic', k)} width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONS[n] || ICONS.dices }}></svg>`;
const Btn = ({ i, kind, class: k, children, ...p }) => html`<button type="button" class=${cx('btn', kind, !children && 'sq', k)} ...${p}>${i && html`<${Icon} n=${i} />`}${children && html`<span>${children}</span>`}</button>`;
const initials = n => { const w = String(n).trim().split(/\s+/); return ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase(); };
function Avatar({ p, s = 40 }) {
  const st = { width: s, height: s, fontSize: s * (p.emoji ? .54 : .4), ...paint(p.color || '#64748B') };
  return html`<span class=${cx('av', p.team && 'team')} style=${st} aria-hidden="true">${p.photo ? html`<img src=${p.photo} alt="" />` : p.team ? html`<${Icon} n="users" s=${s * .5} />` : p.emoji || initials(p.name)}</span>`;
}
const Stack = ({ list, s = 28, max = 6 }) => html`<span class="stack-av">${list.slice(0, max).map(p => html`<${Avatar} key=${p.id} p=${p} s=${s} />`)}${list.length > max && html`<span class="more">+${list.length - max}</span>`}</span>`;
const gcol = g => Art.of(g)[0];
const GameTile = ({ g, s = 44 }) => { const [c, a] = Art.of(g); return html`<span class="gt" style=${{ width: s, height: s, borderRadius: s * .24, background: c }} aria-hidden="true"><svg viewBox="8 54 104 104" width=${s} height=${s} dangerouslySetInnerHTML=${{ __html: a }}></svg></span>`; };
const Cover = ({ g, children }) => { const [c, a] = Art.of(g); return html`<span class="cover" style=${{ background: c, color: inkOn(c) }}><svg viewBox="0 0 120 160" preserveAspectRatio="xMidYMax slice" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: a }}></svg><b>${g.name}</b>${children}</span>`; };
const favGames = () => games().filter(g => g.fav && !g.archived).sort((a, b) => a.name.localeCompare(b.name));
const toggleFav = g => { buzz(8); Store.put('games', { ...g, fav: !g.fav }); };
// Boîte de jeu : toucher la boîte l'ouvre, toucher l'étoile l'ajoute aux favoris.
const GameBox = ({ g, onOpen, star = true, n }) => html`<div class="gbox"><button type="button" class="gopen" onClick=${onOpen}><${Cover} g=${g}>${n ? html`<em class="num">${n}×</em>` : ''}<//></button>${star && html`<button type="button" class="star" style=${{ color: inkOn(gcol(g)) }} aria-pressed=${!!g.fav} aria-label=${(g.fav ? L('Retirer des favoris : ', 'Remove from favourites: ') : L('Ajouter aux favoris : ', 'Add to favourites: ')) + g.name} onClick=${() => { toggleFav(g); if (!g.fav) toast(L(`${g.name} ajouté aux favoris`, `${g.name} added to favourites`)); }}><${Icon} n="star" s=${20} /></button>`}</div>`;
// Tours : hauteur proportionnelle à la valeur, une par joueur.
const Towers = ({ rows }) => { const mx = Math.max(1, ...rows.map(r => r.v)); return html`<div class="towers">${rows.map(r => html`<div key=${r.id}><${Avatar} p=${r.p} s=${44} /><i style=${{ height: 34 + r.v / mx * 118, ...paint(r.p.color) }}><b class="num">${r.v}</b></i><span>${r.name}</span><small class="num">${r.t}</small></div>`)}</div>`; };
// Grande lettre, emoji ou photo : le portrait d'un joueur sur sa carte.
const Glyph = ({ p }) => html`<span class=${cx('glyph', p.photo && 'pic', p.emoji && 'emo')} aria-hidden="true">${p.photo ? html`<img src=${p.photo} alt="" />` : p.emoji || initials(p.name)[0]}</span>`;
const Seg = ({ v, on, opts, label }) => html`<div class="seg" role="radiogroup" aria-label=${label}>${opts.map(([k, t]) => html`<button type="button" key=${k} role="radio" aria-checked=${v === k} onClick=${() => on(k)}>${t}</button>`)}</div>`;
const Switch = ({ v, on, label, hint }) => html`<label class="sw"><span><b>${label}</b>${hint && html`<small>${hint}</small>`}</span><input type="checkbox" role="switch" checked=${!!v} onChange=${e => on(e.target.checked)} /></label>`;
const Pick = ({ id, v, on, opts, label, hint }) => html`<label class="fld" htmlFor=${id}><span>${label}</span><select id=${id} value=${v} onChange=${e => on(e.target.value)}>${opts.map(([k, t]) => html`<option key=${k} value=${k}>${t}</option>`)}</select>${hint && html`<small>${hint}</small>`}</label>`;
const Txt = ({ id, label, v, on, hint, area, ...p }) => html`<label class="fld" htmlFor=${id}>${label && html`<span>${label}</span>`}${area ? html`<textarea id=${id} rows="3" value=${v} onChange=${e => on(e.target.value)} ...${p}></textarea>` : html`<input id=${id} type="text" autoComplete="off" value=${v} onChange=${e => on(e.target.value)} ...${p} />`}${hint && html`<small>${hint}</small>`}</label>`;
// Champ nombre : garde le texte tapé, ne renvoie que des valeurs valides.
function Num({ id, label, v, on, hint, neg, dec, ph, min, ...p }) {
  const [t, set] = useState(v == null ? '' : String(v));
  useEffect(() => { if (calc(t).value !== v) set(v == null ? '' : String(v)); }, [v]);
  const c = calc(t), bad = t !== '' && (c.error || (min != null && c.value < min) || (!neg && c.value < 0) || (!dec && c.value != null && c.value % 1 !== 0));
  return html`<label class=${cx('fld', bad && 'bad')} htmlFor=${id}>${label && html`<span>${label}</span>`}<input id=${id} type="text" inputMode=${neg ? 'text' : dec ? 'decimal' : 'numeric'} autoComplete="off" placeholder=${ph} value=${t} onChange=${e => { const x = e.target.value; set(x); const k = calc(x); if (x === '') on(null); else if (!k.error && k.value != null && !(min != null && k.value < min) && (neg || k.value >= 0) && (dec || k.value % 1 === 0)) on(k.value); }} ...${p} />${bad ? html`<small class="err">${L('Nombre non valide', 'Invalid number')}</small>` : hint && html`<small>${hint}</small>`}</label>`;
}
const Empty = ({ i, title, children }) => html`<div class="empty"><${Icon} n=${i} s=${34} /><h3>${title}</h3>${children}</div>`;
const Section = ({ title, act, children, class: k }) => html`<section class=${cx('sec', k)}><header><h2>${title}</h2>${act}</header>${children}</section>`;
const Stat = ({ v, l, sub }) => html`<div class="stat"><b class="num">${v}</b><span>${l}</span>${sub && html`<small>${sub}</small>`}</div>`;
const Row = ({ onClick, left, title, sub, right, chev = true, ...p }) => html`<button type="button" class="row" onClick=${onClick} ...${p}>${left}<span class="grow"><b>${title}</b>${sub && html`<small>${sub}</small>`}</span>${right}${chev && html`<${Icon} n="chevron-right" s=${18} class="mute" />`}</button>`;
const ColorPick = ({ v, on, id }) => html`<div class="colors" role="radiogroup" aria-label=${L('Couleur', 'Colour')}>${COLORS.map((c, i) => html`<button type="button" key=${c} role="radio" aria-checked=${v.toUpperCase() === c} aria-label=${L('Couleur ', 'Colour ') + (i + 1)} style=${paint(c)} onClick=${() => on(c)}>${v.toUpperCase() === c && html`<${Icon} n="check" s=${18} />`}</button>`)}<label class="custom" style=${COLORS.includes(v.toUpperCase()) ? null : paint(v)} title=${L('Couleur personnalisée', 'Custom colour')}><${Icon} n="plus" s=${18} /><input id=${id} type="color" aria-label=${L('Couleur personnalisée', 'Custom colour')} value=${v} onChange=${e => on(e.target.value.toUpperCase())} /></label></div>`;

/* ----- Panneau (bas d'écran sur mobile, centré sinon) ----- */
let _locks = 0;
function Sheet({ title, onClose, children, foot, full, class: k, head }) {
  const ref = useRef(), from = useRef(document.activeElement), cb = useRef(onClose); cb.current = onClose;
  useEffect(() => {
    _locks++; document.documentElement.classList.add('locked');
    const el = ref.current; if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const key = e => {
      const all = document.querySelectorAll('.sheet'); if (all[all.length - 1] !== el) return;
      if (e.key === 'Escape') { e.preventDefault(); cb.current(); }
      if (e.key === 'Tab') { const f = [...el.querySelectorAll('button,input,select,textarea,a[href],summary')].filter(x => !x.disabled && x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && (document.activeElement === a || document.activeElement === el)) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (!--_locks) document.documentElement.classList.remove('locked'); const f = from.current; if (f && f.focus && document.contains(f)) f.focus({ preventScroll: true }); };
  }, []);
  return ReactDOM.createPortal(html`<div class="veil" onPointerDown=${e => { if (e.target === e.currentTarget) cb.current(); }}>
    <div class=${cx('sheet', full && 'full', k)} role="dialog" aria-modal="true" aria-label=${title} tabIndex="-1" ref=${ref}>
      <header class="sh-head"><h2>${title}</h2>${head}<${Btn} i="x" kind="ghost" aria-label=${L('Fermer', 'Close')} onClick=${onClose} /></header>
      <div class="sh-body">${children}</div>${foot && html`<footer class="sh-foot">${foot}</footer>`}
    </div></div>`, document.body);
}
/* ----- Messages et confirmations globales ----- */
const Bus = { f: {}, on(k, f) { this.f[k] = f; }, emit(k, v) { this.f[k] && this.f[k](v); } };
const toast = (text, act, kind) => Bus.emit('toast', { id: uid(), text, act, kind });
const ask = o => new Promise(res => Bus.emit('ask', { ...o, res }));
function Overlays() {
  const [t, setT] = useState(null), [q, setQ] = useState(null);
  Bus.on('toast', setT); Bus.on('ask', setQ);
  useEffect(() => { if (!t) return; const h = setTimeout(() => setT(null), t.act ? 6500 : 3200); return () => clearTimeout(h); }, [t]);
  const end = v => { const r = q.res; setQ(null); r(v); };
  return html`<${React.Fragment}>
    <div class="toasts" aria-live="polite">${t && html`<div key=${t.id} class=${cx('toast', t.kind)}><span>${t.text}</span>${t.act && html`<button type="button" onClick=${() => { t.act[1](); setT(null); }}>${t.act[0]}</button>`}</div>`}</div>
    ${q && html`<${Sheet} title=${q.title} class="ask" onClose=${() => end(false)} foot=${html`<${Btn} onClick=${() => end(false)}>${L('Annuler', 'Cancel')}<//><${Btn} kind=${q.danger ? 'danger' : 'pri'} onClick=${() => end(true)}>${q.ok}<//>`}><p>${q.body}</p><//>`}
  <//>`;
}

/* ----- Animations ----- */
function Roll({ v, f = fmt }) { // chiffres qui défilent jusqu'à la nouvelle valeur
  const [x, set] = useState(v), cur = useRef(v);
  useEffect(() => {
    const a = cur.current, b = v; if (a === b) return;
    if (calm() || !Number.isFinite(a) || !Number.isFinite(b)) { cur.current = b; set(b); return; }
    let h; const t0 = performance.now(), d = 380, intg = a % 1 === 0 && b % 1 === 0;
    const step = t => { const k = Math.min(1, (t - t0) / d), e = 1 - (1 - k) ** 3, y = k === 1 ? b : intg ? Math.round(a + (b - a) * e) : fix(a + (b - a) * e); cur.current = y; set(y); if (k < 1) h = requestAnimationFrame(step); };
    h = requestAnimationFrame(step); return () => cancelAnimationFrame(h);
  }, [v]);
  return f(x);
}
function useFlip(dep) { // les lignes glissent vers leur nouvelle place
  const ref = useRef(), pos = useRef({});
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return; const next = {};
    [...el.children].forEach(c => {
      const k = c.dataset.k; if (!k) return; const y = c.offsetTop, x = c.offsetLeft, o = pos.current[k]; next[k] = [x, y];
      if (o && (o[0] !== x || o[1] !== y) && !calm() && c.animate) c.animate([{ transform: `translate(${o[0] - x}px,${o[1] - y}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
    pos.current = next;
  }, [dep]);
  return ref;
}
function useHold(fn) { // appui simple, ou répétition si maintenu
  const t = useRef(0), held = useRef(false), f = useRef(fn); f.current = fn;
  const stop = () => { clearTimeout(t.current); clearInterval(t.current); };
  useEffect(() => stop, []);
  return {
    onPointerDown: e => { if (e.button) return; e.preventDefault(); held.current = false; stop(); t.current = setTimeout(() => { held.current = true; f.current(); t.current = setInterval(() => f.current(), 120); }, 480); },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop, onContextMenu: e => e.preventDefault(),
    onClick: () => { stop(); if (held.current) { held.current = false; return; } f.current(); }
  };
}
const Tap = ({ on, children, ...p }) => html`<button type="button" ...${p} ...${useHold(on)}>${children}</button>`;
function useNow(active, ms = 1000) { const [, s] = useState(0); useEffect(() => { if (!active) return; const h = setInterval(() => s(x => x + 1), ms); return () => clearInterval(h); }, [active, ms]); return Date.now(); }
function useWidth() { const ref = useRef(), [w, set] = useState(0); useLayoutEffect(() => { const el = ref.current; if (!el) return; set(el.clientWidth); const ro = new ResizeObserver(() => set(el.clientWidth)); ro.observe(el); return () => ro.disconnect(); }, []); return [ref, w]; }

/* ----- Graphiques ----- */
function ticks(lo, hi, n = 4) {
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw), a = Math.floor(lo / st) * st, out = [];
  for (let v = a; v < hi + st * .999; v += st) out.push(fix(v));
  return out;
}
// series : [{id, name, color, pts:[nombre|null]}] ; xl(i) = étiquette d'abscisse
function LineChart({ series, xl, h = 240, invert, f = fmt, integer, label, line }) {
  const [ref, w] = useWidth(), [off, setOff] = useState({}), [at, setAt] = useState(null);
  const vis = series.filter(s => !off[s.id]), n = Math.max(0, ...series.map(s => s.pts.length)), vals = vis.flatMap(s => s.pts).filter(v => v != null);
  if (line != null) vals.push(line);
  let tk = vals.length ? ticks(Math.min(...vals), Math.max(...vals)) : [0, 1];
  if (integer && vals.length) { const a = Math.min(...vals), b = Math.max(...vals), st = Math.max(1, Math.ceil((b - a) / 5)); tk = []; for (let v = a; v <= b; v += st) tk.push(v); if (tk.length < 2) tk.push(tk[0] + 1); }
  const lo = tk[0], hi = tk[tk.length - 1], few = vis.length <= 8;
  const nameW = few ? Math.min(92, Math.max(24, ...vis.map(s => s.name.length * 7.4 + 14))) : 8, tw = Math.max(...tk.map(v => f(v).length)) * 7.5 + 10;
  const x0 = tw, x1 = Math.max(x0 + 40, w - nameW), y0 = 12, y1 = h - 26;
  const X = i => n < 2 ? (x0 + x1) / 2 : x0 + (x1 - x0) * i / (n - 1), Y = v => { const k = (v - lo) / (hi - lo || 1); return invert ? y0 + (y1 - y0) * k : y1 - (y1 - y0) * k; };
  // étiquettes de fin, écartées pour ne pas se chevaucher
  const ends = vis.map(s => { let i = s.pts.length - 1; while (i >= 0 && s.pts[i] == null) i--; return i < 0 ? null : { s, i, y: Y(s.pts[i]), ly: Y(s.pts[i]) }; }).filter(Boolean).sort((a, b) => a.y - b.y);
  if (few) { for (let i = 1; i < ends.length; i++) ends[i].ly = Math.max(ends[i].ly, ends[i - 1].ly + 15); const ex = ends.length ? ends[ends.length - 1].ly - (h - 6) : 0; if (ex > 0) for (let i = ends.length - 1, lim = h - 6; i >= 0; i--) { ends[i].ly = Math.min(ends[i].ly, lim); lim = ends[i].ly - 15; } }
  const move = e => { const b = e.currentTarget.getBoundingClientRect(), px = e.clientX - b.left; setAt(Math.max(0, Math.min(n - 1, Math.round((px - x0) / ((x1 - x0) / Math.max(1, n - 1)))))); };
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((x1 - x0) / 46))));
  return html`<div class="chart" ref=${ref}>
    ${w > 0 && html`<svg width=${w} height=${h} role="img" aria-label=${label} tabIndex="0" onPointerMove=${move} onPointerDown=${move} onPointerLeave=${e => e.pointerType === 'mouse' && setAt(null)} onKeyDown=${e => { if (e.key === 'ArrowRight') { e.preventDefault(); setAt(a => Math.min(n - 1, (a == null ? -1 : a) + 1)); } if (e.key === 'ArrowLeft') { e.preventDefault(); setAt(a => Math.max(0, (a == null ? n : a) - 1)); } }}>
      ${tk.map(v => html`<g key=${v}><line x1=${x0} x2=${x1} y1=${Y(v)} y2=${Y(v)} class=${v === 0 && lo < 0 ? 'zero' : 'grid'} /><text x=${x0 - 8} y=${Y(v) + 4} textAnchor="end">${f(v)}</text></g>`)}
      ${line != null && html`<line x1=${x0} x2=${x1} y1=${Y(line)} y2=${Y(line)} class="goal" />`}
      ${Array.from({ length: n }, (_, i) => i % every === 0 && html`<text key=${i} x=${X(i)} y=${h - 6} textAnchor="middle">${xl(i)}</text>`)}
      ${at != null && at < n && html`<line x1=${X(at)} x2=${X(at)} y1=${y0} y2=${y1} class="cross" />`}
      ${vis.map(s => { let d = '', pen = false; s.pts.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; }); return html`<path key=${s.id} d=${d} style=${{ stroke: mark(s.color) }} class="ln" />`; })}
      ${ends.map(e => html`<g key=${e.s.id}><circle cx=${X(e.i)} cy=${e.y} r="4.5" style=${{ fill: mark(e.s.color) }} class="dot" />${few && html`<text x=${X(e.i) + 9} y=${e.ly + 4} class="nm">${e.s.name.length > 11 ? e.s.name.slice(0, 10) + '…' : e.s.name}</text>`}</g>`)}
      ${at != null && vis.map(s => s.pts[at] != null && html`<circle key=${'c' + s.id} cx=${X(at)} cy=${Y(s.pts[at])} r="5" style=${{ fill: mark(s.color) }} class="dot" />`)}
    </svg>`}
    <div class="legend">${series.map(s => html`<button type="button" key=${s.id} aria-pressed=${!off[s.id]} onClick=${() => setOff(o => ({ ...o, [s.id]: !o[s.id] }))}><i style=${{ background: mark(s.color) }}></i>${s.name}${at != null && !off[s.id] && html`<b class="num">${s.pts[at] == null ? '–' : f(s.pts[at])}</b>`}</button>`)}</div>
    <p class="hint">${at != null ? xl(at, true) : L('Touche le graphique pour lire les valeurs, un nom pour le masquer.', 'Tap the chart to read values, a name to hide it.')}</p>
  </div>`;
}
// Barres horizontales, gérant les valeurs négatives
function Bars({ rows, f = fmt, max }) {
  const lo = Math.min(0, ...rows.map(r => r.v || 0)), hi = Math.max(max || 0, 0, ...rows.map(r => r.v || 0)), sp = hi - lo || 1, z = -lo / sp * 100;
  return html`<div class="bars">${rows.map(r => html`<div key=${r.id} class="bar"><span class="bl">${r.p && html`<${Avatar} p=${r.p} s=${24} />`}<span>${r.name}</span></span><span class="bt"><i style=${{ left: (r.v < 0 ? z - (-r.v / sp * 100) : z) + '%', width: Math.max(r.v ? .8 : 0, Math.abs(r.v || 0) / sp * 100) + '%', background: mark(r.color) }}></i>${lo < 0 && html`<u style=${{ left: z + '%' }}></u>`}</span><b class="num">${r.t != null ? r.t : f(r.v)}</b></div>`)}</div>`;
}
const Columns = ({ data, label }) => { const mx = Math.max(1, ...data.map(d => d.n)); return html`<div class="cols" role="img" aria-label=${label}>${data.map((d, i) => html`<div key=${i} title=${`${d.l} : ${d.n}`}><b class="num">${d.n || ''}</b><i style=${{ height: d.n / mx * 100 + '%' }}></i><span>${d.l}</span></div>`)}</div>`; };

/* ----- Fichiers : enregistrement via la plateforme, sinon lien, sinon copie ----- */
const Files = { api: null, state: 'none' };
async function initFiles() { if (window.claude && window.claude.use) { try { Files.api = await window.claude.use('downloads'); Files.state = Files.api ? 'api' : 'none'; } catch { /* rien */ } } else Files.state = 'link'; Store.emit(); }
async function saveFile(filename, data) {
  if (Files.state === 'api') {
    try { await Files.api.save({ filename, data }); toast(L('Fichier prêt', 'File ready')); return true; } catch (e) {
      const c = e && e.code; if (c === 'declined') return false;
      if (typeof data === 'string' && await copyText(data, true)) { toast(L('Enregistrement refusé ici : contenu copié à la place', 'Saving is blocked here: content copied instead')); return true; }
      toast(L('Impossible d’enregistrer ici. Ouvre l’appli dans un navigateur.', 'Can’t save here. Open the app in a browser.'), null, 'bad'); return false;
    }
  }
  if (Files.state === 'link') { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])), a = document.createElement('a'); a.href = u; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); return true; }
  if (typeof data === 'string') return copyText(data);
  toast(L('Enregistrement indisponible dans cette vue.', 'Saving is unavailable in this view.'), null, 'bad'); return false;
}
async function copyText(t, quiet) {
  let ok = false;
  try { await navigator.clipboard.writeText(t); ok = true; } catch { try { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); ok = document.execCommand('copy'); a.remove(); } catch { /* rien */ } }
  if (!quiet) toast(ok ? L('Copié', 'Copied') : L('Copie refusée par le navigateur', 'Copy blocked by the browser'), null, ok ? '' : 'bad');
  return ok;
}
const csvCell = v => { let s = v == null ? '' : typeof v === 'number' ? (lang() === 'fr' ? String(v).replace('.', ',') : String(v)) : String(v); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCSV = rows => '\ufeff' + rows.map(r => r.map(csvCell).join(';')).join('\r\n');
const slug = s => s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'partie';
const isoDay = (t = Date.now()) => { const d = new Date(t), z = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
