/* AppShell : navigation, thème, démarrage */
'use strict';
const NAV = () => [['accueil', 'house', L('Accueil', 'Home')], ['partie', 'play', L('Partie', 'Play')], ['joueurs', 'users', L('Joueurs', 'Players')], ['jeux', 'library', L('Jeux', 'Games')], ['historique', 'history', L('Historique', 'History')]];
const TAB = { accueil: 'accueil', reglages: 'accueil', partie: 'partie', new: 'partie', match: 'partie', session: 'partie', joueurs: 'joueurs', player: 'joueurs', group: 'joueurs', comparer: 'joueurs', jeux: 'jeux', game: 'jeux', historique: 'historique', stats: 'historique', records: 'historique', result: 'historique' };
const SCREENS = { accueil: Home, partie: Hub, new: SetupScreen, match: LiveScreen, result: ResultScreen, session: SessionScreen, joueurs: Players, player: PlayerScreen, group: GroupScreen, comparer: Compare, jeux: Library, game: GameScreen, historique: History, stats: StatsScreen, records: Records, reglages: Settings };
function MiniBar() {
  const m = liveMatches()[0]; if (!m) return null; const c = compute(m), v = unitView(m, c.rows[0].unit);
  return html`<button type="button" class="mini" style=${paint(v.color)} onClick=${() => m.runningSince ? go('match', m.id) : resumeMatch(m.id)}><${Avatar} p=${{ ...v, color: '#0B0B0D' }} s=${34} /><span class="grow"><b>${gname(m)}</b><small>${m.rounds.length ? L(`${v.name} en tête, ${fmt(c.rows[0].total)}`, `${v.name} leads, ${fmt(c.rows[0].total)}`) : L('Partie en cours', 'Game in progress')}</small></span><span class="go">${L('Reprendre', 'Resume')}</span></button>`;
}
class Guard extends React.Component { // une erreur d'écran n'emporte jamais les données
  constructor(p) { super(p); this.state = { e: null }; }
  static getDerivedStateFromError(e) { return { e }; }
  componentDidCatch(e) { console.error(e); }
  render() { return this.state.e ? html`<div class="page"><${Empty} i="triangle-alert" title=${L('Cet écran a rencontré un problème', 'This screen hit a problem')}><p>${L('Tes données sont intactes.', 'Your data is safe.')}</p><${Btn} kind="pri" onClick=${() => { this.setState({ e: null }); go('accueil', null, true); }}>${L('Retour à l’accueil', 'Back home')}<//><//></div>` : this.props.children; }
}
function App() {
  useStore(); const [r, setR] = useState(readRoute()), p = Store.prefs;
  useEffect(() => { const f = () => { window._navs = (window._navs || 0) + 1; setR(readRoute()); window.scrollTo(0, 0); }; window._navs = window._navs || 0; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useLayoutEffect(() => { const d = document.documentElement; d.lang = p.lang; if (p.theme === 'auto') delete d.dataset.app; else d.dataset.app = p.theme; d.dataset.size = p.scoreSize; d.dataset.dense = p.density; d.dataset.calm = p.motion ? '' : '1'; }, [p]);
  const name = SCREENS[r.name] ? r.name : 'accueil', S = SCREENS[name], tab = TAB[name], focus = name === 'match' || name === 'new';
  return html`<div class=${cx('app', focus && 'focus')}>
    <nav class="nav" aria-label=${L('Navigation principale', 'Main navigation')}><div class="logo" aria-hidden="true"><${Logo} s=${34} /><b>Scoreboard</b></div><${Btn} kind="pri" class="navnew" i="plus" onClick=${() => openSetup()}>${L('Nouvelle partie', 'New game')}<//>${NAV().map(([k, i, t]) => html`<button type="button" key=${k} aria-current=${tab === k ? 'page' : null} onClick=${() => go(k)}><${Icon} n=${i} s=${23} /><span>${t}</span></button>`)}<button type="button" class="navset" aria-current=${name === 'reglages' ? 'page' : null} onClick=${() => go('reglages')}><${Icon} n="settings" s=${23} /><span>${L('Réglages', 'Settings')}</span></button><claude-share class="navshare"></claude-share></nav>
    <main key=${name + r.id}><${Guard} key=${name + r.id}><${S} id=${r.id} key=${r.id} /><//></main>
    ${name !== 'match' && name !== 'accueil' && name !== 'new' && html`<${MiniBar} />`}</div><${Overlays} />`;
}
function boot() {
  Store.load();
  // Retour sur l'écran quitté si l'appli vient d'être rechargée (mise à jour, onglet purgé)
  const ui = lsGet('sb:ui'); if (!location.hash && ui && Date.now() - ui.at < 30 * 60000 && ['match', 'new'].includes(ui.h.slice(1).split('-')[0])) swapHash(ui.h);
  const keep = () => lsSet('sb:ui', { h: location.hash || '#accueil', at: Date.now() });
  window.addEventListener('hashchange', keep); window.addEventListener('pagehide', keep); document.addEventListener('visibilitychange', keep);
  ReactDOM.createRoot(document.getElementById('root')).render(html`<${App} />`);
  Store.connect(); initFiles();
}
boot();
