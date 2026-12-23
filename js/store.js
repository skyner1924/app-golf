// Datos, estadísticas y motor de consejos. Todo queda guardado en el teléfono; js/nube.js hace la copia en la nube.
(function () {
  const KEY = 'golf.v1';
  const blank = () => ({ rounds: [], practice: [], shots: [], holeEdits: {}, profile: { hcp: 18 }, deleted: {} });
  let db;
  const fresh = !localStorage.getItem(KEY); // equipo sin datos: nuevo, o el teléfono los borró
  try { db = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { db = blank(); }
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
  const save = () => { write(); if (STORE.onsave) STORE.onsave(); };
  const byDate = (a, b) => new Date(a.date) - new Date(b.date);
  const drop = (kind, list, gone) => list.filter(x => { if (!gone(x)) return true; if (!isDemo(x)) db.deleted[kind + '_' + x.id] = Date.now(); return false; });
  const isDemo = x => x.demo || x.src === 'demo';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  // Versiones anteriores podían repetir una clave al importar muchos golpes juntos
  { const seen = new Set(); db.shots.forEach(s => { if (!s.id || seen.has(s.id)) s.id = uid(); seen.add(s.id); }); }

  // Hoyos con las correcciones que haga el usuario
  function holes() {
    return COURSE.holes.map(h => Object.assign({}, h, db.holeEdits[h.n] || {}));
  }

  // La cancha tiene 9 hoyos: del 10 al 18 se juegan otra vez los mismos
  const courseN = n => (n - 1) % COURSE.holes.length + 1;
  const holeAt = n => holes().find(h => h.n === courseN(n));
  const blankHoles = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ n: from + i, par: holeAt(from + i).par, strokes: 0, putts: 0, gir: false, girAuto: true, fairway: null, pen: 0, sand: false }));

  // ---------- Copia en la nube: cada dato con su clave ----------
  const KIND = { r: 'rounds', p: 'practice', s: 'shots' };
  const LOCAL = ['lastClub', 'lastArea', 'lastLen']; // elecciones de pantalla, propias de cada equipo
  const meta = () => JSON.stringify({ profile: Object.fromEntries(Object.entries(db.profile).filter(([k]) => !LOCAL.includes(k)).sort()), holeEdits: db.holeEdits });
  function cloudItems() {
    const o = { meta: meta() };
    Object.entries(KIND).forEach(([k, list]) => db[list].forEach(x => { if (x.id && !isDemo(x)) o[k + '_' + x.id] = JSON.stringify(x); }));
    return o;
  }
  function cloudApply(key, json) { // json null = borrado en otro equipo
    delete db.deleted[key];
    if (key === 'meta') {
      const d = JSON.parse(json); Object.assign(db.profile, d.profile); db.holeEdits = d.holeEdits || {};
      return meta();
    }
    const list = db[KIND[key[0]]], id = key.slice(2), i = list.findIndex(x => x.id === id);
    if (json == null) { if (i >= 0) list.splice(i, 1); return null; }
    const x = JSON.parse(json);
    if (i >= 0) list[i] = x; else list.push(x);
    return JSON.stringify(x);
  }

  // ---------- Estadísticas ----------
  const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
  const pct = (a, f) => a.length ? 100 * a.filter(f).length / a.length : null;

  function holeStats(rounds) {
    const H = rounds.flatMap(r => r.holes.filter(h => h.strokes > 0).map(h => Object.assign({ date: r.date }, h)));
    const par4p = H.filter(h => h.par >= 4);
    const missGir = H.filter(h => !h.gir);
    const sandH = H.filter(h => h.sand);
    const gir = H.filter(h => h.gir);
    const per9 = n => H.length ? n * 9 / H.length : null;
    const byPar = p => avg(H.filter(h => h.par === p).map(h => h.strokes - p));
    return {
      holes: H.length,
      rounds: rounds.length,
      toPar9: per9(H.reduce((s, h) => s + h.strokes - h.par, 0)),
      putts9: per9(H.reduce((s, h) => s + (h.putts || 0), 0)),
      fir: pct(par4p.filter(h => h.fairway), h => h.fairway === 'hit'),
      missL: pct(par4p.filter(h => h.fairway), h => h.fairway === 'left'),
      missR: pct(par4p.filter(h => h.fairway), h => h.fairway === 'right'),
      gir: pct(H, h => h.gir),
      scramble: pct(missGir, h => h.strokes <= h.par),
      sandSave: pct(sandH, h => h.strokes <= h.par),
      puttsGir: avg(gir.map(h => h.putts || 0)),
      threePutt9: per9(H.filter(h => (h.putts || 0) >= 3).length),
      pen9: per9(H.reduce((s, h) => s + (h.pen || 0), 0)),
      par3: byPar(3), par4: byPar(4), par5: byPar(5)
    };
  }

  // Distancias por palo: golpes marcados con GPS + importados (launch monitor)
  function clubStats() {
    const m = {};
    db.shots.forEach(s => { if (s.club && s.dist > 0) (m[s.club] = m[s.club] || []).push(s.dist); });
    return Object.entries(m).map(([club, d]) => {
      const a = avg(d), sd = Math.sqrt(avg(d.map(v => (v - a) ** 2)));
      return { club, n: d.length, avg: a, max: Math.max(...d), sd };
    }).sort((x, y) => y.avg - x.avg);
  }

  // ---------- Consejos ----------
  // Referencias aproximadas de jugadores amateur según hándicap (por 9 hoyos),
  // tomadas de promedios publicados de estadísticas amateur (Shot Scope, Arccos).
  function bench(hcp) {
    const t = Math.min(Math.max(hcp, 0), 36) / 36; // 0 = scratch, 1 = hcp 36
    const L = (a, b) => a + (b - a) * t;
    return { fir: L(62, 35), gir: L(65, 8), scramble: L(60, 10), puttsGir: L(1.85, 2.15), threePutt9: L(0.3, 1.8), pen9: L(0.2, 1.6), sandSave: L(50, 8) };
  }

  const DRILLS = {
    salida: { area: 'Salida (drive)', items: ['Puerta de tees: 2 tees a 1 m del palo, 20 golpes pasando entre ellos', 'Fairway imaginario: elegir dos referencias a 30 m de ancho y anotar cuántas de 15 caen adentro', 'Media velocidad: 10 drives al 70% buscando contacto centrado'] },
    hierros: { area: 'Golpes al green (hierros)', items: ['Escalera de distancias: 3 bolas a 80, 100, 120 y 140 m con distintos palos', 'Toalla detrás de la bola (20 cm): pegar sin tocarla para mejorar el contacto', 'Juego de 9 greens: 9 golpes a distintos blancos, contar cuántos quedan a menos de 10 m'] },
    corto: { area: 'Juego corto (chip y pitch)', items: ['Reloj de chips: 8 bolas alrededor del green, objetivo dejar 5 a menos de 1 paso', 'Arriba y abajo: 10 chips + emboque, anotar cuántos salen en 2 golpes', 'Un palo, tres vuelos: con el sand wedge, bajo, medio y alto al mismo hoyo'] },
    bunker: { area: 'Bunker', items: ['Línea en la arena: 10 golpes entrando siempre en la línea, 5 cm detrás de la bola', 'Salir y quedar: 10 bolas, contar cuántas quedan en el green'] },
    putt: { area: 'Putt', items: ['Escalera de lag: putts de 6, 9 y 12 m, que pasen el hoyo y queden a menos de 1 m', 'Círculo de 1 m: 6 bolas alrededor del hoyo, repetir hasta embocar las 6 seguidas', 'Puerta de tees en el putter para centrar el golpe: 20 putts de 2 m'] },
    estrategia: { area: 'Estrategia en la cancha', items: ['En hoyos con penalidad, salir con el palo que asegura el fairway aunque quede más lejos', 'Apuntar al centro del green, no a la bandera, cuando la bandera está cerca del borde'] }
  };

  function advice() {
    const R = db.rounds.slice(-10); // últimas 10 rondas
    const s = holeStats(R), b = bench(db.profile.hcp || 18);
    if (s.holes < 9) return { ready: false, s };
    const gaps = [];
    const push = (key, gap, why) => { if (gap > 0) gaps.push({ key, gap, why }); };
    if (s.fir != null) push('salida', (b.fir - s.fir) / b.fir, `Fairways: ${s.fir.toFixed(0)}% (referencia ${b.fir.toFixed(0)}%)` + (s.missL > s.missR + 15 ? ', falla más a la izquierda' : s.missR > s.missL + 15 ? ', falla más a la derecha' : ''));
    if (s.gir != null) push('hierros', (b.gir - s.gir) / Math.max(b.gir, 10), `Greens en regulación: ${s.gir.toFixed(0)}% (referencia ${b.gir.toFixed(0)}%)`);
    if (s.scramble != null) push('corto', (b.scramble - s.scramble) / Math.max(b.scramble, 10), `Salva el par después de errar el green ${s.scramble.toFixed(0)}% de las veces (referencia ${b.scramble.toFixed(0)}%)`);
    if (s.puttsGir != null || s.threePutt9 != null) push('putt', Math.max(((s.puttsGir || 0) - b.puttsGir) / 0.3, ((s.threePutt9 || 0) - b.threePutt9) / 1.5), `${(s.putts9 || 0).toFixed(1)} putts cada 9 hoyos y ${(s.threePutt9 || 0).toFixed(1)} tres-putts (referencia ${b.threePutt9.toFixed(1)})`);
    if (s.sandSave != null) push('bunker', (b.sandSave - s.sandSave) / Math.max(b.sandSave, 10) * 0.7, `Salva el par desde bunker ${s.sandSave.toFixed(0)}% (referencia ${b.sandSave.toFixed(0)}%)`);
    if (s.pen9 != null) push('estrategia', (s.pen9 - b.pen9) / 1.5, `${s.pen9.toFixed(1)} penalidades cada 9 hoyos (referencia ${b.pen9.toFixed(1)})`);
    gaps.sort((x, y) => y.gap - x.gap);

    // Cuánto practica cada área (últimos 30 días)
    const since = Date.now() - 30 * 864e5;
    const mins = {};
    db.practice.filter(p => new Date(p.date) >= since).forEach(p => { mins[p.area] = (mins[p.area] || 0) + (p.min || 0); });
    const total = Object.values(mins).reduce((a, v) => a + v, 0);

    const top = gaps.slice(0, 3).map(g => Object.assign({}, g, DRILLS[g.key], { practiced: mins[g.key] || 0, share: total ? Math.round(100 * (mins[g.key] || 0) / total) : 0 }));
    // Reparto sugerido del tiempo de práctica según la brecha
    const sum = top.reduce((a, g) => a + g.gap, 0) || 1;
    top.forEach(g => { g.suggest = Math.round(70 * g.gap / sum + 10); });
    return { ready: true, s, b, top, mins, total };
  }

  window.STORE = {
    get db() { return db; }, fresh, save, uid, holes, holeAt, courseN, blankHoles, cloudItems, cloudApply,
    cloudDone() { db.rounds.sort(byDate); db.practice.sort(byDate); write(); },
    cloudForget(key) { delete db.deleted[key]; write(); },
    holeStats, clubStats, advice, DRILLS,
    addRound(r) { r.id = uid(); db.rounds.push(r); db.rounds.sort(byDate); save(); return r; },
    updateRound() { save(); },
    delRound(id) { db.rounds = drop('r', db.rounds, r => r.id === id); db.shots = drop('s', db.shots, s => s.round === id); save(); },
    addPractice(p) { p.id = uid(); db.practice.push(p); db.practice.sort(byDate); save(); },
    delPractice(id) { db.practice = drop('p', db.practice, p => p.id === id); save(); },
    addShots(list) { list.forEach(s => { s.id = uid(); db.shots.push(s); }); save(); },
    delShotRef(ref) { db.shots = drop('s', db.shots, s => s.ref === ref); save(); },
    editHole(n, patch) { db.holeEdits[n] = Object.assign(db.holeEdits[n] || {}, patch); save(); },
    resetHole(n) { delete db.holeEdits[n]; save(); },
    exportJSON: () => JSON.stringify(Object.assign({}, db, { deleted: undefined }), null, 1),
    importJSON(txt) { const d = JSON.parse(txt); if (!Array.isArray(d.rounds)) throw new Error('Archivo no válido'); db = Object.assign(blank(), d, { deleted: {} }); save(); },
    // CSV de launch monitor o reloj: columnas con nombres tipo club/palo y carry/total/distancia (m o yd)
    importCSV(txt, unit) {
      const rows = txt.trim().split(/\r?\n/).map(l => l.split(/[;,\t]/).map(c => c.trim().replace(/^"|"$/g, '')));
      const head = rows.shift().map(h => h.toLowerCase());
      const ci = head.findIndex(h => /club|palo/.test(h));
      let di = head.findIndex(h => /carry/.test(h)); if (di < 0) di = head.findIndex(h => /total|dist/.test(h));
      if (ci < 0 || di < 0) throw new Error('No encontré columnas de palo y distancia');
      const k = unit === 'yd' ? 0.9144 : 1;
      const list = rows.map(r => ({ club: r[ci], dist: parseFloat(r[di]) * k, src: 'import', date: new Date().toISOString() })).filter(s => s.club && s.dist > 0);
      this.addShots(list); return list.length;
    },
    seedDemo() {
      // Datos de ejemplo para ver la app funcionando
      const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
      for (let i = 0; i < 6; i++) {
        const d = new Date(Date.now() - (6 - i) * 7 * 864e5);
        const holesR = blankHoles(1, i % 3 === 2 ? 18 : 9).map(h => {
          const gir = Math.random() < 0.28, r = Math.random(), putts = r < .2 ? 1 : r < .85 ? 2 : 3;
          const strokes = h.par + (gir ? putts - 2 : rnd(0, 2)) + (Math.random() < .12 ? 1 : 0);
          return { n: h.n, par: h.par, strokes: Math.max(strokes, 2), putts, gir, fairway: h.par >= 4 ? ['hit', 'left', 'right', 'right'][rnd(0, 3)] : null, pen: Math.random() < .1 ? 1 : 0, sand: Math.random() < .12 };
        });
        db.rounds.push({ id: uid(), date: d.toISOString(), kind: 'ronda', holes: holesR, demo: true });
      }
      const clubs = { Driver: 190, 'Híbrido': 160, 'Hierro 7': 125, 'Hierro 9': 105, PW: 90, SW: 65 };
      Object.entries(clubs).forEach(([c, m]) => { for (let i = 0; i < 8; i++) db.shots.push({ id: uid(), club: c, dist: m + rnd(-15, 12), src: 'demo' }); });
      ['putt', 'salida', 'hierros', 'putt'].forEach((a, i) => db.practice.unshift({ id: uid(), date: new Date(Date.now() - i * 5 * 864e5).toISOString(), area: a, min: 30 + i * 10, drill: '', tries: 20, ok: 9 + i, notes: '', demo: true }));
      db.rounds.sort(byDate); db.practice.sort(byDate); save();
    },
    clearDemo() { db.rounds = db.rounds.filter(r => !r.demo); db.practice = db.practice.filter(p => !p.demo); db.shots = db.shots.filter(s => s.src !== 'demo'); save(); }
  };
})();
