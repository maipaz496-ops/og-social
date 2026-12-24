/* ÖG — Modo local (sin Supabase). Se activa con OG_LOCAL = true en config.js.
   Imita las partes de supabase-js que usa la app y guarda todo SOLO en este teléfono (IndexedDB).
   Expone: ogCreateLocalDb */
function ogCreateLocalDb() {
  const uuid = () => crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  const now = () => new Date().toISOString();
  const copy = v => v === undefined ? null : JSON.parse(JSON.stringify(v));

  /* ---------- Guardado ---------- */
  let tables = {}, idb = null, saving = Promise.resolve();
  const files = new Map();      // "bucket/ruta" → { id, url }
  const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const write = fn => new Promise((ok, no) => {
    const t = idb.transaction('kv', 'readwrite');
    fn(t.objectStore('kv'));
    t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('No se pudo guardar en el teléfono.'));
  });
  const swap = (text, from, to) => { files.forEach(f => { text = text.split(f[from]).join(f[to]); }); return text; };

  const ready = (async () => {
    // Las copias rápidas guardan direcciones de fotos que solo valen mientras la app está abierta
    Object.keys(localStorage).filter(k => k.startsWith('og_swr_')).forEach(k => localStorage.removeItem(k));
    const open = indexedDB.open('og-local', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    idb = await req(open);
    const store = idb.transaction('kv').objectStore('kv');
    const [keys, values] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
    let text = '{}';
    keys.forEach((k, i) => {
      if (k === 'tables') text = values[i];
      else files.set(k.slice(5), { id: 'oglocal:' + values[i].id + ':', url: URL.createObjectURL(values[i].blob) });
    });
    tables = JSON.parse(swap(text, 'id', 'url'));
  })();

  const save = () => (saving = saving.catch(() => {}).then(() => write(s => s.put(swap(JSON.stringify(tables), 'url', 'id'), 'tables'))));
  const rows = t => tables[t] || (tables[t] = []);

  /* ---------- Consultas ---------- */
  const DEFAULTS = {
    posts: { image_url: null, views: 0, audio_url: null, audio_title: null, audio_link: null },
    loors: { views_count: 0, thumbnail_url: null, audio_url: null, audio_link: null, hashtags: [] },
    og_profiles: { bio: '', avatar_url: null, pronouns: '', website: '', gender: '', is_private: false, is_verified: false, verified_type: null, verified_at: null },
    messages: { reply_to_id: null, reply_to_snippet: null }
  };
  const CHILDREN = { posts: [['likes', 'post_id'], ['comments', 'post_id']], highlights: [['highlight_items', 'highlight_id']],
    loors: [['loor_likes', 'loor_id'], ['loor_saves', 'loor_id'], ['loor_comments', 'loor_id']] };
  const like = (v, p) => new RegExp('^' + String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'is').test(v == null ? '' : v);

  class Query {
    constructor(t) { this.t = t; this.f = []; this.o = []; this.op = 'select'; }
    select(_, opts) { this.count = opts && opts.count; this.head = opts && opts.head; this.back = true; return this; }
    insert(v) { this.op = 'insert'; this.v = v; return this; }
    upsert(v, o) { this.op = 'upsert'; this.v = v; this.key = ((o && o.onConflict) || 'id').split(',').map(s => s.trim()); return this; }
    update(v) { this.op = 'update'; this.v = v; return this; }
    delete() { this.op = 'delete'; return this; }
    w(fn) { this.f.push(fn); return this; }
    eq(k, v) { return this.w(r => String(r[k]) === String(v)); }
    neq(k, v) { return this.w(r => String(r[k]) !== String(v)); }
    in(k, v) { const s = new Set(v.map(String)); return this.w(r => s.has(String(r[k]))); }
    is(k, v) { return this.w(r => (r[k] === undefined ? null : r[k]) === v); }
    gt(k, v) { return this.w(r => r[k] > v); }
    gte(k, v) { return this.w(r => r[k] >= v); }
    lt(k, v) { return this.w(r => r[k] < v); }
    lte(k, v) { return this.w(r => r[k] <= v); }
    ilike(k, v) { return this.w(r => like(r[k], v)); }
    match(o) { Object.keys(o).forEach(k => this.eq(k, o[k])); return this; }
    or(text) {
      const parts = text.split(',').map(p => /^([a-z_]+)\.(ilike|eq)\.(.*)$/s.exec(p)).filter(Boolean);
      return this.w(r => parts.some(p => p[2] === 'eq' ? String(r[p[1]]) === p[3] : like(r[p[1]], p[3])));
    }
    order(k, o) { this.o.push([k, o && o.ascending === false ? -1 : 1]); return this; }
    limit(n) { this.a = this.a || 0; this.b = this.a + n; return this; }
    range(a, b) { this.a = a; this.b = b + 1; return this; }
    single() { this.one = 'must'; return this; }
    maybeSingle() { this.one = 'may'; return this; }
    then(ok, no) { return this.run().then(ok, no); }
    catch(no) { return this.run().catch(no); }

    async run() {
      try {
        await ready;
        const all = rows(this.t), hit = r => this.f.every(fn => fn(r));
        let out;
        if (this.op === 'insert' || this.op === 'upsert') {
          out = [].concat(this.v).map(v => {
            const old = this.op === 'upsert' && all.find(r => this.key.every(k => r[k] === v[k]));
            if (old) return Object.assign(old, copy(v));
            const r = Object.assign({ id: uuid(), created_at: now() }, copy(DEFAULTS[this.t] || {}), copy(v));
            all.push(r);
            return r;
          });
        } else {
          out = all.filter(hit);
          if (this.op === 'update') out.forEach(r => Object.assign(r, copy(this.v)));
          if (this.op === 'delete') {
            const gone = new Set(out), ids = new Set(out.map(r => r.id));
            tables[this.t] = all.filter(r => !gone.has(r));
            (CHILDREN[this.t] || []).forEach(([t, k]) => { tables[t] = rows(t).filter(r => !ids.has(r[k])); });
          }
        }
        if (this.op !== 'select') await save();
        const count = this.count ? out.length : null;
        if (this.head || (this.op !== 'select' && !this.back)) return { data: null, count, error: null };
        out = out.slice().sort((x, y) => {
          for (const [k, d] of this.o) { if (x[k] === y[k]) continue; return (x[k] > y[k] ? 1 : -1) * d; }
          return 0;
        });
        if (this.b !== undefined) out = out.slice(this.a, this.b);
        if (this.one) {
          if (!out.length && this.one === 'must') return { data: null, count, error: { code: 'PGRST116', message: 'No se encontró.' } };
          return { data: out.length ? copy(out[0]) : null, count, error: null };
        }
        return { data: copy(out), count, error: null };
      } catch (e) { return { data: null, count: null, error: { code: 'local', message: e.message } }; }
    }
  }

  /* ---------- Funciones del servidor ---------- */
  const RPC = {
    toggle_like(p) {
      const same = r => r.post_id === p.p_post_id && r.user_id === p.p_user_id, had = rows('likes').some(same);
      if (had) tables.likes = rows('likes').filter(r => !same(r));
      else rows('likes').push({ id: uuid(), post_id: p.p_post_id, user_id: p.p_user_id, created_at: now() });
      return { liked: !had, count: rows('likes').filter(r => r.post_id === p.p_post_id).length };
    },
    register_post_view(p) { const r = rows('posts').find(x => x.id === p.p_post_id); if (r) r.views = (r.views || 0) + 1; return null; },
    increment_loor_views(p) { const r = rows('loors').find(x => x.id === p.target_loor_id); if (r) r.views_count = (r.views_count || 0) + 1; return null; },
    set_account_private(p) { const r = rows('og_profiles').find(x => x.id === user.id); if (r) r.is_private = p.p_private; return null; },
    is_verification_admin() { return false; }
  };

  /* ---------- Cuenta de este teléfono ---------- */
  let uid = localStorage.getItem('og_local_uid');
  if (!uid) { uid = uuid(); localStorage.setItem('og_local_uid', uid); }
  const user = { id: uid, email: '', user_metadata: { username: 'mi_usuario', full_name: 'Mi perfil' }, identities: [] };
  const inside = () => localStorage.getItem('og_local_out') !== '1';
  const session = () => inside() ? { user, access_token: 'local' } : null;
  const listeners = [];
  const emit = ev => listeners.forEach(fn => setTimeout(() => fn(ev, session()), 0));
  const noAccount = { message: 'No disponible: la app está en modo local, sin servidor.' };
  const enter = async () => { await ready; localStorage.removeItem('og_local_out'); emit('SIGNED_IN'); return { data: { user, session: session() }, error: null }; };
  const refuse = async () => ({ data: {}, error: noAccount });

  const channel = () => { const c = { on: () => c, subscribe: fn => { if (fn) setTimeout(() => fn('SUBSCRIBED'), 0); return c; },
    track: async () => 'ok', send: async () => 'ok', unsubscribe: async () => 'ok', presenceState: () => ({}) }; return c; };

  return {
    from: t => new Query(t),
    rpc: async (name, args) => {
      try {
        await ready;
        if (!RPC[name]) return { data: null, error: noAccount };
        const data = RPC[name](args || {});
        await save();
        return { data, error: null };
      } catch (e) { return { data: null, error: { message: e.message } }; }
    },
    channel, removeChannel: async () => 'ok',
    functions: { invoke: refuse },
    auth: {
      getSession: async () => { await ready; return { data: { session: session() }, error: null }; },
      getUser: async () => ({ data: { user: inside() ? user : null }, error: null }),
      getUserIdentities: async () => ({ data: { identities: [] }, error: null }),
      onAuthStateChange: fn => { listeners.push(fn); return { data: { subscription: { unsubscribe() {} } } }; },
      signOut: async () => { localStorage.setItem('og_local_out', '1'); emit('SIGNED_OUT'); return { error: null }; },
      enterLocal: enter,
      signUp: refuse, signInWithPassword: refuse, signInWithOAuth: refuse, linkIdentity: refuse, updateUser: refuse, exchangeCodeForSession: refuse
    },
    storage: {
      from: bucket => ({
        upload: async (path, body, opts) => {
          try {
            await ready;
            const key = bucket + '/' + path, id = uuid();
            const blob = new Blob([body], { type: (opts && opts.contentType) || body.type || '' });
            await write(s => s.put({ id, blob }, 'file:' + key));
            files.set(key, { id: 'oglocal:' + id + ':', url: URL.createObjectURL(blob) });
            return { data: { path, fullPath: key }, error: null };
          } catch (e) { return { data: null, error: { message: e.message } }; }
        },
        getPublicUrl: path => { const f = files.get(bucket + '/' + path); return { data: { publicUrl: f ? f.url : '' } }; },
        createSignedUrl: async path => { const f = files.get(bucket + '/' + path); return f ? { data: { signedUrl: f.url }, error: null } : { data: null, error: noAccount }; },
        remove: async paths => {
          await ready;
          await write(s => paths.forEach(p => s.delete('file:' + bucket + '/' + p)));
          return { data: [], error: null };
        }
      })
    }
  };
}

/* Pantalla de entrada sin cuentas: un solo botón */
document.addEventListener('DOMContentLoaded', () => {
  if (!OG_LOCAL) return;
  const panel = document.getElementById('authWelcomePanel');
  const b = document.createElement('button');
  b.className = 'primary';
  b.textContent = 'Entrar';
  b.onclick = () => db.auth.enterLocal();
  panel.replaceChildren(b);
});
