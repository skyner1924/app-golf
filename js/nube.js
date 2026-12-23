// Copia automática en la nube (Firestore, por REST). La app trabaja siempre con lo guardado en el
// teléfono; esto sube los cambios cuando hay señal y baja lo que falte.
// Cada ronda, práctica y golpe es un documento: { j: contenido en JSON, m: hora del cambio, x: borrado, t: hora del servidor }.
// Si el mismo dato cambió en dos equipos, queda el cambio más nuevo. Que algo falte en el teléfono nunca lo borra de la nube:
// solo se borra lo que se borró a propósito.
(function () {
  const S = STORE, C = window.NUBE_CONFIG || {}, KEY = 'golf.nube', NOW = () => Date.now();
  const configured = !!(C.projectId && C.apiKey);
  const DOCS = `projects/${C.projectId}/databases/(default)/documents`, API = `https://firestore.googleapis.com/v1/${DOCS}`;
  let st; // { uid, email, refresh, linked, cursor, last, items: { clave: { h, m, d, x } } }
  try { st = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { st = {}; }
  if (S.fresh) { st.items = {}; st.cursor = null; st.linked = false; } // manda lo que hay en la nube
  st.items = st.items || {};
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  const logged = () => configured && !!st.refresh;

  let token = null, tokenEnd = 0, busy = null, again = false, state = '', timer = null, session = 0;
  const N = window.NUBE = { configured, onchange: () => {}, ondata: () => {} };
  const set = s => { state = s; N.onchange(); };

  function hash(s) { // cyrb53
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  // Anota qué cambió desde la última vez (funciona sin señal)
  function mark() {
    const now = NOW(), items = S.cloudItems(), del = S.db.deleted || {};
    Object.entries(items).forEach(([k, j]) => {
      const e = st.items[k], h = hash(j);
      if (!e) st.items[k] = { h, m: st.linked ? now : 0, d: 1 };
      else if (e.x || e.h !== h) st.items[k] = { h, m: now, d: 1 };
    });
    Object.entries(del).forEach(([k, t]) => { if (!items[k] && !(st.items[k] || {}).x) st.items[k] = { x: 1, m: t, d: 1 }; });
    // Falta en el teléfono sin haberlo borrado: volver a bajar todo
    Object.keys(st.items).forEach(k => { if (!items[k] && !st.items[k].x) { delete st.items[k]; st.cursor = null; } });
    keep();
  }
  const dirty = () => Object.keys(st.items).filter(k => st.items[k].d);

  // ---------- Red ----------
  class Fail extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }
  async function post(url, body, headers = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000), txt = typeof body === 'string' ? body : JSON.stringify(body);
    try {
      const r = await fetch(url, { method: 'POST', body: txt, headers, signal: ctl.signal, keepalive: document.hidden && txt.length < 5e4 });
      const d = await r.json().catch(() => null);
      if (!r.ok) { const er = ((Array.isArray(d) ? d[0] : d) || {}).error || {}; throw new Fail(String(er.message || er.status || r.status), r.status); }
      return d;
    } catch (e) { throw e instanceof Fail ? e : new Fail('RED', 0); } finally { clearTimeout(t); }
  }
  async function auth() {
    if (token && NOW() < tokenEnd) return token;
    const mine = session;
    const d = await post(`https://securetoken.googleapis.com/v1/token?key=${C.apiKey}`, 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(st.refresh), { 'Content-Type': 'application/x-www-form-urlencoded' });
    if (mine !== session) throw new Fail('SESION', 0);
    token = d.id_token; tokenEnd = NOW() + (+d.expires_in - 120) * 1000; st.refresh = d.refresh_token; keep();
    return token;
  }
  const call = async (path, body) => post(path, body, { Authorization: 'Bearer ' + await auth(), 'Content-Type': 'application/json' });

  // ---------- Bajar y subir ----------
  async function pull(mine) {
    const PAGE = 300, parent = `usuarios/${st.uid}`;
    // Se repasan los últimos 2 minutos por si otro equipo subió algo en el mismo momento
    let at = st.cursor ? [{ timestampValue: new Date(Date.parse(st.cursor) - 12e4).toISOString() }] : null, changed = false;
    for (;;) {
      const q = { from: [{ collectionId: 'datos' }], orderBy: [{ field: { fieldPath: 't' } }, { field: { fieldPath: '__name__' } }], limit: PAGE };
      if (at) q.startAt = { values: at, before: at.length === 1 };
      const rows = (await call(`${API}/${parent}:runQuery`, { structuredQuery: q })).map(r => r.document).filter(Boolean);
      if (mine !== session) throw new Fail('SESION', 0);
      if (rows.length) {
        mark(); // lo que se haya tocado mientras bajaba
        rows.forEach(doc => {
          const k = doc.name.split('/').pop(), f = doc.fields, m = +f.m.integerValue, e = st.items[k], x = !!(f.x && f.x.booleanValue);
          if (e && e.m >= m) return;
          const j = S.cloudApply(k, x ? null : f.j.stringValue);
          st.items[k] = x ? { x: 1, m } : { h: hash(j), m };
          if (!e || x || e.h !== st.items[k].h) changed = true;
        });
        if (changed) S.cloudDone();
        const last = rows[rows.length - 1];
        st.cursor = last.fields.t.timestampValue; keep();
        at = [{ timestampValue: st.cursor }, { referenceValue: last.name }];
      }
      if (rows.length < PAGE) break;
    }
    if (changed) N.ondata();
  }
  async function push(mine) {
    mark();
    for (let ks; (ks = dirty().slice(0, 100)).length;) {
      const items = S.cloudItems(), sent = {};
      const writes = ks.map(k => {
        const e = st.items[k]; if (!e.m) e.m = NOW();
        sent[k] = e;
        return { update: { name: `${DOCS}/usuarios/${st.uid}/datos/${k}`, fields: { j: { stringValue: e.x ? '' : items[k] }, m: { integerValue: String(e.m) }, x: { booleanValue: !!e.x } } }, updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }] };
      });
      await call(`${API}:commit`, { writes });
      if (mine !== session) throw new Fail('SESION', 0);
      mark(); // si algo cambió mientras subía, queda pendiente
      ks.forEach(k => { if (st.items[k] === sent[k]) { delete sent[k].d; if (sent[k].x) S.cloudForget(k); } });
      keep();
    }
  }

  const LOST = /TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|INVALID_GRANT/;
  function sync() {
    if (!logged()) return Promise.resolve();
    if (busy) { again = true; return busy; }
    clearTimeout(timer); timer = null;
    const mine = session;
    set('sync');
    busy = (async () => {
      try {
        mark(); await pull(mine); st.linked = true; keep(); await push(mine);
        st.last = NOW(); keep(); state = 'ok';
      } catch (e) {
        if (mine !== session) return;
        if (e.status === 401) token = null;
        if (LOST.test(e.code)) { st.refresh = null; token = null; st.lost = true; keep(); state = 'lost'; }
        else if (e.status === 0) state = 'offline';
        else { state = 'error'; console.warn('Copia en la nube:', e.code); }
        if (state !== 'lost') later(60000);
      } finally {
        busy = null; N.onchange();
        if (again) { again = false; later(4000); }
      }
    })();
    return busy;
  }
  function later(ms) { if (!logged() || timer) return; timer = setTimeout(() => { timer = null; sync(); }, ms); }

  let markT;
  S.onsave = () => { if (!configured || !st.uid) return; clearTimeout(markT); markT = setTimeout(mark, 800); if (busy) again = true; else later(5000); };
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => {
    if (!st.uid) return;
    if (document.hidden) { mark(); if (dirty().length) sync(); } else sync();
  });

  // ---------- Para la interfaz ----------
  N.sync = sync;
  N.login = async (email, pass) => {
    const d = await post(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${C.apiKey}`, { email, password: pass, returnSecureToken: true }, { 'Content-Type': 'application/json' });
    session++;
    if (busy) await busy; // la sesión anterior termina sin tocar nada
    if (st.uid !== d.localId) st = { items: {} };
    Object.assign(st, { uid: d.localId, email, refresh: d.refreshToken }); delete st.lost; keep();
    token = d.idToken; tokenEnd = NOW() + (+d.expiresIn - 120) * 1000;
    await sync();
    return state;
  };
  N.logout = () => { session++; clearTimeout(timer); timer = null; token = null; st = { items: {} }; keep(); set(''); };
  N.status = () => {
    if (!configured) return { on: false, text: 'La copia en la nube todavía no está activada.' };
    if (st.lost) return { on: false, lost: true, text: 'La copia en la nube se desconectó. Volvé a entrar en Ajustes.' };
    if (!logged()) return { on: false, text: 'Sin conectar. Los datos quedan solo en este equipo.' };
    const when = st.last ? new Date(st.last).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : null;
    const tail = when ? ` Última copia: ${when}.` : '';
    const text = state === 'sync' ? 'Guardando en la nube…' : state === 'offline' ? 'Sin señal. Se guarda en el teléfono y se sube solo cuando vuelva.' + tail
      : state === 'error' ? 'No se pudo guardar en la nube. Se vuelve a intentar solo.' + tail : when ? `Guardado en la nube: ${when}.` : 'Conectado.';
    return { on: true, email: st.email, state, text };
  };
  if (logged()) sync();
})();
