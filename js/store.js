/* StorageService — chaque entité est un document. Écriture locale immédiate et atomique (localStorage),
   puis synchronisation vers la base privée du compte Claude quand elle est disponible.
   En cas de divergence, la version la plus récente d'un document gagne. */
'use strict';
const ALL = [...COLLS, 'meta'];
const PREFS0 = { lang: 'fr', theme: 'auto', date: 'auto', sound: true, haptic: true, motion: true, confetti: true, scoreSize: 'l', density: 'cozy', view: 'live', order: 'pick', chips: null };
const LS = (() => { try { const k = 'sb:probe'; localStorage.setItem(k, '1'); const ok = localStorage.getItem(k) === '1'; localStorage.removeItem(k); return ok ? localStorage : null; } catch { return null; } })();
const lsGet = (k, d = null) => { try { const v = LS && LS.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { if (!LS) return false; try { if (v == null) LS.removeItem(k); else LS.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

const Store = {
  maps: Object.fromEntries(ALL.map(c => [c, new Map()])), lists: {}, ver: 0, subs: new Set(),
  ns: 'local', local: LS ? 'ok' : 'none', cloud: 'off', dirty: new Set(), busy: new Set(), ready: new Set(), failedReads: 0, timer: 0, backoff: 0, refs: null,

  sub: f => { Store.subs.add(f); return () => Store.subs.delete(f); },
  emit() { this.ver++; this.lists = {}; this.subs.forEach(f => f()); },
  key(c, id) { return `sb:${this.ns}:${c}/${id}`; },
  load() {
    this.ns = lsGet('sb:ns', 'local');
    ALL.forEach(c => this.maps[c].clear());
    if (LS) {
      const j = lsGet('sb:journal'); // lot interrompu : on le rejoue en entier
      if (Array.isArray(j)) { j.forEach(([c, d]) => lsSet(this.key(c, d.id), d)); lsSet('sb:journal', null); }
      const pre = `sb:${this.ns}:`;
      for (let i = 0; i < LS.length; i++) {
        const k = LS.key(i); if (!k || !k.startsWith(pre)) continue;
        const [c, id] = k.slice(pre.length).split('/'); if (!this.maps[c] || !id) continue;
        const d = lsGet(k);
        if (d && d.id === id) this.maps[c].set(id, d); else this.corrupt = (this.corrupt || 0) + 1;
      }
    }
    this.emit();
  },
  list(c) { return this.lists[c] || (this.lists[c] = [...this.maps[c].values()].filter(d => !d.deleted)); },
  get(c, id) { const d = id && this.maps[c].get(id); return d && !d.deleted ? d : null; },
  get prefs() { return this._p && this._pv === this.ver ? this._p : (this._pv = this.ver, this._p = { ...PREFS0, ...(this.get('meta', 'prefs') || {}) }); },
  setPrefs(p) { this.put('meta', { ...(this.get('meta', 'prefs') || {}), id: 'prefs', ...p }); },
  stamp(c, d) { const o = this.maps[c].get(d.id); return { ...d, createdAt: d.createdAt || (o && o.createdAt) || Date.now(), updatedAt: Math.max(Date.now(), ((o && o.updatedAt) || 0) + 1) }; },
  put(c, d) { const x = this.stamp(c, d); this.write(c, x); this.mark(c, x.id); this.emit(); return x; },
  putMany(list) { // lot atomique : journal, puis écriture, puis effacement du journal
    const L = list.map(([c, d]) => [c, d.deleted ? { id: d.id, deleted: true, updatedAt: Math.max(Date.now(), ((this.maps[c].get(d.id) || {}).updatedAt || 0) + 1) } : this.stamp(c, d)]);
    const j = lsSet('sb:journal', L);
    L.forEach(([c, d]) => { this.write(c, d); this.mark(c, d.id); });
    if (j) lsSet('sb:journal', null);
    this.emit();
  },
  remove(c, id) { this.putMany([[c, { id, deleted: true }]]); },
  update(c, id, f) { const d = this.get(c, id); if (!d) return null; const n = f(d); return n && n !== d ? this.put(c, n) : d; },
  write(c, d) { this.maps[c].set(d.id, d); if (LS) this.local = lsSet(this.key(c, d.id), d) ? 'ok' : 'full'; },

  /* ----- Base du compte ----- */
  mark(c, id) { this.dirty.add(c + '/' + id); this.pump(400); },
  async connect() {
    if (!(window.claude && window.claude.use)) return;
    this.cloud = 'connecting'; this.emit();
    let db = null, id = null;
    try { const [d, u] = await Promise.all([window.claude.use('db'), window.claude.use('user')]); db = d; id = u ? await u.id() : null; } catch { /* indisponible */ }
    if (!db || !id) { this.cloud = 'off'; this.emit(); return; }
    const owner = lsGet(`sb:${this.ns}:owner`);
    if (!owner) lsSet(`sb:${this.ns}:owner`, id);
    else if (owner !== id) { // autre compte sur le même appareil : espaces séparés
      const all = lsGet('sb:spaces', {}); all[owner] = this.ns;
      const ns = all[id] || 'n' + uid(); all[id] = ns; lsSet('sb:spaces', all); lsSet('sb:ns', ns); this.dirty.clear(); this.load(); lsSet(`sb:${this.ns}:owner`, id);
    }
    this.refs = Object.fromEntries(ALL.map(c => [c, db.collection(`data/users/${id}/sb/${c}`)]));
    this.watchdog = setTimeout(() => { if (this.cloud === 'connecting') { this.cloud = 'late'; this.emit(); } }, 10000);
    ALL.forEach(c => this.refs[c].onSnapshot(s => this.ingest(c, s), () => { this.cloud = 'error'; clearTimeout(this.watchdog); this.emit(); }));
  },
  ingest(c, snap) {
    let ch = false; const seen = new Set(), sure = !snap.metadata.fromCache;
    snap.docs.forEach(s => {
      const r = s.data(); if (!r || r.id !== s.id) return;
      seen.add(s.id);
      const l = this.maps[c].get(s.id), a = r.updatedAt || 0, b = (l && l.updatedAt) || 0;
      if (!l || a > b) { this.write(c, JSON.parse(JSON.stringify(r))); this.dirty.delete(c + '/' + s.id); ch = true; }
      else if (b > a && sure && !s.metadata.hasPendingWrites) this.dirty.add(c + '/' + s.id);
    });
    if (sure) {
      this.maps[c].forEach((d, id) => { if (!seen.has(id)) this.dirty.add(c + '/' + id); });
      this.ready.add(c);
      if (this.ready.size === ALL.length && ['connecting', 'late'].includes(this.cloud)) { this.cloud = 'on'; clearTimeout(this.watchdog); ch = true; }
      this.pump(50);
    }
    if (ch) this.emit();
  },
  pump(ms) { if (!this.refs || this.timer || ['denied', 'error'].includes(this.cloud)) return; this.timer = setTimeout(() => { this.timer = 0; this.flush(); }, Math.max(ms, this.backoff)); },
  flush() {
    for (const k of [...this.dirty]) {
      if (this.busy.size >= 4) break;
      const [c, id] = k.split('/'); if (this.busy.has(k) || !this.ready.has(c)) continue;
      const d = this.maps[c].get(id); if (!d) { this.dirty.delete(k); continue; }
      this.busy.add(k); this.dirty.delete(k);
      this.refs[c].doc(id).set(JSON.parse(JSON.stringify(d))).then(() => { this.backoff = 0; if (this.cloud === 'full') this.cloud = 'on'; }, e => {
        this.dirty.add(k); const code = e && e.code;
        if (code === 'invalid_argument') { this.cloud = JSON.stringify(d).length > 250000 ? 'toobig' : 'denied'; if (this.cloud === 'toobig') this.dirty.delete(k); }
        else if (code === 'quota_exceeded') { this.cloud = 'full'; this.backoff = 60000; }
        else if (['revoked', 'not_granted', 'capability_disabled'].includes(code)) this.cloud = 'error';
        else this.backoff = Math.min(60000, (this.backoff || 1500) * 2);
      }).finally(() => { this.busy.delete(k); if (!this.busy.size || !this.dirty.size) this.emit(); if (this.dirty.size) this.pump(100); });
    }
  },
  // État honnête de la sauvegarde
  status() {
    if (this.cloud === 'on') return this.backoff && this.dirty.size ? 'offline' : this.dirty.size || this.busy.size ? 'syncing' : 'cloud';
    if (this.cloud === 'connecting' || this.cloud === 'late') return this.cloud === 'late' ? 'offline' : 'connecting';
    if (this.cloud === 'full') return 'cloudfull';
    return this.local === 'ok' ? 'device' : this.local === 'full' ? 'full' : 'memory';
  },
  backup() { return { app: 'scoreboard', schema: SCHEMA, exportedAt: new Date().toISOString(), prefs: this.prefs, data: Object.fromEntries(COLLS.map(c => [c, this.list(c).map(d => c === 'matches' ? { ...d, hist: [], redo: [] } : d)])) }; }
};
window.addEventListener('storage', e => { // autre onglet ouvert sur le même appareil
  const pre = `sb:${Store.ns}:`; if (!e.key || !e.key.startsWith(pre) || !e.newValue) return;
  const [c, id] = e.key.slice(pre.length).split('/'); if (!Store.maps[c] || !id) return;
  try { const d = JSON.parse(e.newValue), l = Store.maps[c].get(id); if (!l || (d.updatedAt || 0) > (l.updatedAt || 0)) { Store.maps[c].set(id, d); Store.emit(); } } catch { /* ignoré */ }
});
