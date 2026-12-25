/* Statistiques — fonctions pures, dérivées des parties enregistrées. */
'use strict';
const isDone = m => m.status === 'done';
const byEnd = (a, b) => (a.endedAt || a.startedAt) - (b.endedAt || b.startedAt);
const gameKey = m => m.gameId || 'libre:' + m.game.name.toLowerCase();
// Deux parties ne sont comparables en points que si jeu ET règles de score sont identiques.
function variantOf(m) {
  const r = m.rules, e = r.end;
  return [r.kind, r.win, dirOf(r), r.win === 'target' ? r.target : '', r.win === 'rounds' ? r.roundsTarget : '', e.type, e.type === 'manual' ? '' : e.value, r.start || 0, r.teams ? 'eq' : 'ind', r.cats.map(c => c.name).join('+')].join('|');
}
const pct = (a, b) => b ? a / b : null;

function playerStats(matches, pid) {
  const s = { played: 0, win: 0, loss: 0, draw: 0, none: 0, solo: 0, podium: 0, podiumOf: 0, rankSum: 0, rankN: 0, streak: 0, bestStreak: 0, games: {}, last: [] };
  matches.filter(m => isDone(m) && m.players.some(p => p.id === pid)).sort(byEnd).forEach(m => {
    const x = playerResult(m, pid); if (!x) return;
    s.played++; s[x.res]++;
    const k = gameKey(m), g = s.games[k] || (s.games[k] = { key: k, name: m.game.name, gameId: m.gameId, played: 0, win: 0, decided: 0 });
    g.played++; g.name = m.game.name;
    if (x.res === 'win' || x.res === 'loss' || x.res === 'draw') {
      g.decided++; if (x.res === 'win') g.win++;
      s.rankSum += x.rank; s.rankN++;
      if (x.of >= 4) { s.podiumOf++; if (x.rank <= 3) s.podium++; }
      s.streak = x.res === 'win' ? s.streak + 1 : 0;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
    }
    s.last.unshift({ m, x });
  });
  s.decided = s.win + s.loss + s.draw;
  s.rate = pct(s.win, s.decided); s.avgRank = pct(s.rankSum, s.rankN);
  const gl = Object.values(s.games);
  s.topGame = gl.length ? gl.reduce((a, b) => b.played > a.played ? b : a) : null;
  const cand = gl.filter(g => g.decided >= 2 && g.win);
  s.bestGame = cand.length ? cand.reduce((a, b) => (b.win / b.decided) > (a.win / a.decided) || ((b.win / b.decided) === (a.win / a.decided) && b.decided > a.decided) ? b : a) : null;
  return s;
}
// Totaux d'un joueur par jeu + variante (scores comparables uniquement).
function personalScores(matches, pid) {
  const t = {};
  matches.filter(m => isDone(m) && m.rounds.length && m.rules.kind !== 'result' && m.players.some(p => p.id === pid)).sort(byEnd).forEach(m => {
    const x = playerResult(m, pid), k = gameKey(m) + '§' + variantOf(m), d = compute(m).dir;
    if (x.row.last == null && x.row.best == null) return;
    const g = t[k] || (t[k] = { key: k, name: m.game.name, rules: m.rules, dir: d, n: 0, sum: 0, best: null, bestM: null });
    g.n++; g.sum = plus(g.sum, x.total);
    if (g.best == null || (d === 'low' ? x.total < g.best : x.total > g.best)) { g.best = x.total; g.bestM = m; }
  });
  return Object.values(t).map(g => ({ ...g, avg: g.sum / g.n })).sort((a, b) => b.n - a.n);
}
// Records battus dans une partie : seulement s'il existe déjà un précédent comparable.
function newRecords(matches, m) {
  if (m.rules.kind === 'result' || !m.rounds.length) return [];
  const v = variantOf(m), k = gameKey(m), d = compute(m).dir, out = [];
  const past = matches.filter(x => isDone(x) && x.id !== m.id && byEnd(x, m) < 0 && gameKey(x) === k && variantOf(x) === v && x.rounds.length);
  m.players.forEach(p => {
    const prev = past.filter(x => x.players.some(q => q.id === p.id)).map(x => playerResult(x, p.id).total);
    if (!prev.length) return;
    const b = d === 'low' ? Math.min(...prev) : Math.max(...prev), now = playerResult(m, p.id).total;
    if (d === 'low' ? now < b : now > b) out.push({ pid: p.id, now, prev: b, n: prev.length });
  });
  return out;
}
const duration = m => m.ms || 0;
function gameStats(matches) {
  const done = matches.filter(isDone).sort(byEnd), pl = {};
  done.forEach(m => m.players.forEach(p => {
    const x = playerResult(m, p.id); if (!x || !['win', 'loss', 'draw'].includes(x.res)) return;
    const s = pl[p.id] || (pl[p.id] = { id: p.id, played: 0, win: 0, rankSum: 0 });
    s.played++; if (x.res === 'win') s.win++; s.rankSum += x.rank;
  }));
  const timed = done.filter(m => duration(m) > 0);
  return {
    n: done.length, rounds: done.reduce((a, m) => a + m.rounds.length, 0), time: timed.reduce((a, m) => a + duration(m), 0), avgTime: timed.length ? timed.reduce((a, m) => a + duration(m), 0) / timed.length : null,
    players: Object.values(pl).map(s => ({ ...s, rate: s.win / s.played, avgRank: s.rankSum / s.played })).sort((a, b) => b.win - a.win || b.rate - a.rate)
  };
}
function scoreStats(matches) { // matches : même jeu, même variante
  const list = matches.filter(m => isDone(m) && m.rounds.length && m.rules.kind !== 'result').sort(byEnd), all = [];
  let bestRound = null;
  list.forEach(m => {
    const c = compute(m);
    c.rows.forEach(x => {
      if (x.best == null) return;
      all.push({ v: x.total, m, row: x });
      if (!bestRound || (c.dir === 'low' ? x.best < bestRound.v : x.best > bestRound.v)) bestRound = { v: x.best, m, row: x };
    });
  });
  if (!all.length) return null;
  const s = [...all].sort((a, b) => a.v - b.v);
  return { n: all.length, matches: list.length, avg: all.reduce((a, x) => plus(a, x.v), 0) / all.length, min: s[0], max: s[s.length - 1], bestRound, values: s.map(x => x.v), dir: compute(list[0]).dir };
}
function histogram(vals, maxBins = 8) {
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) return [{ from: lo, to: hi, n: vals.length }];
  const raw = (hi - lo) / Math.min(maxBins, Math.max(3, Math.ceil(Math.sqrt(vals.length)) + 1)), p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map(k => k * p).find(k => k >= raw), a = Math.floor(lo / step) * step, bins = [];
  for (let x = a; x <= hi; x += step) bins.push({ from: fix(x), to: fix(x + step), n: 0 });
  vals.forEach(v => { bins[Math.min(bins.length - 1, Math.floor((v - a) / step))].n++; });
  return bins;
}
// Confrontations : adversaires et coéquipiers comptés séparément.
function headToHead(matches, a, b) {
  const r = { opp: 0, a: 0, b: 0, tie: 0, mates: 0, matesWin: 0, list: [] };
  matches.filter(m => isDone(m) && [a, b].every(id => m.players.some(p => p.id === id))).sort(byEnd).forEach(m => {
    const x = playerResult(m, a), y = playerResult(m, b);
    if (!x || !y || ['none', 'solo'].includes(x.res)) return;
    r.list.push(m);
    if (x.unitId === y.unitId) { r.mates++; if (x.res === 'win') r.matesWin++; return; }
    r.opp++; if (x.rank < y.rank) r.a++; else if (y.rank < x.rank) r.b++; else r.tie++;
  });
  return r;
}
function comeback(m) { // plus grande remontée d'un vainqueur
  const c = compute(m); let best = null;
  if (c.outcome.type !== 'win' || c.outcome.manual || m.rounds.length < 2) return null;
  c.outcome.winners.forEach(id => { const w = Math.max(...c.rankHist.map(r => r[id])); if (w > 1 && (!best || w - 1 > best.n)) best = { n: w - 1, id, from: w, m }; });
  return best;
}
function finalGap(m) {
  const c = compute(m); if (c.outcome.type !== 'win' || c.outcome.manual || m.rules.kind === 'result' || c.rows.length < 2) return null;
  const w = c.rows.filter(x => c.outcome.winners.includes(x.id)), rest = c.rows.filter(x => !c.outcome.winners.includes(x.id));
  return rest.length ? { gap: fix(Math.abs(w[0].total - rest[0].total)), m, id: w[0].id } : null;
}
function periodStart(k, now = new Date()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (k === 'day') return +d;
  if (k === 'week') { d.setDate(d.getDate() - (d.getDay() + 6) % 7); return +d; }
  if (k === 'month') { d.setDate(1); return +d; }
  if (k === 'year') { d.setMonth(0, 1); return +d; }
  return 0;
}
function activity(matches, unit, count) {
  const out = [], base = new Date(periodStart(unit));
  for (let i = count - 1; i >= 0; i--) {
    const a = new Date(base), b = new Date(base), sh = (d, n) => { if (unit === 'day') d.setDate(d.getDate() + n); else if (unit === 'week') d.setDate(d.getDate() + 7 * n); else if (unit === 'month') d.setMonth(d.getMonth() + n); else d.setFullYear(d.getFullYear() + n); };
    sh(a, -i); sh(b, -i + 1);
    out.push({ at: +a, n: matches.filter(m => { const t = m.endedAt || m.startedAt; return t >= +a && t < +b; }).length });
  }
  return out;
}
