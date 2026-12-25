/* ScoringEngine — moteur de calcul pur, sans aucune dépendance à l'interface.
   Tout (totaux, classements, vainqueurs) est dérivé des manches : rien n'est stocké en double. */
'use strict';
const SCHEMA = 1;
const LIMIT = 999999999;
const SCALE = 1000; // 3 décimales, additions en entiers : 0,1 + 0,2 = 0,3

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fix = v => { const n = Math.round(v * SCALE) / SCALE; return Object.is(n, -0) ? 0 : n; };
const plus = (a, b) => fix((Math.round(a * SCALE) + Math.round(b * SCALE)) / SCALE);
const isNum = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= LIMIT;

const RULES0 = {
  kind: 'points',            // points (par manche) | counter (compteur) | result (vainqueur / classement)
  win: 'high',               // high | low | target | rounds | last | manual
  dir: 'high',               // sens du score quand win ne le dit pas
  target: null, roundsTarget: 3, start: 0,
  end: { type: 'manual', value: null }, // manual | rounds | over | under | last | timer
  finishRound: true,
  elim: { on: false, dir: 'over', value: 100 },
  sign: 'both',              // both | pos | neg
  decimals: false,
  tie: 'share',              // share | draw | best | last | wins
  cats: [],                  // [{id, name, sign: 1 | -1}]
  chips: [-10, -5, -1, 1, 5, 10], step: 1,
  teams: false, rotating: false,
  sum: null                  // total attendu par manche (contrôle non bloquant)
};
const mkRules = r => ({ ...RULES0, ...r, end: { ...RULES0.end, ...(r && r.end) }, elim: { ...RULES0.elim, ...(r && r.elim) } });
const dirOf = r => r.win === 'low' ? 'low' : r.win === 'high' ? 'high' : (r.dir || 'high');

/* ---------- Calculatrice : analyseur récursif, jamais d'eval ---------- */
// Renvoie {value, error, open}. value null = champ vide. open = expression en cours ("12 +").
function calc(text) {
  const s = String(text == null ? '' : text).replace(/[\s\u00a0\u202f]/g, '').replace(/[−–]/g, '-').replace(/[×x]/gi, '*').replace(/,/g, '.');
  if (!s) return { value: null, error: false, open: false };
  if (s.length > 200 || !/^[\d.+\-*()]+$/.test(s)) return { value: null, error: true, open: false };
  let i = 0, open = false;
  const END = {};
  const factor = () => {
    if (i >= s.length) { open = true; throw END; }
    if (s[i] === '-') { i++; return -factor(); }
    if (s[i] === '+') { i++; return factor(); }
    if (s[i] === '(') { i++; const v = expr(); if (s[i] === ')') i++; else if (i >= s.length) open = true; else throw new Error(); return v; }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw new Error();
    i += m[0].length;
    return Number(m[0]);
  };
  const term = () => { let v = factor(); while (s[i] === '*') { i++; try { v *= factor(); } catch (e) { if (e !== END) throw e; return v; } } return v; };
  const expr = () => {
    let v = term();
    while (s[i] === '+' || s[i] === '-') { const op = s[i++]; try { const t = term(); v = plus(v, op === '+' ? t : -t); } catch (e) { if (e !== END) throw e; return v; } }
    return v;
  };
  try {
    const v = expr();
    if (i < s.length) return { value: null, error: true, open: false };
    const f = fix(v);
    return isNum(f) ? { value: f, error: false, open } : { value: null, error: true, open: false };
  } catch (e) {
    return e === END ? { value: null, error: false, open: true } : { value: null, error: true, open: false };
  }
}
const isExpr = s => /[\d)]\s*[+\-−*×(]/.test(String(s || ''));

/* ---------- Lecture d'une partie ---------- */
// Une « unité » est ce qui est classé : un joueur, ou une équipe fixe.
function unitsOf(m) {
  if (m.teams && m.teams.length && !m.rules.rotating) return m.teams.map(t => ({ id: t.id, team: t, members: t.members, from: 0 }));
  return m.players.map(p => ({ id: p.id, player: p, members: [p.id], from: p.from || 0 }));
}
// Cellules à saisir pour une manche : les unités, ou les équipes de cette manche si elles tournent.
function cellsOf(m, round) {
  if (m.rules.rotating) return ((round && round.teams) || m.teams || []).map(t => ({ id: t.id, team: t, members: t.members }));
  return unitsOf(m);
}
function entryValue(entry, rules) {
  if (!entry) return null;
  if (entry.c) {
    let any = false, v = 0;
    for (const k of Object.keys(entry.c)) {
      const n = entry.c[k];
      if (!isNum(n)) continue;
      const cat = (rules.cats || []).find(c => c.id === k);
      any = true; v = plus(v, cat && cat.sign === -1 ? -Math.abs(n) : n);
    }
    return any ? v : null;
  }
  return isNum(entry.v) ? entry.v : null;
}
function roundValue(m, round, unit) {
  if (round.r) {
    if (round.r.draw) return 0;
    const k = round.r.ranks && round.r.ranks[cellIdFor(m, round, unit)];
    return k ? (k === 1 ? 1 : 0) : null;
  }
  return entryValue(round.e && round.e[cellIdFor(m, round, unit)], m.rules);
}
function cellIdFor(m, round, unit) {
  if (!m.rules.rotating) return unit.id;
  const t = (round.teams || m.teams || []).find(t => t.members.includes(unit.id));
  return t ? t.id : '';
}

/* ---------- Classement ---------- */
function compareStates(a, b, r, dir) {
  const byScore = dir === 'low' ? a.total - b.total : b.total - a.total;
  if (r.win === 'last' || r.elim.on) {
    if ((a.out == null) !== (b.out == null)) return a.out == null ? -1 : 1;
    if (a.out != null && a.out !== b.out) return b.out - a.out;
  }
  if (r.win === 'target' && !r.finishRound) {
    if ((a.hit == null) !== (b.hit == null)) return a.hit != null ? -1 : 1;
    if (a.hit != null && a.hit !== b.hit) return a.hit - b.hit;
  }
  if (r.kind === 'result') return (b.wins - a.wins) || (a.rankSum - b.rankSum);
  if (r.win === 'rounds' && a.wins !== b.wins) return b.wins - a.wins;
  if (r.win === 'rounds') return 0;
  if (byScore) return byScore;
  const pick = (x, y) => x == null || y == null ? 0 : dir === 'low' ? x - y : y - x;
  if (r.tie === 'best') return pick(a.best, b.best);
  if (r.tie === 'last') return pick(a.last, b.last);
  if (r.tie === 'wins') return b.wins - a.wins;
  return 0;
}
// Classement « compétition » : 1, 2, 2, 4.
function rankStates(states, r, dir) {
  const sorted = [...states].sort((a, b) => compareStates(a, b, r, dir) || a.i - b.i);
  const ranks = {};
  sorted.forEach((s, i) => { ranks[s.id] = i && compareStates(sorted[i - 1], s, r, dir) === 0 ? ranks[sorted[i - 1].id] : i + 1; });
  return { sorted, ranks };
}

/* ---------- Calcul complet d'une partie (mémoïsé par objet) ---------- */
const _memo = new WeakMap();
function compute(m) {
  const hit = _memo.get(m);
  if (hit) return hit;
  const r = m.rules, dir = dirOf(r), units = unitsOf(m), start = isNum(r.start) ? r.start : 0;
  const st = units.map((u, i) => ({ id: u.id, i, unit: u, total: start, last: null, wins: 0, rankSum: 0, out: null, hit: null, best: null, worst: null, bestAt: null, worstAt: null, played: 0 }));
  const cum = [], rankHist = [], values = [], winners = [], missing = [];
  let over = null;

  m.rounds.forEach((round, ri) => {
    const vals = {}; let miss = 0;
    st.forEach(s => {
      const v = roundValue(m, round, s.unit);
      vals[s.id] = v;
      const benched = r.rotating && !cellIdFor(m, round, s.unit);
      if (v == null) { if (s.out == null && ri >= s.unit.from && !benched) miss++; s.last = null; return; }
      s.total = plus(s.total, v); s.last = v; s.played++;
      if (s.best == null || (dir === 'low' ? v < s.best : v > s.best)) { s.best = v; s.bestAt = ri; }
      if (s.worst == null || (dir === 'low' ? v > s.worst : v < s.worst)) { s.worst = v; s.worstAt = ri; }
      if (round.r && !round.r.draw) s.rankSum += round.r.ranks[cellIdFor(m, round, s.unit)] || 0;
    });
    const got = st.filter(s => vals[s.id] != null);
    let win = [];
    if (got.length > 1) {
      if (round.r) win = round.r.draw ? [] : got.filter(s => vals[s.id] === 1).map(s => s.id);
      else {
        const top = got.reduce((b, s) => dir === 'low' ? Math.min(b, vals[s.id]) : Math.max(b, vals[s.id]), dir === 'low' ? Infinity : -Infinity);
        win = got.filter(s => vals[s.id] === top).map(s => s.id);
        if (win.length === got.length) win = [];
      }
    }
    win.forEach(id => st.find(s => s.id === id).wins++);
    // Éliminations : manuelles (round.out) ou par seuil
    st.forEach(s => {
      if (s.out != null) return;
      if ((round.out || []).includes(s.id)) s.out = ri;
      else if (r.elim.on && isNum(r.elim.value) && s.played && (r.elim.dir === 'under' ? s.total <= r.elim.value : s.total >= r.elim.value)) s.out = ri;
    });
    if (r.win === 'target' && isNum(r.target)) st.forEach((s, i) => {
      if (s.hit == null && s.played && (dir === 'low' ? s.total <= r.target : s.total >= r.target)) s.hit = ri + (r.finishRound ? 0 : i / 10000);
    });
    values.push(vals); winners.push(win); missing.push(miss);
    cum.push(Object.fromEntries(st.map(s => [s.id, s.total])));
    rankHist.push(rankStates(st, r, dir).ranks);
  });

  const n = m.rounds.length, lastMissing = n ? missing[n - 1] : 0;
  const { sorted, ranks } = rankStates(st, r, dir);
  if (n) {
    const alive = st.filter(s => s.out == null).length, e = r.end;
    if (r.win === 'target' && st.some(s => s.hit != null)) over = { type: 'target' };
    else if (r.win === 'rounds' && st.some(s => s.wins >= r.roundsTarget)) over = { type: 'wins' };
    else if ((r.win === 'last' || e.type === 'last') && units.length > 1 && alive <= 1) over = { type: 'last' };
    else if (e.type === 'rounds' && e.value > 0 && (r.kind === 'counter' ? n > e.value : n >= e.value)) over = { type: 'rounds' };
    else if (e.type === 'over' && isNum(e.value) && st.some(s => s.played && s.total >= e.value)) over = { type: 'over' };
    else if (e.type === 'under' && isNum(e.value) && st.some(s => s.played && s.total <= e.value)) over = { type: 'under' };
    // « Terminer la manche pour tous » : on attend que chacun ait son score
    if (over) over.pending = !!(lastMissing && (r.finishRound || over.type === 'rounds'));
  }

  const prev = n > 1 ? rankHist[n - 2] : null;
  const lead = sorted[0];
  const rows = sorted.map(s => ({
    id: s.id, unit: s.unit, total: r.kind === 'result' ? s.wins : s.total, last: s.last, wins: s.wins, out: s.out, best: s.best, bestAt: s.bestAt, worst: s.worst, worstAt: s.worstAt,
    rank: ranks[s.id], move: prev ? prev[s.id] - ranks[s.id] : 0,
    gap: r.kind === 'result' || r.win === 'rounds' ? fix(lead.wins - s.wins) : fix(Math.abs(s.total - lead.total))
  }));
  const res = { units, rows, byId: Object.fromEntries(rows.map(x => [x.id, x])), cum, rankHist, values, winners, missing, over, dir, start, incomplete: missing.reduce((a, b) => a + (b ? 1 : 0), 0) };
  res.outcome = outcomeOf(m, res);
  _memo.set(m, res);
  return res;
}

/* ---------- Issue de la partie ---------- */
// type : win | draw | none | solo
function outcomeOf(m, c) {
  const ids = c.rows.map(x => x.id), man = m.manual, ranks = {};
  c.rows.forEach(x => { ranks[x.id] = x.rank; });
  if (ids.length < 2) return { type: 'solo', winners: [], ranks };
  if (man && man.none) return { type: 'none', winners: [], ranks };
  if (man && man.draw) { ids.forEach(i => { ranks[i] = 1; }); return { type: 'draw', winners: [], ranks, tied: ids }; }
  if (man && man.winners && man.winners.length) {
    const w = man.winners.filter(i => ids.includes(i));
    if (w.length === ids.length) { ids.forEach(i => { ranks[i] = 1; }); return { type: 'draw', winners: [], ranks, tied: ids }; }
    if (w.length) {
      const rest = c.rows.filter(x => !w.includes(x.id));
      w.forEach(i => { ranks[i] = 1; });
      rest.forEach((x, i) => { ranks[x.id] = i && rest[i - 1].rank === x.rank ? ranks[rest[i - 1].id] : w.length + i + 1; });
      return { type: 'win', winners: w, ranks, manual: true };
    }
  }
  if (!m.rounds.length || m.rules.win === 'manual') return { type: 'none', winners: [], ranks, undecided: m.rules.win === 'manual' };
  const top = ids.filter(i => ranks[i] === 1);
  if (top.length === ids.length || (top.length > 1 && m.rules.tie === 'draw')) return { type: 'draw', winners: [], ranks, tied: top };
  return { type: 'win', winners: top, ranks };
}
// Résultat individuel d'un joueur, y compris via son équipe.
function playerResult(m, pid) {
  const c = compute(m), row = c.rows.find(x => x.unit.members.includes(pid));
  if (!row) return null;
  const o = c.outcome, rank = o.ranks[row.id];
  let res = o.type === 'solo' ? 'solo' : o.type === 'none' ? 'none' : o.type === 'win' ? (o.winners.includes(row.id) ? 'win' : 'loss') : (o.tied.includes(row.id) ? 'draw' : 'loss');
  return { res, rank, of: c.rows.length, total: row.total, unitId: row.id, row };
}
const winnersPlayers = m => { const c = compute(m); return c.outcome.winners.flatMap(id => c.byId[id].unit.members); };

/* ---------- Actions réversibles (ActionHistory) ---------- */
const MAX_HIST = 60;
function applyOp(m, op) {
  switch (op.t) {
    case 'add': { if (m.rounds.some(x => x.id === op.round.id)) return m; const rounds = [...m.rounds]; rounds.splice(op.i, 0, op.round); return { ...m, rounds }; }
    case 'del': return { ...m, rounds: m.rounds.filter(x => x.id !== op.round.id) };
    case 'edit': return { ...m, rounds: m.rounds.map(x => x.id === op.after.id ? op.after : x) };
    case 'meta': return { ...m, ...op.after };
    default: return m;
  }
}
const invertOp = op => op.t === 'add' ? { ...op, t: 'del' } : op.t === 'del' ? { ...op, t: 'add' } : { ...op, before: op.after, after: op.before };
function commit(m, op) {
  const next = applyOp(m, op);
  if (next === m) return m;
  return { ...next, hist: [...(m.hist || []), op].slice(-MAX_HIST), redo: [] };
}
function undo(m) {
  const h = m.hist || []; if (!h.length) return m;
  const op = h[h.length - 1];
  return { ...applyOp(m, invertOp(op)), hist: h.slice(0, -1), redo: [...(m.redo || []), op] };
}
function redo(m) {
  const h = m.redo || []; if (!h.length) return m;
  const op = h[h.length - 1];
  return { ...applyOp(m, op), redo: h.slice(0, -1), hist: [...(m.hist || []), op] };
}

/* ---------- Sessions : points de classement, jamais de scores additionnés ---------- */
function sessionTable(session, matches) {
  const t = {};
  const get = id => t[id] || (t[id] = { id, pts: 0, wins: 0, played: 0 });
  (session.players || []).forEach(get);
  const scale = session.scale || [5, 3, 1];
  matches.forEach(m => {
    const c = compute(m);
    if (c.outcome.type === 'solo' || c.outcome.type === 'none') return;
    const ranks = c.outcome.ranks;
    c.rows.forEach(row => {
      const k = ranks[row.id], tied = c.rows.filter(x => ranks[x.id] === k).length;
      let pts = scale[k - 1] || 0;
      if (session.tie === 'split') { let s = 0; for (let j = 0; j < tied; j++) s += scale[k - 1 + j] || 0; pts = fix(s / tied); }
      row.unit.members.forEach(pid => { const x = get(pid); x.pts = plus(x.pts, pts); x.played++; if (c.outcome.winners.includes(row.id)) x.wins++; });
    });
  });
  const key = session.mode === 'wins' ? 'wins' : 'pts';
  const rows = Object.values(t).sort((a, b) => b[key] - a[key]);
  rows.forEach((x, i) => { x.rank = i && rows[i - 1][key] === x[key] ? rows[i - 1].rank : i + 1; });
  return rows;
}

/* ---------- Validation (import, stockage) ---------- */
const str = (v, max = 80, d = '') => typeof v === 'string' ? v.slice(0, max) : d;
const idOk = v => typeof v === 'string' && /^[\w-]{1,60}$/.test(v) && v !== '__proto__' && v !== 'constructor' && v !== 'prototype';
const hexOk = (v, d = '#3B82F6') => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d;
const oneOf = (v, list, d) => list.includes(v) ? v : d;
const numOr = (v, d) => isNum(v) ? fix(v) : d;
function cleanRules(r) {
  r = r && typeof r === 'object' ? r : {};
  const e = r.end || {}, l = r.elim || {};
  return {
    kind: oneOf(r.kind, ['points', 'counter', 'result'], 'points'), win: oneOf(r.win, ['high', 'low', 'target', 'rounds', 'last', 'manual'], 'high'), dir: oneOf(r.dir, ['high', 'low'], 'high'),
    target: numOr(r.target, null), roundsTarget: Math.max(1, Math.round(numOr(r.roundsTarget, 3))), start: numOr(r.start, 0),
    end: { type: oneOf(e.type, ['manual', 'rounds', 'over', 'under', 'last', 'timer'], 'manual'), value: numOr(e.value, null) },
    finishRound: r.finishRound !== false, elim: { on: !!l.on, dir: oneOf(l.dir, ['over', 'under'], 'over'), value: numOr(l.value, 100) },
    sign: oneOf(r.sign, ['both', 'pos', 'neg'], 'both'), decimals: !!r.decimals, tie: oneOf(r.tie, ['share', 'draw', 'best', 'last', 'wins'], 'share'),
    cats: (Array.isArray(r.cats) ? r.cats : []).filter(c => c && idOk(c.id)).slice(0, 20).map(c => ({ id: c.id, name: str(c.name, 40, '?'), sign: c.sign === -1 ? -1 : 1 })),
    chips: (Array.isArray(r.chips) ? r.chips : RULES0.chips).filter(isNum).slice(0, 14), step: numOr(r.step, 1) || 1,
    teams: !!r.teams, rotating: !!r.rotating, sum: numOr(r.sum, null)
  };
}
const cleanTeams = (ts, pids) => Array.isArray(ts) && ts.length ? ts.filter(t => t && idOk(t.id)).map(t => ({ id: t.id, name: str(t.name, 40, '?'), color: hexOk(t.color), members: (Array.isArray(t.members) ? t.members : []).filter(x => pids.includes(x)) })) : null;
function cleanRound(x, pids) {
  if (!x || !idOk(x.id)) return null;
  const o = { id: x.id, e: {} };
  Object.keys(x.e || {}).forEach(k => {
    if (!idOk(k)) return; const v = x.e[k] || {};
    if (v.c && typeof v.c === 'object') {
      const c = {}, ex = {}; Object.keys(v.c).forEach(q => { if (idOk(q) && isNum(v.c[q])) { c[q] = fix(v.c[q]); if (v.x && typeof v.x[q] === 'string') ex[q] = v.x[q].slice(0, 200); } });
      o.e[k] = { c, ...(Object.keys(ex).length ? { x: ex } : {}) };
    } else if (isNum(v.v)) o.e[k] = { v: fix(v.v), ...(typeof v.x === 'string' ? { x: v.x.slice(0, 200) } : {}) };
  });
  if (x.r && typeof x.r === 'object') { const ranks = {}; Object.keys(x.r.ranks || {}).forEach(k => { const n = x.r.ranks[k]; if (idOk(k) && Number.isInteger(n) && n > 0) ranks[k] = n; }); o.r = { ranks, draw: !!x.r.draw }; }
  if (Array.isArray(x.out)) o.out = x.out.filter(idOk);
  if (x.teams) o.teams = cleanTeams(x.teams, pids);
  if (x.note) o.note = str(x.note, 500);
  return o;
}
const cleanMan = x => !x || typeof x !== 'object' ? null : x.none ? { none: true } : x.draw ? { draw: true } : Array.isArray(x.winners) ? { winners: x.winners.filter(idOk) } : null;
const CLEAN = {
  players: d => ({ name: str(d.name, 40, '?') || '?', color: hexOk(d.color), emoji: str(d.emoji, 16) || null, photo: typeof d.photo === 'string' && d.photo.length < 40000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d.photo) ? d.photo : null, fav: !!d.fav, archived: !!d.archived, note: str(d.note, 1000) }),
  games: d => ({ name: str(d.name, 60, '?') || '?', icon: str(d.icon, 30, 'dices'), color: hexOk(d.color), cat: str(d.cat, 40), min: numOr(d.min, null), max: numOr(d.max, null), desc: str(d.desc, 600), rules: cleanRules(d.rules), fav: !!d.fav, archived: !!d.archived, preset: str(d.preset, 40) || null }),
  groups: d => ({ name: str(d.name, 40, '?') || '?', icon: str(d.icon, 30, 'users'), color: hexOk(d.color), members: (Array.isArray(d.members) ? d.members : []).filter(idOk) }),
  sessions: d => ({ name: str(d.name, 60, '?') || '?', players: (Array.isArray(d.players) ? d.players : []).filter(idOk), scale: (Array.isArray(d.scale) ? d.scale : [5, 3, 1]).filter(isNum).slice(0, 12), mode: oneOf(d.mode, ['points', 'wins'], 'points'), tie: oneOf(d.tie, ['same', 'split'], 'same'), closedAt: numOr(d.closedAt, 0) || (Number.isFinite(d.closedAt) ? d.closedAt : null) }),
  matches: d => {
    const players = (Array.isArray(d.players) ? d.players : []).filter(p => p && idOk(p.id)).map(p => ({ id: p.id, name: str(p.name, 40, '?'), color: hexOk(p.color), emoji: str(p.emoji, 16) || null, ...(p.from ? { from: Math.round(numOr(p.from, 0)) } : {}) }));
    const pids = players.map(p => p.id), g = d.game || {}, T = v => Number.isFinite(v) && v >= 0 ? v : null;
    if (!players.length) return null;
    return {
      gameId: idOk(d.gameId) ? d.gameId : null, game: { name: str(g.name, 60, '?'), icon: str(g.icon, 30, 'dices'), color: hexOk(g.color) }, rules: cleanRules(d.rules), players, teams: cleanTeams(d.teams, pids),
      rounds: (Array.isArray(d.rounds) ? d.rounds : []).map(x => cleanRound(x, pids)).filter(Boolean), hist: [], redo: [], manual: cleanMan(d.manual),
      status: oneOf(d.status, ['live', 'done', 'abandoned'], 'done'), startedAt: T(d.startedAt) || Date.now(), endedAt: T(d.endedAt), ms: T(d.ms) || 0, runningSince: null, lastAct: T(d.lastAct),
      note: str(d.note, 2000), sessionId: idOk(d.sessionId) ? d.sessionId : null, groupId: idOk(d.groupId) ? d.groupId : null, archived: !!d.archived, turn: null
    };
  }
};
const COLLS = ['players', 'games', 'groups', 'sessions', 'matches'];
function cleanDoc(coll, d) {
  if (!d || typeof d !== 'object' || !idOk(d.id)) return null;
  const updatedAt = Number.isFinite(d.updatedAt) ? d.updatedAt : 0;
  if (d.deleted) return { id: d.id, deleted: true, updatedAt };
  const c = CLEAN[coll](d);
  return c && { id: d.id, createdAt: Number.isFinite(d.createdAt) ? d.createdAt : (d.startedAt || Date.now()), updatedAt, ...c };
}
// Migrations successives du schéma : MIGRATIONS[n] transforme un export v(n) en v(n+1).
const MIGRATIONS = { 0: x => ({ ...x, schema: 1, data: x.data || { players: x.players, games: x.games, groups: x.groups, sessions: x.sessions, matches: x.matches } }) };
function readBackup(text) {
  let x; try { x = JSON.parse(text); } catch { return { error: 'json' }; }
  if (!x || typeof x !== 'object' || x.app !== 'scoreboard') return { error: 'format' };
  let v = Number.isInteger(x.schema) ? x.schema : 0;
  if (v > SCHEMA) return { error: 'future' };
  while (v < SCHEMA) { x = MIGRATIONS[v](x); v++; }
  const data = {}; let skipped = 0;
  for (const c of COLLS) {
    const list = Array.isArray(x.data && x.data[c]) ? x.data[c] : [], seen = new Set();
    data[c] = [];
    list.forEach(d => { let k = null; try { k = cleanDoc(c, d); } catch { /* document illisible */ } if (k && !k.deleted && !seen.has(k.id)) { seen.add(k.id); data[c].push(k); } else skipped++; });
  }
  return { data, prefs: x.prefs && typeof x.prefs === 'object' ? x.prefs : null, exportedAt: x.exportedAt, skipped };
}
