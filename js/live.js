/* Partie en direct : actions, saisie, classement, manches, courbes */
'use strict';
/* ---------- Actions sur une partie ---------- */
const act = (id, f) => Store.update('matches', id, m => { const n = f(m); return n === m ? m : { ...n, lastAct: Date.now() }; });
const elapsed = m => (m.ms || 0) + (m.status === 'live' && m.runningSince ? Date.now() - m.runningSince : 0);
// Si l'appli est restée fermée longtemps, on ne compte que jusqu'à la dernière action.
const settle = m => { if (!m.runningSince) return m; const now = Date.now(), last = Math.max(m.lastAct || 0, m.runningSince), end = now - last > 2 * 36e5 ? last : now; return { ...m, ms: (m.ms || 0) + Math.max(0, end - m.runningSince), runningSince: null }; };
const pauseMatch = id => Store.update('matches', id, m => m.runningSince ? settle(m) : m);
const resumeMatch = id => { Store.update('matches', id, m => ({ ...settle(m), status: 'live', endedAt: null, archived: false, runningSince: Date.now(), lastAct: Date.now() })); go('match', id); };
let celebrate = null;
function finishMatch(id, manual) {
  const m = Store.get('matches', id); if (!m || m.status === 'done') return; // jamais deux fois
  Store.put('matches', { ...settle(m), status: 'done', endedAt: Date.now(), turn: null, ...(manual !== undefined ? { manual } : {}) });
  ['draft', 'skip', 'step'].forEach(k => lsSet(`sb:${k}:${id}`, null)); celebrate = id; SND.win(); buzz([12, 40, 24]); go('result', id, true);
}
async function abandonMatch(id) {
  if (!await ask({ title: L('Abandonner la partie ?', 'Abandon this game?'), body: L('Elle reste dans l’historique, à part, et ne compte pas dans les statistiques. Tu pourras la reprendre.', 'It stays in history, kept apart, and doesn’t count in statistics. You can resume it later.'), ok: L('Abandonner', 'Abandon') })) return;
  Store.update('matches', id, m => ({ ...settle(m), status: 'abandoned', endedAt: Date.now(), turn: null })); go('historique', null, true); toast(L('Partie abandonnée', 'Game abandoned'));
}
async function deleteMatch(id, leave) {
  const m = Store.get('matches', id); if (!m) return;
  if (!await ask({ title: L('Supprimer cette partie ?', 'Delete this game?'), body: L('Ses scores disparaîtront de l’historique et des statistiques.', 'Its scores will disappear from history and statistics.'), ok: L('Supprimer', 'Delete'), danger: true })) return;
  if (leave) go('historique', null, true);
  Store.remove('matches', id); toast(L('Partie supprimée', 'Game deleted'), [L('Annuler', 'Undo'), () => Store.put('matches', m)]);
}
const doUndo = id => { act(id, undo); SND.undo(); buzz(); toast(L('Dernière action annulée', 'Last action undone'), [L('Rétablir', 'Redo'), () => act(id, redo)]); };
const newRound = (m, extra) => ({ id: uid(), e: {}, ...(m.rules.rotating ? { teams: ((m.rounds[m.rounds.length - 1] || {}).teams || m.teams || []) } : {}), ...extra });
function startMatch({ game, rules, ids, teams, sessionId, groupId }) {
  const r = mkRules(rules), now = Date.now(), pl = ids.map(id => Store.get('players', id)).filter(Boolean).map(p => ({ id: p.id, name: p.name, color: p.color, emoji: p.emoji || null }));
  let m = { id: uid(), gameId: game.id || null, game: { name: game.name, icon: game.icon, color: game.color }, rules: r, players: pl, teams: r.teams && teams && teams.length ? teams : null, rounds: [], hist: [], redo: [], manual: null, status: 'live', startedAt: now, endedAt: null, ms: 0, runningSince: now, lastAct: now, note: '', sessionId: sessionId || null, groupId: groupId || null, archived: false, turn: null };
  if (r.kind === 'counter') m = { ...m, rounds: [zeroRound(m)] };
  Store.put('matches', m); lsSet('sb:setup', null); go('match', m.id, readRoute().name === 'new'); return m;
}
const zeroRound = m => { const x = newRound(m); return { ...x, e: Object.fromEntries(cellsOf(m, x).map(c => [c.id, { v: 0 }])) }; };
// Relance avec la même configuration
function replay(m, o = {}) {
  const ids = m.players.filter(p => Store.get('players', p.id)).map(p => p.id), g = gameById(m.gameId) || { ...m.game, id: null };
  if (!ids.length) { toast(L('Ces joueurs n’existent plus', 'These players no longer exist'), null, 'bad'); return; }
  startMatch({ game: g, rules: m.rules, ids, teams: m.teams && m.teams.map(t => ({ ...t, members: t.members.filter(i => ids.includes(i)) })), sessionId: o.sessionId !== undefined ? o.sessionId : m.sessionId, groupId: m.groupId });
}
const ruleLine = r => {
  const u = { high: L('Le plus haut score gagne', 'Highest score wins'), low: L('Le plus bas score gagne', 'Lowest score wins'), target: L(`Premier à ${fmt(r.target)}`, `First to ${fmt(r.target)}`), rounds: L(`Premier à ${r.roundsTarget} manches gagnées`, `First to ${r.roundsTarget} rounds won`), last: L('Dernier en jeu gagne', 'Last one standing wins'), manual: L('Vainqueur choisi à la fin', 'Winner chosen at the end') }[r.win];
  return r.kind === 'result' && r.win === 'high' ? L('Le plus de victoires gagne', 'Most wins takes it') : u;
};
const endLine = r => ({ manual: '', rounds: L(`${fmt(r.end.value)} manche${r.end.value > 1 ? 's' : ''}`, `${fmt(r.end.value)} round${r.end.value > 1 ? 's' : ''}`), over: L(`fin à ${fmt(r.end.value)}`, `ends at ${fmt(r.end.value)}`), under: L(`fin à ${fmt(r.end.value)} ou moins`, `ends at ${fmt(r.end.value)} or less`), last: L('fin au dernier en jeu', 'ends at last one standing'), timer: `${fmt(r.end.value)} min` })[r.end.type];
const ruleText = r => [ruleLine(r), endLine(r)].filter(Boolean).join(', ');
const goalOf = r => r.win === 'target' ? r.target : ['over', 'under'].includes(r.end.type) ? r.end.value : null;

/* ---------- Saisie d'une manche ---------- */
const cellKey = (u, c) => c ? u + '|' + c : u;
function toDraft(m, round) {
  const x = {};
  if (round) Object.entries(round.e || {}).forEach(([k, v]) => { if (v.c) Object.entries(v.c).forEach(([q, n]) => { x[cellKey(k, q)] = v.x && v.x[q] || String(n); }); else if (isNum(v.v)) x[k] = v.x || String(v.v); });
  return { id: round ? round.id : uid(), x, teams: round ? round.teams : newRound(m).teams, out: round && round.out || [], note: round && round.note || '', ranks: round && round.r ? round.r.ranks : {}, draw: !!(round && round.r && round.r.draw) };
}
const readCell = (rules, s) => { const c = calc(s); if (c.value != null && rules.sign === 'neg') c.value = c.value === 0 ? 0 : -Math.abs(c.value); return c; };
function toRound(m, d) {
  const r = m.rules, o = { id: d.id, e: {} };
  if (r.rotating) o.teams = d.teams;
  if (r.kind === 'result') o.r = { ranks: d.draw ? {} : d.ranks, draw: d.draw };
  else cellsOf(m, o).forEach(u => {
    if (r.cats.length) { const c = {}, ex = {}; r.cats.forEach(q => { const s = d.x[cellKey(u.id, q.id)], v = readCell(r, s).value; if (v != null) { c[q.id] = v; if (isExpr(s)) ex[q.id] = s; } }); if (Object.keys(c).length) o.e[u.id] = { c, ...(Object.keys(ex).length ? { x: ex } : {}) }; }
    else { const s = d.x[u.id], v = readCell(r, s).value; if (v != null) o.e[u.id] = { v, ...(isExpr(s) ? { x: s } : {}) }; }
  });
  if (d.out.length) o.out = d.out; if (d.note.trim()) o.note = d.note.trim();
  return o;
}
const chipsOf = m => { const g = gameById(m.gameId), l = (m.rules.chips.length ? m.rules.chips : Store.prefs.chips || RULES0.chips); return l.filter(c => m.rules.sign === 'both' || c > 0); };

function RoundSheet({ m, round, index, onClose }) { // round = null : nouvelle manche, à l'index donné
  const r = m.rules, dk = 'sb:draft:' + m.id, isNew = !round, atEnd = index >= m.rounds.length;
  const [d, setD] = useState(() => (isNew && atEnd && lsGet(dk)) || toDraft(m, round));
  const [on, setOn] = useState(null), [more, setMore] = useState(false), saved = useRef(false), rows = useRef({});
  const c = compute(m), cells = cellsOf(m, r.rotating ? { teams: d.teams } : null).filter(u => !(isNew && atEnd && c.byId[u.id] && c.byId[u.id].out != null) || d.x[u.id] != null);
  const keys = useMemo(() => cells.flatMap(u => r.cats.length ? r.cats.map(q => cellKey(u.id, q.id)) : [u.id]), [cells.map(u => u.id).join(), r]);
  const change = f => setD(o => { const n = f(o); if (isNew && atEnd) lsSet(dk, n); return n; });
  const set = (k, f) => change(o => ({ ...o, x: { ...o.x, [k]: f(o.x[k] || '') } }));
  const active = on && keys.includes(on) ? on : null;
  const focus = k => { const el = rows.current[k]; if (el) { el.focus({ preventScroll: true }); const b = el.closest('.rs-row, .rs-cat'); b && b.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); } setOn(k); };
  useEffect(() => { if (r.kind !== 'result' && keys.length) focus(keys.find(k => !d.x[k]) || keys[0]); }, []);
  const bad = k => { const s = d.x[k]; if (!s) return null; const v = readCell(r, s); if (v.error) return L('Valeur non valide', 'Invalid value'); if (v.value == null) return null; if (!r.decimals && v.value % 1) return L('Nombre entier attendu', 'Whole number expected'); if (r.sign === 'pos' && v.value < 0) return L('Points positifs uniquement', 'Positive points only'); return null; };
  const val = u => entryValue(toRound(m, { ...d, note: '' }).e[u], r);
  const errs = keys.filter(bad), filled = cells.filter(u => val(u.id) != null).length, ranked = Object.keys(d.ranks).length;
  const missing = r.kind === 'result' ? (d.draw ? 0 : cells.length - ranked) : cells.length - filled;
  const sum = cells.reduce((a, u) => plus(a, val(u.id) || 0), 0);
  const nothing = r.kind === 'result' ? !d.draw && !Object.values(d.ranks).includes(1) : !filled;
  const save = () => {
    if (saved.current) return; if (errs.length) { focus(errs[0]); buzz([20, 40, 20]); return; } if (nothing) return;
    saved.current = true; const n = toRound(m, d);
    act(m.id, x => { const cur = x.rounds.find(z => z.id === n.id); return commit(x, cur ? { t: 'edit', before: cur, after: n } : { t: 'add', i: Math.min(index, x.rounds.length), round: n }); });
    if (isNew && atEnd) { lsSet(dk, null); if (m.turn && m.turn.auto) act(m.id, x => ({ ...x, turn: { ...x.turn, i: (x.turn.i + 1) % x.players.length, at: Date.now() } })); }
    SND.ok(); buzz(12); onClose();
  };
  const next = () => { const i = keys.indexOf(active); if (i < 0) return focus(keys[0]); if (i === keys.length - 1) { const e = keys.find(k => !d.x[k]); if (e && e !== active) focus(e); else save(); } else focus(keys[i + 1]); };
  const press = k => {
    if (!active) return; buzz(5);
    if (k === 'next') return next();
    set(active, s => {
      if (k === 'back') return s.slice(0, -1); if (k === 'clear') return '';
      if (k === 'sign') { const v = calc(s); if (!s || s === '-') return s ? '' : '-'; if (isExpr(s)) return v.value == null ? s : String(fix(-v.value)); return /^[-−]/.test(s) ? s.slice(1) : '-' + s; }
      if ((k === '+' || k === '-') && /[+\-−]$/.test(s)) return s.slice(0, -1) + k;
      if (k === '+' && !s) return s;
      if (k === ',' && (/[.,]\d*$/.test(s))) return s;
      return (s === '0' && /\d/.test(k) ? '' : s) + k;
    });
  };
  const bump = (k, by) => { buzz(5); set(k, s => { const v = calc(s).value; return String(plus(v || 0, by)); }); if (on !== k) focus(k); };
  const actU = active && cells.find(u => active === u.id || active.startsWith(u.id + '|')), pcv = u => { const c0 = unitView(m, u).color; return { '--pc': hexOk(c0), '--pi': inkOn(c0) }; };
  const lastKey = active && keys.indexOf(active) === keys.length - 1 && keys.every(k => d.x[k] || k === active);
  const preview = active ? calc(d.x[active]) : null;
  const del = async () => { onClose(); act(m.id, x => commit(x, { t: 'del', i: x.rounds.findIndex(z => z.id === round.id), round })); toast(L(`Manche ${index + 1} supprimée`, `Round ${index + 1} deleted`), [L('Annuler', 'Undo'), () => act(m.id, undo)]); };
  const field = (k, name) => html`<input ref=${el => { rows.current[k] = el; }} id=${'c-' + k.replace('|', '-')} class=${cx('cell num', bad(k) && 'bad')} type="text" inputMode="none" autoComplete="off" aria-label=${L('Score de ', 'Score for ') + name} aria-invalid=${!!bad(k)} placeholder="–" value=${(d.x[k] || '').replace(/-/g, '−')} onFocus=${() => setOn(k)}
    onChange=${e => { const t = e.target.value.replace(/−/g, '-'); if (/^[\d\s.,+\-*×x()]*$/i.test(t)) set(k, () => t); }} onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) save(); else next(); } if (e.key === 'ArrowDown') { e.preventDefault(); const i = keys.indexOf(k); if (keys[i + 1]) focus(keys[i + 1]); } if (e.key === 'ArrowUp') { e.preventDefault(); const i = keys.indexOf(k); if (i > 0) focus(keys[i - 1]); } }} />`;
  const before = u => { const row = c.byId[u.id]; if (!row || r.rotating) return null; const old = round ? c.values[index] && c.values[index][u.id] || 0 : 0; return plus(row.total, -old); };
  const sumBad = r.sum != null && !missing && r.kind !== 'result' && sum !== r.sum;
  const label = nothing ? L('Saisis au moins un score', 'Enter at least one score') : missing ? L(`Valider (${missing} sans score)`, `Save (${missing} without a score)`) : isNew ? L(`Valider la manche ${index + 1}`, `Save round ${index + 1}`) : L('Enregistrer', 'Save');
  return html`<${Sheet} title=${L('Manche ', 'Round ') + (index + 1)} full onClose=${onClose} class="rs"
    head=${html`${r.kind !== 'result' && html`<button type="button" class="link" onClick=${() => { const part = keys.some(k => d.x[k]) && keys.some(k => !d.x[k]); change(o => ({ ...o, x: { ...o.x, ...Object.fromEntries(keys.filter(k => !part || !o.x[k]).map(k => [k, '0'])) } })); }}>${keys.some(k => d.x[k]) && keys.some(k => !d.x[k]) ? L('Vides à zéro', 'Blanks to zero') : L('Tous à zéro', 'All zero')}</button>`}<${Btn} i="ellipsis-vertical" kind="ghost" aria-expanded=${more} aria-label=${L('Options de la manche', 'Round options')} onClick=${() => setMore(!more)} />`}
    foot=${html`<div class="pad-wrap" style=${actU ? pcv(actU) : null}>
      ${r.kind !== 'result' && html`<${React.Fragment}>
        <div class="calc" aria-live="polite">${active && bad(active) ? html`<span class="err">${bad(active)}</span>` : preview && isExpr(d.x[active]) ? html`<span class="num">${d.x[active].replace(/-/g, '−')} = <b>${fmt(preview.value)}</b></span>` : sumBad ? html`<span class="warn"><${Icon} n="triangle-alert" s=${16} /> ${L(`Total ${fmt(sum)}, attendu ${fmt(r.sum)}`, `Total ${fmt(sum)}, expected ${fmt(r.sum)}`)}</span>` : r.sum != null ? html`<span>${L('Total de la manche : ', 'Round total: ')}<b class="num">${fmt(sum)}</b></span>` : html`<span class="mute tip">${L('Calcul possible : 12+8−5', 'You can calculate: 12+8−5')}</span>`}</div>
        <div class="chips">${chipsOf(m).map((v, i) => html`<button type="button" key=${i} class="num" disabled=${!active} onPointerDown=${e => e.preventDefault()} onClick=${() => bump(active, v)}>${signed(v)}</button>`)}</div>
        <div class="pad">${[['7'], ['8'], ['9'], ['back', 'delete', L('Effacer un chiffre', 'Delete a digit')], ['4'], ['5'], ['6'], r.sign === 'both' ? ['sign', null, L('Changer de signe', 'Change sign'), '+/−'] : ['clear', null, L('Vider', 'Clear'), 'C'], ['1'], ['2'], ['3'], ['+', null, L('plus', 'plus')], r.decimals ? [',', null, L('virgule', 'decimal point')] : r.sign === 'both' ? ['clear', null, L('Vider le score', 'Clear score'), 'C'] : ['00'], ['0'], ['-', null, L('moins', 'minus'), '−'], ['next', lastKey ? 'check' : 'arrow-right', lastKey ? L('Valider', 'Save') : L('Joueur suivant', 'Next player')]].map(([k, ic, al, tx], i) => html`<button type="button" key=${i} class=${cx('num', /^\D/.test(k) && 'op', k === 'next' && 'nx')} aria-label=${al || k} onPointerDown=${e => e.preventDefault()} onClick=${() => press(k)}>${ic ? html`<${Icon} n=${ic} s=${24} />` : tx || k}</button>`)}</div><//>`}
      <${Btn} kind="pri big" i="check" disabled=${nothing} onClick=${save}>${label}<//></div>`}>
    ${more && html`<div class="rs-more">
      ${!isNew && html`<${Btn} i="trash-2" kind="danger" onClick=${del}>${L('Supprimer cette manche', 'Delete this round')}<//>`}
      ${c.units.length > 1 && r.kind !== 'result' && html`<div class="fld"><span>${L('Éliminés à cette manche', 'Eliminated this round')}</span><div class="wrap">${c.units.map(u => { const v = unitView(m, u), x = d.out.includes(u.id); return html`<button type="button" key=${u.id} class="chip" aria-pressed=${x} onClick=${() => change(o => ({ ...o, out: x ? o.out.filter(i => i !== u.id) : [...o.out, u.id] }))}><${Avatar} p=${v} s=${24} />${v.name}${x && html`<${Icon} n="x" s=${16} />`}</button>`; })}</div></div>`}
      <${Txt} id="round-note" label=${L('Note sur cette manche', 'Note on this round')} v=${d.note} on=${v => change(o => ({ ...o, note: v }))} maxLength="500" /></div>`}
    ${r.rotating && html`<${TeamSwap} m=${m} teams=${d.teams} on=${t => change(o => ({ ...o, teams: t }))} />`}
    ${r.kind === 'result' ? html`<${ResultInput} m=${m} cells=${cells} d=${d} change=${change} />` : cells.map(u => {
      const v = unitView(m, u), b = before(u), now = val(u.id), out = c.byId[u.id] && c.byId[u.id].out != null;
      const sub = b == null ? (v.members || []).map(p => p.name).join(', ') : html`<span class="num">${fmt(b)}${now != null && html` <i>→</i> <b>${fmt(plus(b, now))}</b>`}</span>${out ? L(' · éliminé', ' · out') : ''}`;
      return r.cats.length ? html`<div class="rs-row cats" key=${u.id} style=${pcv(u)}><div class="rs-top"><${Avatar} p=${v} s=${34} /><span class="grow"><b>${v.name}</b></span><b class="num tot">${now == null ? '–' : fmt(now)}</b></div><div class="rs-cats">${r.cats.map(q => { const k = cellKey(u.id, q.id); return html`<label key=${k} class=${cx('rs-cat', active === k && 'on')} htmlFor=${'c-' + k.replace('|', '-')}><span>${q.sign < 0 ? '− ' : ''}${q.name}</span>${field(k, v.name + ', ' + q.name)}</label>`; })}</div></div>`
        : html`<div class=${cx('rs-row', active === u.id && 'on')} key=${u.id} style=${pcv(u)} onClick=${e => { if (!e.target.closest('button,input')) focus(u.id); }}><${Avatar} p=${v} s=${36} /><span class="grow"><b>${v.name}</b><small>${sub}</small></span>
          <${Tap} class="pm" aria-label=${L('Moins ', 'Minus ') + r.step + ', ' + v.name} on=${() => bump(u.id, -(r.step || 1))}><${Icon} n="minus" /><//>${field(u.id, v.name)}<${Tap} class="pm" aria-label=${L('Plus ', 'Plus ') + r.step + ', ' + v.name} on=${() => bump(u.id, r.step || 1)}><${Icon} n="plus" /><//></div>`;
    })}<//>`;
}
function ResultInput({ m, cells, d, change }) {
  const [mode, setMode] = useState(Object.values(d.ranks).some(x => x > 2) || !Object.keys(d.ranks).length && cells.length > 2 ? 'rank' : 'win');
  const tap = id => change(o => {
    const k = { ...o.ranks };
    if (mode === 'win') { const w = Object.keys(k).filter(i => k[i] === 1 && i !== id); if (k[id] !== 1) w.push(id); const n = {}; if (w.length) cells.forEach(u => { n[u.id] = w.includes(u.id) ? 1 : w.length + 1; }); return { ...o, draw: false, ranks: n }; }
    if (k[id]) { const x = k[id]; delete k[id]; Object.keys(k).forEach(i => { if (k[i] > x) k[i]--; }); } else k[id] = Object.keys(k).length + 1;
    return { ...o, draw: false, ranks: k };
  });
  return html`<div class="res-in"><${Seg} label=${L('Type de résultat', 'Result type')} v=${d.draw ? 'draw' : mode} on=${v => { if (v === 'draw') change(o => ({ ...o, draw: true, ranks: {} })); else { setMode(v); change(o => ({ ...o, draw: false, ranks: {} })); } }} opts=${[['rank', L('Classement', 'Ranking')], ['win', L('Vainqueur', 'Winner')], ['draw', L('Match nul', 'Draw')]]} />
    <p class="hint">${d.draw ? L('Personne ne gagne cette manche.', 'Nobody wins this round.') : mode === 'rank' ? L('Touche les joueurs dans l’ordre d’arrivée.', 'Tap players in finishing order.') : L('Touche le ou les gagnants ; les autres sont perdants.', 'Tap the winner or winners; the others lose.')}</p>
    ${!d.draw && cells.map(u => { const v = unitView(m, u), k = d.ranks[u.id], win = mode === 'win' && k === 1; return html`<button type="button" key=${u.id} class="rs-row tapr" aria-pressed=${mode === 'win' ? win : !!k} onClick=${() => { buzz(5); tap(u.id); }}><${Avatar} p=${v} s=${40} /><span class="grow"><b>${v.name}</b></span><span class=${cx('rk num', (mode === 'rank' ? k : win) && 'set')}>${mode === 'rank' ? k || '' : win ? html`<${Icon} n="check" />` : ''}</span></button>`; })}</div>`;
}
function TeamSwap({ m, teams, on }) {
  const cyc = pid => { const i = teams.findIndex(t => t.members.includes(pid)); on(teams.map((t, j) => ({ ...t, members: j === (i + 1) ? [...t.members, pid] : t.members.filter(x => x !== pid) }))); };
  return html`<details class="swap"><summary>${L('Équipes de cette manche', 'Teams this round')} <${Icon} n="chevron-down" s=${18} /></summary><p class="hint">${L('Touche un joueur pour le changer d’équipe.', 'Tap a player to switch team.')}</p><div class="wrap">${m.players.map(p => { const w = who(m, p.id), t = teams.find(t => t.members.includes(p.id)); return html`<button type="button" key=${p.id} class="chip" onClick=${() => cyc(p.id)}><${Avatar} p=${w} s=${24} />${w.name}<em style=${t ? paint(t.color) : null}>${t ? t.name : L('repos', 'sits out')}</em></button>`; })}</div></details>`;
}

/* ---------- Classement ---------- */
function BoardRow({ m, x, rank, view, onTap, tied, all, pct }) {
  const r = m.rules, v = unitView(m, x.unit), lead = rank === 1 && m.rounds.length > 0 && !all, counter = r.kind === 'counter' && m.status === 'live';
  const sub = [x.out != null && L('Éliminé', 'Out'), v.team && v.members.map(p => p.name).join(', '), r.kind === 'points' && x.last != null && (x.last === 0 ? '+0' : signed(x.last)), rank > 1 && x.gap > 0 && L(`à ${fmt(x.gap)} du 1er`, `${fmt(x.gap)} behind`), r.win === 'rounds' && r.kind !== 'result' && plur(x.wins, 'manche', 'manches', 'round', 'rounds')].filter(Boolean);
  return html`<div class=${cx('br', lead && 'lead', x.out != null && 'out')} data-k=${x.id} style=${{ '--pc': mark(v.color), ...(lead ? paint(v.color) : {}) }}>${pct > 0 && html`<u class="fill" style=${{ transform: `scaleX(${pct})` }}></u>`}
    <span class="rank num">${rank}${tied && html`<small>${L('ex.', 'tie')}</small>`}</span><${Avatar} p=${v} s=${view === 'compact' ? 28 : 42} />
    <span class="grow"><b>${v.name}</b>${view !== 'compact' && html`<small class="num">${sub.map((t, i) => html`<i key=${i}>${t}</i>`)}</small>`}</span>
    ${x.move !== 0 && !counter && html`<span class="mv" aria-label=${x.move > 0 ? L(`gagne ${x.move} place`, `up ${x.move}`) : L(`perd ${-x.move} place`, `down ${-x.move}`)}><${Icon} n=${x.move > 0 ? 'arrow-up' : 'arrow-down'} s=${15} />${Math.abs(x.move)}</span>`}
    ${counter && html`<${Tap} class="pm" aria-label=${L('Retirer à ', 'Subtract from ') + v.name} on=${() => onTap(x.id, -1)}><${Icon} n="minus" /><//>`}
    <b class="score num"><${Roll} v=${x.total} /></b>
    ${counter && html`<${Tap} class="pm" aria-label=${L('Ajouter à ', 'Add to ') + v.name} on=${() => onTap(x.id, 1)}><${Icon} n="plus" /><//>`}
  </div>`;
}
function Board({ m, view, onTap, rest }) {
  const c = compute(m), fixed = view === 'fixed' || m.rules.kind === 'counter' && view !== 'live2';
  const every = fixed ? c.units.map(u => c.byId[u.id]) : c.rows, skip = rest && !fixed ? leaders(m) : [], rows = every.filter(x => !skip.includes(x)), ranks = m.status === 'done' ? c.outcome.ranks : Object.fromEntries(c.rows.map(x => [x.id, x.rank]));
  const goal = goalOf(m.rules), tt = every.map(x => x.total), hi = Math.max(...tt), pctOf = v => m.rules.kind === 'result' ? 0 : goal != null && goal !== c.start ? (v - c.start) / (goal - c.start) : c.dir === 'high' && hi > 0 && Math.min(...tt) >= 0 ? v / hi : 0;
  const ref = useFlip(rows.map(x => x.id).join() + view);
  return html`<div class=${cx('board', 'v-' + view, rows.length > 8 && 'many')} ref=${ref}>${rows.map(x => html`<${BoardRow} key=${x.id} m=${m} x=${x} rank=${ranks[x.id]} view=${view} onTap=${onTap} pct=${m.rounds.length ? Math.max(0, Math.min(1, pctOf(x.total))) : 0} all=${every.length > 1 && every.every(y => ranks[y.id] === 1)} tied=${m.rounds.length > 0 && every.filter(y => ranks[y.id] === ranks[x.id]).length > 1} />`)}</div>`;
}
// Joueurs en tête mis en vedette (jusqu'à trois ex æquo) ; vide si tout le monde est à égalité.
const leaders = m => { const c = compute(m); if (!m.rounds.length || c.rows.length < 2) return []; const l = c.rows.filter(x => x.rank === 1); return l.length === c.rows.length || l.length > 3 ? [] : l; };
function LeadPanel({ m, small, head }) { // la couleur du joueur en tête prend tout le haut de l'écran
  const c = compute(m), r = m.rules, L_ = leaders(m), g = gameById(m.gameId) || { ...m.game, id: null }, lead = L_[0], v = lead && unitView(m, lead.unit), goal = goalOf(r), art = Art.of(g), solo = c.rows.length === 1;
  const col = lead ? v.color : solo && m.rounds.length ? unitView(m, c.rows[0].unit).color : art[0], names = L_.map(x => unitView(m, x.unit).name), next = lead && c.rows.find(x => x.rank > 1), first = who(m, m.players[0].id);
  const near = goal != null && goal !== c.start && m.rounds.length ? c.rows.map(x => ({ x, k: (x.total - c.start) / (goal - c.start) })).sort((a, b) => b.k - a.k)[0] : null;
  return html`<section class=${cx('lead', small && 'small', !lead && !m.rounds.length && 'idle')} style=${paint(col)}>${!lead && !solo && !m.rounds.length && html`<svg class="lart" viewBox="0 50 120 110" preserveAspectRatio="xMidYMax slice" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: art[1] }}></svg>`}${lead && html`<${Icon} n=${g.icon} s=${300} class="lmark" />`}${head}
    ${lead ? html`<div class="lw" key=${L_.map(x => x.id).join()}><div class="lwho"><${Stack} s=${small ? 34 : 46} list=${L_.map(x => ({ ...unitView(m, x.unit), color: inkOn(col) === '#FFFFFF' ? '#FFFFFF' : '#0B0B0D' }))} /><div class="grow"><h2>${names.join(L(' et ', ' and '))}</h2>${!small && html`<p>${L_.length > 1 ? L('Ex æquo en tête', 'Tied for first') : next && next.gap > 0 ? L(`${plur(next.gap, 'point', 'points', '', '')} d’avance sur ${unitView(m, next.unit).name}`, `${fmt(next.gap)} ahead of ${unitView(m, next.unit).name}`) : L('En tête', 'Leading')}</p>`}</div></div><b class="lscore num"><${Roll} v=${lead.total} /></b></div>`
      : solo && m.rounds.length ? html`<div class="lw"><div class="lwho"><h2>${unitView(m, c.rows[0].unit).name}</h2></div><b class="lscore num"><${Roll} v=${c.rows[0].total} /></b></div>` : html`<div class="lidle"><h2>${m.rounds.length ? L('Tout le monde à égalité', 'All tied') : L(`${first.name} commence`, `${first.name} starts`)}</h2></div>`}
    ${near && near.k > 0 && !small && html`<div class="lgoal"><span><i style=${{ width: Math.max(0, Math.min(1, near.k)) * 100 + '%' }}></i></span><p class="num">${lead && near.x === lead ? '' : unitView(m, near.x.unit).name + ' '}${fmt(near.x.total)} / ${fmt(goal)}</p></div>`}</section>`;
}
const VIEWS = () => [['live', 'trophy', L('Classement', 'Ranking')], ['fixed', 'list', L('Ordre fixe', 'Fixed order')], ['compact', 'rows-3', L('Compact', 'Compact')], ['cards', 'layout-grid', L('Cartes', 'Cards')]];

/* ---------- Tableau des manches ---------- */
function RoundTable({ m, onEdit }) {
  const c = compute(m), r = m.rules, big = m.rounds.length * c.units.length > 300;
  if (!m.rounds.length) return html`<${Empty} i="table" title=${L('Aucune manche pour l’instant', 'No rounds yet')}><p>${L('Chaque manche validée apparaîtra ici, et restera modifiable.', 'Every saved round shows up here and stays editable.')}</p><//>`;
  return html`<div class="scroll"><table class=${cx('rt num', big && 'nosticky')}><thead><tr><th scope="col" class="name">${L('Manche', 'Round')}</th>${c.units.map(u => { const v = unitView(m, u); return html`<th scope="col" key=${u.id}><${Avatar} p=${v} s=${30} /><span>${v.name}</span></th>`; })}</tr></thead>
    <tbody>${m.rounds.map((x, i) => html`<tr key=${x.id}><th scope="row" class="name"><button type="button" onClick=${() => onEdit(i)} aria-label=${L(`Modifier la manche ${i + 1}`, `Edit round ${i + 1}`)}>${i + 1}<${Icon} n="pencil" s=${14} /></button></th>${c.units.map(u => { const v = c.values[i][u.id], w = c.winners[i].includes(u.id), k = x.r && x.r.ranks[cellIdFor(m, x, u)]; return html`<td key=${u.id} class=${cx(w && 'w', v == null && 'na')} onClick=${() => onEdit(i)}>${x.r ? (x.r.draw ? '=' : k ? k + (lang() === 'fr' ? (k === 1 ? 'er' : 'e') : '') : '–') : fmt(v)}${w && html`<span class="sr">${L(' (gagne la manche)', ' (wins the round)')}</span>`}<small>${fmt(r.kind === 'result' ? null : c.cum[i][u.id]).replace('–', '')}</small></td>`; })}</tr>${x.note ? html`<tr key=${x.id + 'n'} class="nt"><td colSpan=${c.units.length + 1}><${Icon} n="sticky-note" s=${14} /> ${x.note}</td></tr>` : ''}`)}</tbody>
    <tfoot><tr><th scope="row" class="name">Total</th>${c.units.map(u => html`<td key=${u.id}><b>${fmt(c.byId[u.id].total)}</b></td>`)}</tr></tfoot></table></div>
    <p class="hint">${L('En gras : vainqueur de la manche. En petit : total cumulé. Un tiret signale un score manquant.', 'Bold: round winner. Small: running total. A dash marks a missing score.')}</p>`;
}

/* ---------- Courbes ---------- */
function Charts({ m }) {
  const c = compute(m), r = m.rules, isRes = r.kind === 'result', [k, setK] = useState(isRes ? 'rank' : 'score');
  if (m.rounds.length < (r.kind === 'counter' ? 1 : 1)) return html`<${Empty} i="chart-line" title=${L('Les courbes arrivent avec la première manche', 'Charts appear with the first round')} />`;
  const vs = c.units.map(u => ({ ...unitView(m, u), id: u.id })), goal = goalOf(r), xl0 = (i, long) => i === 0 ? L('Début', 'Start') : long ? L('Après la manche ', 'After round ') + i : 'M' + i;
  const xl1 = (i, long) => long ? L('Après la manche ', 'After round ') + (i + 1) : (lang() === 'fr' ? 'M' : 'R') + (i + 1);
  const opts = [!isRes && ['score', L('Scores', 'Scores')], ['rank', L('Places', 'Places')], !isRes && ['gap', L('Écarts', 'Gaps')], !isRes && ['rounds', L('Manches', 'Rounds')]].filter(Boolean);
  const leadAt = i => c.dir === 'low' ? Math.min(...vs.map(v => c.cum[i][v.id])) : Math.max(...vs.map(v => c.cum[i][v.id]));
  return html`<div class="charts"><${Seg} label=${L('Graphique', 'Chart')} v=${k} on=${setK} opts=${opts} />
    ${k === 'score' && html`<${LineChart} label=${L('Évolution des scores', 'Score progression')} xl=${xl0} line=${goal} series=${vs.map(v => ({ id: v.id, name: v.name, color: v.color, pts: [c.start, ...c.cum.map(x => x[v.id])] }))} />`}
    ${k === 'rank' && html`<${LineChart} label=${L('Évolution des places', 'Ranking progression')} invert integer xl=${xl1} series=${vs.map(v => ({ id: v.id, name: v.name, color: v.color, pts: c.rankHist.map(x => x[v.id]) }))} />`}
    ${k === 'gap' && html`<${LineChart} label=${L('Écart avec le premier', 'Gap to the leader')} invert xl=${xl1} series=${vs.map(v => ({ id: v.id, name: v.name, color: v.color, pts: c.cum.map((x, i) => fix(Math.abs(x[v.id] - leadAt(i)))) }))} />`}
    ${k === 'rounds' && html`<div><h3>${L('Meilleure et moins bonne manche', 'Best and worst round')}</h3><div class="bw">${c.rows.map(x => { const v = unitView(m, x.unit); return html`<div key=${x.id}><${Avatar} p=${v} s=${30} /><b class="grow">${v.name}</b><span class="num"><${Icon} n="arrow-up" s=${15} /> ${signed(x.best)}<small>${x.bestAt != null ? xl1(x.bestAt) : ''}</small></span><span class="num"><${Icon} n="arrow-down" s=${15} /> ${signed(x.worst)}<small>${x.worstAt != null ? xl1(x.worstAt) : ''}</small></span></div>`; })}</div>
      <h3>${L('Points par manche', 'Points per round')}</h3><${LineChart} label=${L('Points par manche', 'Points per round')} xl=${(i, l) => l ? L('Manche ', 'Round ') + (i + 1) : xl1(i)} series=${vs.map(v => ({ id: v.id, name: v.name, color: v.color, pts: c.values.map(x => x[v.id]) }))} /></div>`}
    ${!isRes && k === 'score' && html`<h3>${goal != null ? L(`Progression vers ${fmt(goal)}`, `Progress to ${fmt(goal)}`) : L('Scores actuels', 'Current scores')}</h3><${Bars} max=${goal > 0 ? goal : 0} rows=${c.rows.map(x => { const v = unitView(m, x.unit); return { id: x.id, name: v.name, p: v, color: v.color, v: x.total }; })} />`}
  </div>`;
}

/* ---------- Fin de partie ---------- */
function outcomeText(m) {
  const c = compute(m), o = c.outcome, nm = ids => ids.map(i => unitView(m, c.byId[i].unit).name).join(lang() === 'fr' ? ' et ' : ' and ');
  if (o.type === 'win' && c.byId[o.winners[0]].unit.team) return L('Victoire\u00a0: ', 'Winner: ') + nm(o.winners);
  if (o.type === 'win') return o.winners.length > 1 ? L(`${nm(o.winners)} gagnent`, `${nm(o.winners)} win`) : L(`${nm(o.winners)} gagne`, `${nm(o.winners)} wins`);
  if (o.type === 'draw') return L('Match nul', 'Draw');
  if (o.type === 'solo') return L('Partie terminée', 'Game over');
  return L('Pas de vainqueur', 'No winner');
}
function FinishSheet({ m, onClose, edit }) {
  const c = compute(m), need = m.rules.win === 'manual' || edit, [w, setW] = useState((m.manual && m.manual.winners) || []), [pick, setPick] = useState(need);
  const done = man => { onClose(); if (edit) { act(m.id, x => commit(x, { t: 'meta', before: { manual: x.manual }, after: { manual: man } })); toast(L('Résultat mis à jour', 'Result updated')); } else finishMatch(m.id, man); };
  return html`<${Sheet} title=${edit ? L('Corriger le résultat', 'Correct the result') : L('Terminer la partie', 'Finish the game')} onClose=${onClose} foot=${pick ? html`<${Btn} kind="pri big" i="trophy" disabled=${!w.length} onClick=${() => done({ winners: w })}>${w.length ? L('Valider le vainqueur', 'Confirm winner') : L('Choisis le vainqueur', 'Choose the winner')}<//>` : html`<${Btn} kind="pri big" i="flag" onClick=${() => done(null)}>${m.rounds.length ? L('Terminer', 'Finish') + L(', ', ', ') + outcomeText({ ...m, manual: null }) : L('Terminer sans score', 'Finish without scores')}<//>`}>
    ${c.incomplete > 0 && !edit && html`<p class="note"><${Icon} n="triangle-alert" s=${18} /> ${plur(c.incomplete, 'manche a un score manquant, compté zéro.', 'manches ont un score manquant, compté zéro.', 'round has a missing score, counted as zero.', 'rounds have missing scores, counted as zero.')}</p>`}
    ${pick ? html`<div class="stackv">${c.units.map(u => { const v = unitView(m, u), on = w.includes(u.id); return html`<button type="button" key=${u.id} class="rs-row tapr" aria-pressed=${on} onClick=${() => setW(on ? w.filter(i => i !== u.id) : [...w, u.id])}><${Avatar} p=${v} s=${40} /><span class="grow"><b>${v.name}</b><small class="num">${fmt(c.byId[u.id].total)}</small></span><span class=${cx('rk', on && 'set')}>${on && html`<${Icon} n="check" />`}</span></button>`; })}</div>` : html`<${Board} m=${m} view="compact" />`}
    <div class="stackv gap">${!pick && c.units.length > 1 && html`<${Btn} i="trophy" onClick=${() => setPick(true)}>${L('Choisir le vainqueur moi-même', 'Choose the winner myself')}<//>`}
      ${pick && c.units.length > 1 && html`<${Btn} i="equal" onClick=${() => done({ draw: true })}>${L('Match nul', 'Draw')}<//>`}
      ${edit && m.rules.win !== 'manual' && html`<${Btn} i="rotate-ccw" onClick=${() => done(null)}>${L('Revenir au résultat calculé', 'Back to the calculated result')}<//>`}
      ${c.units.length > 1 && html`<${Btn} i="ban" onClick=${() => done({ none: true })}>${L('Terminer sans vainqueur', 'Finish with no winner')}<//>`}
      ${!edit && html`<${Btn} i="x" onClick=${() => { onClose(); abandonMatch(m.id); }}>${L('Abandonner la partie', 'Abandon the game')}<//>`}</div><//>`;
}

/* ---------- Écran principal ---------- */
function LiveScreen({ id }) {
  const m = Store.get('matches', id), prefs = Store.prefs, [tab, setTab] = useState('score'), [sheet, setSheet] = useState(null), [big, setBig] = useState(false), [skip, setSkip_] = useState(() => lsGet('sb:skip:' + id, -1)), setSkip = v => { lsSet('sb:skip:' + id, v); setSkip_(v); };
  useNow(!!(m && m.runningSince)); const rung = useRef(false);
  const c = m && compute(m), el = m ? elapsed(m) : 0, tEnd = m && m.rules.end.type === 'timer' && m.rules.end.value > 0 ? m.rules.end.value * 60000 : 0, late = tEnd && el >= tEnd && m.status === 'live';
  useEffect(() => { if (late && !rung.current) { rung.current = true; SND.end(); buzz([200, 100, 200]); } if (!late) rung.current = false; }, [late]);
  if (!m) return html`<${Gone} />`;
  const r = m.rules, counter = r.kind === 'counter', n = m.rounds.length, over = c.over || (late ? { type: 'timer' } : null), stop = over && !over.pending && skip !== n && m.status === 'live';
  const step = lsStep(m), tap = (uidv, s) => { buzz(6); SND.tick(); act(id, x => { const last = x.rounds[x.rounds.length - 1], v = entryValue(last.e[uidv], x.rules) || 0, after = { ...last, e: { ...last.e, [uidv]: { v: Math.max(-LIMIT, Math.min(LIMIT, plus(v, s * step))) } } }; return commit(x, { t: 'edit', before: last, after }); }); };
  const paused = m.status === 'live' && !m.runningSince;
  const open = () => { if (paused) resumeMatch(id); if (counter) { act(id, x => commit(x, { t: 'add', i: x.rounds.length, round: zeroRound(x) })); toast(L(`Manche ${n + 1} commencée`, `Round ${n + 1} started`)); } else setSheet({ k: 'round', i: n }); };
  const fillLast = () => setSheet({ k: 'round', i: n - 1, r: m.rounds[n - 1] }), fill = over && over.pending && !counter;
  const draft = !counter && lsGet('sb:draft:' + id);
  const head = [counter && n < 2 ? null : L('Manche ', 'Round ') + (counter || over && over.pending ? n : r.end.type === 'rounds' && r.end.value ? Math.min(n + 1, Math.max(n, r.end.value)) : n + (m.status === 'live' ? 1 : 0)) + (r.end.type === 'rounds' && r.end.value ? '/' + r.end.value : ''), tEnd ? clock(Math.max(0, tEnd - el)) : clock(el)].filter(Boolean);
  const view = big ? 'big' : prefs.view;
  const bar = html`<header class="lh"><${Btn} i=${big ? 'minimize' : 'chevron-left'} kind="ghost" aria-label=${big ? L('Quitter le plein écran', 'Exit full screen') : L('Retour', 'Back')} onClick=${() => big ? leaveBig(setBig) : go('accueil')} />
      <div class="grow"><h1>${gname(m)}</h1><p>${m.status === 'live' ? html`${paused && html`<span>${L('En pause', 'Paused')}</span>`}${head.map((t, i) => html`<span class="num" key=${i}>${t}</span>`)}` : L('Partie terminée', 'Finished game')}</p></div>
      ${!big && html`<${Btn} i="dices" kind="ghost" aria-label=${L('Outils', 'Tools')} onClick=${() => setSheet({ k: 'tools' })} />`}
      <${Btn} i="ellipsis-vertical" kind="ghost" aria-label=${L('Paramètres de la partie', 'Game settings')} onClick=${() => setSheet({ k: 'menu' })} /></header>`;
  return html`<div class=${cx('live', big && 'bigview')}>${big ? bar : html`<${LeadPanel} m=${m} small=${tab !== 'score'} head=${bar} />`}
    <div class="lbody">
    ${m.turn && m.status === 'live' && html`<${TurnBar} m=${m} />`}
    ${!big && html`<${Seg} label=${L('Vue', 'View')} v=${tab} on=${setTab} opts=${[['score', L('Scores', 'Scores')], ['rounds', L('Manches', 'Rounds')], ['charts', L('Courbes', 'Charts')]]} />`}
    ${over && over.pending && html`<button type="button" class="note" onClick=${fillLast}><${Icon} n="hourglass" s=${18} /> <span>${over.type === 'rounds' ? L('C’était la dernière manche, mais il manque des scores. Compléter', 'That was the last round, but scores are missing. Complete it') : L('Seuil atteint. Complète la manche pour départager tout le monde.', 'Threshold reached. Complete the round to settle the result.')}</span></button>`}
    ${!over && c.missing[n - 1] > 0 && !counter && html`<button type="button" class="note" onClick=${fillLast}><${Icon} n="triangle-alert" s=${18} /> <span>${L(`Il manque ${c.missing[n - 1]} score${c.missing[n - 1] > 1 ? 's' : ''} à la manche ${n}. Compléter`, `Round ${n} is missing ${c.missing[n - 1]} score${c.missing[n - 1] > 1 ? 's' : ''}. Complete it`)}</span></button>`}
    ${(tab === 'score' || big) && html`<${Board} m=${m} view=${view} onTap=${tap} rest=${!big && ['live', 'compact'].includes(view)} />${counter && m.status === 'live' && html`<div class="steps"><span>${L('Pas', 'Step')}</span>${[...new Set([1, ...r.chips.filter(x => x > 0)])].slice(0, 7).map(v => html`<button type="button" key=${v} class="num" aria-pressed=${step === v} onClick=${() => { lsSet('sb:step:' + id, v); Store.emit(); }}>${v}</button>`)}</div>`}${!big && html`<p class="hint rule">${ruleText(r)}</p>`}`}
    ${!big && tab === 'rounds' && html`<${RoundTable} m=${m} onEdit=${i => setSheet({ k: 'round', i, r: m.rounds[i] })} />${!counter && n > 0 && html`<${Btn} i="plus" onClick=${() => setSheet({ k: 'insert' })}>${L('Insérer une manche oubliée', 'Insert a missed round')}<//>`}`}
    ${!big && tab === 'charts' && html`<${Charts} m=${m} />`}</div>
    <div class="dock">${m.status === 'live' ? (stop ? html`<div class="dockin stop"><${Btn} onClick=${() => setSkip(n)}>${L('Continuer', 'Keep playing')}<//><${Btn} kind="pri" i="flag" onClick=${() => r.win === 'manual' ? setSheet({ k: 'end' }) : finishMatch(id)}>${L('Terminer', 'Finish')}, ${outcomeText(m)}<//></div>`
      : html`<div class="dockin"><${Btn} i="undo-2" disabled=${!(m.hist || []).length} aria-label=${L('Annuler la dernière action', 'Undo last action')} onClick=${() => doUndo(id)} />
        <${Btn} i="pencil" disabled=${!n} aria-label=${L('Modifier les derniers scores', 'Edit latest scores')} onClick=${() => setSheet({ k: 'round', i: n - 1, r: m.rounds[n - 1] })} />
        <${Btn} kind="pri" i=${draft || fill ? 'pencil' : 'plus'} onClick=${fill ? fillLast : open}>${fill ? L('Compléter', 'Complete') : counter ? L('Nouvelle manche', 'New round') : draft ? L(`Reprendre la manche ${n + 1}`, `Resume round ${n + 1}`) : L(`Manche ${n + 1}`, `Round ${n + 1}`)}<//>
        <${Btn} i="flag" aria-label=${L('Terminer la partie', 'Finish the game')} onClick=${() => setSheet({ k: 'end' })} /></div>`)
      : html`<div class="dockin stop"><${Btn} onClick=${() => go('result', id)}>${L('Résultat', 'Result')}<//><${Btn} kind="pri" i="repeat" onClick=${() => resumeMatch(id)}>${L('Reprendre la partie', 'Resume game')}<//></div>`}</div>
    ${sheet && sheet.k === 'round' && html`<${RoundSheet} key=${sheet.i + (sheet.ins ? 'i' : '')} m=${m} round=${sheet.r || null} index=${sheet.i} onClose=${() => setSheet(null)} />`}
    ${sheet && sheet.k === 'end' && html`<${FinishSheet} m=${m} onClose=${() => setSheet(null)} />`}
    ${sheet && sheet.k === 'insert' && html`<${Sheet} title=${L('Insérer avant quelle manche ?', 'Insert before which round?')} onClose=${() => setSheet(null)}><div class="wrap">${m.rounds.map((x, i) => html`<button type="button" key=${x.id} class="chip num" onClick=${() => setSheet({ k: 'round', i, ins: 1 })}>${L('Avant la ', 'Before ')}${i + 1}</button>`)}</div><//>`}
    ${sheet && sheet.k === 'tools' && html`<${Sheet} title=${L('Outils', 'Tools')} onClose=${() => setSheet(null)}><${Tools} m=${m} /><//>`}
    ${sheet && sheet.k === 'menu' && html`<${MatchMenu} m=${m} onClose=${() => setSheet(null)} onBig=${() => { setSheet(null); enterBig(setBig); }} />`}
  </div>`;
}
const lsStep = m => lsGet('sb:step:' + m.id) || m.rules.step || 1;
const enterBig = set => { set(true); try { const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); p && p.catch(() => {}); } catch { /* le mode table marche sans */ } };
const leaveBig = set => { set(false); try { document.fullscreenElement && document.exitFullscreen().catch(() => {}); } catch { /* rien */ } };
function TurnBar({ m }) {
  const p = who(m, m.players[m.turn.i % m.players.length].id), now = useNow(!!m.turn.sec, 500), left = m.turn.sec ? m.turn.sec * 1000 - (now - m.turn.at) : null, rang = useRef(null);
  useEffect(() => { if (left != null && left <= 0 && left > -3000 && rang.current !== m.turn.at) { rang.current = m.turn.at; SND.end(); buzz([150, 80, 150]); } });
  const step = d => act(m.id, x => ({ ...x, turn: { ...x.turn, i: (x.turn.i + d + x.players.length) % x.players.length, at: Date.now() } }));
  return html`<div class="turn" style=${paint(p.color)}><${Btn} i="chevron-left" kind="ghost" aria-label=${L('Joueur précédent', 'Previous player')} onClick=${() => step(-1)} /><span class="grow">${L('Au tour de ', 'Turn: ')}<b>${p.name}</b></span>${left != null && html`<b class="num">${left > 0 ? clock(left + 999) : L('Temps écoulé', 'Time’s up')}</b>`}<${Btn} i="chevron-right" kind="ghost" aria-label=${L('Joueur suivant', 'Next player')} onClick=${() => step(1)} /></div>`;
}
function MatchMenu({ m, onClose, onBig }) {
  const [page, setPage] = useState(null), [rules, setRules] = useState(m.rules), [note, setNote] = useState(m.note || ''), [add, setAdd] = useState('');
  const c = compute(m), ses = Store.list('sessions'), close = f => () => { onClose(); f && f(); };
  if (page === 'rules') return html`<${Sheet} title=${L('Règles de cette partie', 'Rules for this game')} onClose=${onClose} foot=${html`<${Btn} kind="pri big" i="check" disabled=${!!ruleError(rules)} onClick=${close(() => { act(m.id, x => commit(x, { t: 'meta', before: { rules: x.rules }, after: { rules } })); toast(L('Règles mises à jour, scores recalculés', 'Rules updated, scores recalculated')); })}>${ruleError(rules) || L('Appliquer', 'Apply')}<//>`}><p class="hint">${L('Seule cette partie change. Les anciennes gardent leurs règles.', 'Only this game changes. Past games keep their rules.')}</p><${RuleEditor} r=${rules} on=${setRules} locked=${m.rounds.length > 0} /><//>`;
  if (page === 'note') return html`<${Sheet} title=${L('Notes de partie', 'Game notes')} onClose=${onClose} foot=${html`<${Btn} kind="pri big" onClick=${close(() => act(m.id, x => ({ ...x, note })))}>${L('Enregistrer', 'Save')}<//>`}><${Txt} id="match-note" area v=${note} on=${setNote} maxLength="2000" aria-label=${L('Notes', 'Notes')} /><//>`;
  if (page === 'add') { const inn = m.players.map(p => p.id), addP = p => { act(m.id, x => { const pl = [...x.players, { id: p.id, name: p.name, color: p.color, emoji: p.emoji || null, from: x.rounds.length }]; let rounds = x.rounds; if (x.rules.kind === 'counter' && rounds.length) rounds = rounds.map((q, i) => i === rounds.length - 1 ? { ...q, e: { ...q.e, [p.id]: { v: 0 } } } : q); return commit(x, { t: 'meta', before: { players: x.players, rounds: x.rounds }, after: { players: pl, rounds } }); }); onClose(); toast(L(`${p.name} rejoint la partie`, `${p.name} joins the game`)); };
    return html`<${Sheet} title=${L('Ajouter un joueur', 'Add a player')} onClose=${onClose}><p class="hint">${L('Il commence à zéro à partir de la prochaine manche.', 'They start from the next round.')}</p><div class="wrap">${activePlayers().filter(p => !inn.includes(p.id)).map(p => html`<button type="button" key=${p.id} class="chip" onClick=${() => addP(p)}><${Avatar} p=${p} s=${26} />${pname(p)}</button>`)}</div><form class="inline" onSubmit=${e => { e.preventDefault(); if (add.trim()) addP(newPlayer(add)); }}><${Txt} id="add-late" v=${add} on=${setAdd} placeholder=${L('Nouveau prénom', 'New name')} aria-label=${L('Nouveau prénom', 'New name')} maxLength="40" /><${Btn} kind="pri" i="plus" type="submit" aria-label=${L('Ajouter', 'Add')} /></form><//>`; }
  return html`<${Sheet} title=${gname(m)} onClose=${onClose}>
    <div class="views">${VIEWS().map(([k, i, t]) => html`<button type="button" key=${k} aria-pressed=${Store.prefs.view === k} onClick=${() => { Store.setPrefs({ view: k }); onClose(); }}><${Icon} n=${i} />${t}</button>`)}<button type="button" onClick=${onBig}><${Icon} n="maximize" />${L('Table', 'Table')}</button></div>
    <div class="menu">
      ${(m.redo || []).length > 0 && html`<${Row} chev=${false} left=${html`<${Icon} n="redo-2" />`} title=${L('Rétablir', 'Redo')} onClick=${close(() => act(m.id, redo))} />`}
      ${m.status === 'live' && html`<${Row} chev=${false} left=${html`<${Icon} n=${m.runningSince ? 'pause' : 'repeat'} />`} title=${m.runningSince ? L('Mettre en pause', 'Pause') : L('Reprendre le chrono', 'Resume the clock')} onClick=${close(() => m.runningSince ? pauseMatch(m.id) : resumeMatch(m.id))} />`}
      <${Row} left=${html`<${Icon} n="sliders-horizontal" />`} title=${L('Règles de score', 'Scoring rules')} sub=${ruleText(m.rules)} onClick=${() => setPage('rules')} />
      ${!m.teams && m.status === 'live' && html`<${Row} left=${html`<${Icon} n="user-plus" />`} title=${L('Ajouter un joueur', 'Add a player')} onClick=${() => setPage('add')} />`}
      ${m.status === 'live' && html`<${Row} chev=${false} left=${html`<${Icon} n="repeat" />`} title=${m.turn ? L('Masquer le joueur actif', 'Hide active player') : L('Afficher le joueur actif', 'Show active player')} sub=${L('Rotation des tours', 'Turn rotation')} onClick=${close(() => act(m.id, x => ({ ...x, turn: x.turn ? null : { i: 0, at: Date.now(), sec: 0, auto: false } })))} />`}
      <${Row} left=${html`<${Icon} n="sticky-note" />`} title=${L('Notes', 'Notes')} sub=${m.note ? m.note.slice(0, 60) : null} onClick=${() => setPage('note')} />
      ${ses.length > 0 && html`<${Pick} id="match-session" label=${L('Soirée', 'Session')} v=${m.sessionId || ''} on=${v => act(m.id, x => ({ ...x, sessionId: v || null }))} opts=${[['', L('Aucune', 'None')], ...ses.map(s => [s.id, s.name])]} />`}
      <${Row} chev=${false} left=${html`<${Icon} n="copy" />`} title=${L('Copier le classement', 'Copy the ranking')} onClick=${() => copyText(summary(m))} />
      ${m.status === 'live' && html`<${Row} chev=${false} left=${html`<${Icon} n="x" />`} title=${L('Abandonner la partie', 'Abandon the game')} onClick=${close(() => abandonMatch(m.id))} />`}
      <${Row} chev=${false} left=${html`<${Icon} n="trash-2" />`} title=${L('Supprimer', 'Delete')} onClick=${close(() => deleteMatch(m.id, true))} />
    </div><//>`;
}
function summary(m) {
  const c = compute(m), o = c.outcome;
  return [`${gname(m)} · ${dateStr(m.endedAt || m.startedAt, true)}`, m.status === 'done' ? outcomeText(m) : L('Partie en cours', 'Game in progress'), '', ...[...c.rows].sort((a, b) => o.ranks[a.id] - o.ranks[b.id]).map(x => `${o.ranks[x.id]}. ${unitView(m, x.unit).name} : ${fmt(x.total)}`), '', plur(m.rounds.length, 'manche', 'manches', 'round', 'rounds') + ' · ' + dur(elapsed(m))].join('\n');
}
const Gone = () => html`<div class="page"><${Empty} i="ghost" title=${L('Introuvable', 'Not found')}><p>${L('Cet élément a été supprimé, ou n’est pas encore synchronisé sur cet appareil.', 'This item was deleted, or isn’t synced to this device yet.')}</p><${Btn} kind="pri" onClick=${() => go('accueil', null, true)}>${L('Retour à l’accueil', 'Back home')}<//><//></div>`;
