// Interfaz de la app
{
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = STORE;
  const CLUBS = ['Driver', 'Madera 3', 'Madera 5', 'Híbrido', 'Hierro 4', 'Hierro 5', 'Hierro 6', 'Hierro 7', 'Hierro 8', 'Hierro 9', 'PW', 'GW', 'SW', 'LW', 'Putter'];
  const AREAS = { salida: 'Salida (drive)', hierros: 'Hierros', corto: 'Chip y pitch', bunker: 'Bunker', putt: 'Putt', estrategia: 'Cancha / estrategia' };
  const unit = () => S.db.profile.unit || 'm';
  const fmtD = m => m == null || isNaN(m) ? '–' : unit() === 'yd' ? Math.round(m / 0.9144) : Math.round(m);
  const U = () => unit() === 'yd' ? 'yd' : 'm';
  const fmt = (v, d = 0, suf = '') => v == null || isNaN(v) ? '–' : v.toFixed(d) + suf;
  const sign = v => v == null || isNaN(v) ? '–' : Math.abs(v) < 0.05 ? 'par' : (v > 0 ? '+' : '') + v.toFixed(1);
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const dlg = $('#dlg'), dlgBody = $('#dlgbody');
  const openDlg = html => { dlgBody.innerHTML = html; dlg.showModal(); };

  // ---------- GPS ----------
  let me = null, watch = null;
  function startGPS() {
    if (watch != null || !navigator.geolocation) return;
    watch = navigator.geolocation.watchPosition(p => {
      me = { xy: GEO.toXY(p.coords.latitude, p.coords.longitude), acc: p.coords.accuracy };
      if (window.Course3D.setMe) Course3D.setMe(me.xy);
      renderGPS();
    }, e => { if (!me || !me.xy) { me = { err: e.message || 'sin señal' }; renderGPS(); } }, { enableHighAccuracy: true, maximumAge: 3000 });
  }
  // Metros del centro al frente y al fondo del green, vistos desde donde está el jugador
  function greenDepth(h, from) {
    const base = COURSE.holes.find(x => x.n === h.n), g = COURSE_MAP.greens.find(x => x.h === h.n), L = GEO.dist(from, h.green);
    if (!g || L < 1) return [0, 0];
    const u = [(h.green[0] - from[0]) / L, (h.green[1] - from[1]) / L], P = g.p.map(p => [p[0] - base.green[0], p[1] - base.green[1]]);
    let f = 0, b = 0;
    P.forEach((p, i) => { // cruces del contorno con la línea jugador-centro
      const q = P[(i + 1) % P.length], s0 = p[0] * u[1] - p[1] * u[0], s1 = q[0] * u[1] - q[1] * u[0];
      if (s0 > 0 === s1 > 0) return;
      const t = s0 / (s0 - s1), d = (p[0] + (q[0] - p[0]) * t) * u[0] + (p[1] + (q[1] - p[1]) * t) * u[1];
      f = Math.max(f, -d); b = Math.max(b, d);
    });
    return [Math.min(f, L), b];
  }
  function gpsBlock(h) {
    if (!me) return `<p class="mute">Activando GPS… (en la cancha muestra la distancia al green)</p>`;
    if (!me.xy) return `<p class="mute">GPS no disponible${me.err ? ': ' + esc(me.err) : ''}. Funciona cuando la app se abre desde su dirección web segura (https).</p>`;
    const d = GEO.dist(me.xy, h.green);
    if (d > 2000) return `<p class="mute">Estás a ${(d / 1000).toFixed(1)} km de la cancha. Las distancias aparecen al llegar.</p>`;
    const [f, b] = greenDepth(h, me.xy);
    return `<div class="dist"><div><span class="mute">Frente</span><b>${fmtD(d - f)}</b></div><div class="c"><span class="mute">Centro</span><b>${fmtD(d)}</b></div><div><span class="mute">Fondo</span><b>${fmtD(d + b)}</b></div></div><p class="mute">Precisión GPS ±${Math.round(me.acc)} m · distancias en ${U()}</p>`;
  }
  function renderGPS() { document.querySelectorAll('[data-gps]').forEach(el => { const h = S.holes().find(x => x.n == el.dataset.gps); if (h) el.innerHTML = gpsBlock(h); }); }

  // ---------- Navegación ----------
  let view = 'cancha';
  function go(v) {
    view = v;
    document.querySelectorAll('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    ({ cancha: renderCancha, ronda: renderRonda, practica: renderPractica, progreso: renderProgreso, consejos: renderConsejos })[v]();
    if (v === 'cancha' && Course3D.resize) setTimeout(Course3D.resize, 0);
    if (v === 'cancha' || v === 'ronda') startGPS();
    window.scrollTo(0, 0);
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); });

  // ---------- Cancha ----------
  let selHole = null;
  function renderCancha() {
    const H = S.holes();
    $('#holebar').innerHTML = H.map(h => `<button class="hb ${selHole === h.n ? 'on' : ''}" data-h="${h.n}">${h.n}<small>Par ${h.par}</small></button>`).join('');
    const h = H.find(x => x.n === selHole);
    if (!h) {
      const par = H.reduce((a, x) => a + x.par, 0), yds = H.reduce((a, x) => a + x.yds, 0);
      $('#holeinfo').innerHTML = `<h2>9 hoyos · par ${par}</h2><p class="mute">${fmtD(yds * 0.9144)} ${U()} desde el tee azul. Tocá un hoyo para verlo de cerca. Arrastrá con un dedo para girar y con dos para acercar.</p>
      <div class="card"><b>Ubicación de los hoyos</b><p class="mute">Tees, greens, bunkers, agua y árboles salen del plano del club, ubicado sobre la foto satelital. Si algo no coincide en la cancha, parate en el tee azul o en el centro del green, abrí el hoyo y tocá "Marcar con GPS".</p></div>`;
      return;
    }
    const P = Course3D.path(h), real = P.slice(1).reduce((a, p, i) => a + GEO.dist(P[i], p), 0);
    $('#holeinfo').innerHTML = `<div class="row" style="align-items:flex-end"><div><h2>Hoyo ${h.n}</h2><p class="mute">Par ${h.par} · ${fmtD(h.yds * 0.9144)} ${U()} desde azules · dificultad ${h.si} de 9</p><p class="mute">Blancas ${fmtD(h.card.blancas * 0.9144)} · rojas ${fmtD(h.card.rojas * 0.9144)} ${U()}</p></div><div class="big" style="text-align:right;flex:none">${h.par}</div></div>
      <div class="card" data-gps="${h.n}">${gpsBlock(h)}</div>
      <div class="card"><b>Ajustar este hoyo</b><p class="mute">Distancia en el mapa: ${fmtD(real)} ${U()}${h.edited ? ' · ajustado por vos' : ' · según el plano del club'}</p>
        <div class="grid2"><button class="sec" data-mark="tee">Marcar tee con GPS</button><button class="sec" data-mark="green">Marcar green con GPS</button></div>
        <button class="link" data-reset="${h.n}" style="margin-top:10px">Volver a la posición original</button></div>`;
  }
  $('#holebar').addEventListener('click', e => {
    const b = e.target.closest('[data-h]'); if (!b) return;
    const n = +b.dataset.h; selHole = selHole === n ? null : n;
    Course3D.drawHoles(S.holes(), selHole); Course3D.focus(S.holes().find(h => h.n === selHole)); renderCancha();
  });
  $('#holeinfo').addEventListener('click', e => {
    const m = e.target.closest('[data-mark]'), r = e.target.closest('[data-reset]');
    if (m) {
      if (!me || !me.xy) return openDlg(`<h2>Sin GPS</h2><p>Para marcar el ${m.dataset.mark} hace falta el GPS del teléfono, con la app abierta desde su dirección web.</p><button>Entendido</button>`);
      S.editHole(selHole, { [m.dataset.mark]: me.xy.map(v => Math.round(v * 10) / 10), edited: true });
    }
    if (r) S.resetHole(+r.dataset.reset);
    if (m || r) { Course3D.drawHoles(S.holes(), selHole); renderCancha(); }
  });
  $('#b-all').onclick = () => { selHole = null; Course3D.drawHoles(S.holes(), null); Course3D.focus(null); renderCancha(); };
  $('#b-mode').onclick = e => { const m = Course3D.mode === 'maqueta' ? 'sat' : 'maqueta'; e.target.textContent = m === 'maqueta' ? 'Ver satélite' : 'Ver maqueta'; Course3D.setMode(m); };
  let exagT; $('#exag').oninput = e => { Course3D.exag = +e.target.value; clearTimeout(exagT); exagT = setTimeout(Course3D.applyExag, 90); };

  // ---------- Ronda ----------
  let cur = null, curHole = 1;
  const active = () => S.db.rounds.find(r => r.open);
  const roundLen = () => S.db.profile.lastLen === 18 ? 18 : 9;
  const firstEmpty = r => (r.holes.find(h => !h.strokes) || r.holes[0]).n;
  const lenSeg = () => `<div class="seg" role="group" aria-label="Cantidad de hoyos">${[9, 18].map(n => `<button type="button" data-len="${n}" class="${roundLen() === n ? 'on' : ''}" aria-pressed="${roundLen() === n}">${n} hoyos</button>`).join('')}</div>`;
  function setLen(b) {
    S.db.profile.lastLen = +b.dataset.len; S.save();
    document.querySelectorAll('[data-len]').forEach(x => { const on = +x.dataset.len === roundLen(); x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
  }
  function newRound(dateStr) {
    const holes = S.blankHoles(1, roundLen());
    const d = dateStr ? new Date(dateStr + 'T12:00') : new Date();
    cur = S.addRound({ date: d.toISOString(), kind: 'ronda', holes, open: true }); curHole = 1;
  }
  // Golpes del hoyo: [{club, xy, dist, sid}]. La distancia de un golpe se mide al registrar el siguiente.
  const curClub = () => S.db.profile.lastClub || 'Driver';
  function registerShot(c) {
    const club = curClub(), xy = me && me.xy ? me.xy : null;
    c.shots = c.shots || [];
    const prev = c.shots[c.shots.length - 1];
    if (prev && prev.xy && xy && prev.club !== 'Putter' && prev.dist == null) {
      prev.dist = GEO.dist(prev.xy, xy);
      prev.sid = S.uid(); S.addShots([{ club: prev.club, dist: prev.dist, round: cur.id, hole: c.n, src: 'gps', date: new Date().toISOString(), ref: prev.sid }]);
    }
    c.shots.push({ club, xy });
    c.strokes = (c.strokes || 0) + 1;
    if (club === 'Putter') c.putts = (c.putts || 0) + 1;
    autoGir(c);
    // la salida de un par 4/5 con madera o driver se usa para el fairway; el resto lo marca él
    return xy;
  }
  function undoShot(c) {
    const last = (c.shots || []).pop(); if (!last) return;
    const prev = c.shots[c.shots.length - 1];
    if (prev && prev.sid) { S.delShotRef(prev.sid); delete prev.dist; delete prev.sid; }
    c.strokes = Math.max(0, (c.strokes || 0) - 1);
    if (last.club === 'Putter') c.putts = Math.max(0, (c.putts || 0) - 1);
    autoGir(c);
  }
  function closeHole(c) { // último golpe sin medir: hasta el centro del green
    const last = (c.shots || []).slice(-1)[0];
    if (last && last.xy && last.club !== 'Putter' && last.dist == null) {
      const g = S.holeAt(c.n).green;
      last.dist = GEO.dist(last.xy, g); last.sid = S.uid();
      S.addShots([{ club: last.club, dist: last.dist, round: cur.id, hole: c.n, src: 'gps', date: new Date().toISOString(), ref: last.sid }]);
    }
  }
  function renderRonda() {
    cur = active();
    const el = $('#v-ronda');
    if (!cur) {
      const past = S.db.rounds.slice().reverse();
      el.innerHTML = `<h2>Ronda</h2><p class="mute">Cargá la tarjeta hoyo por hoyo mientras jugás, o después en casa.</p>
        <div style="margin:14px 0 10px">${lenSeg()}</div>
        <div class="grid2"><button id="r-new">Empezar ronda ahora</button><button class="sec" id="r-later">Cargar una ronda pasada</button></div>
        <p class="mute" id="cloudline">${esc(cloudLine())}</p>
        <h3>Rondas anteriores</h3><div class="list">${past.length ? past.map(r => { const t = r.holes.reduce((a, h) => a + h.strokes, 0), p = r.holes.reduce((a, h) => a + (h.strokes ? h.par : 0), 0);
          return `<div class="card"><div><b>${new Date(r.date).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })}</b> ${r.demo ? '<span class="mute">(ejemplo)</span>' : ''}<br><span class="mute">${r.holes.filter(h => h.strokes).length} hoyos · ${t} golpes · ${sign(t - p)} · ${r.holes.reduce((a, h) => a + (h.putts || 0), 0)} putts</span></div><div class="row" style="flex:none"><button class="sec" data-open="${r.id}">Abrir</button><button class="link" data-del="${r.id}">Borrar</button></div></div>`; }).join('') : '<p class="mute">Todavía no hay rondas.</p>'}</div>`;
      return;
    }
    const last = cur.holes.length; curHole = Math.min(curHole, last);
    const h = S.holeAt(curHole), c = cur.holes.find(x => x.n === curHole), shots = c.shots || [];
    const tot = cur.holes.reduce((a, x) => a + x.strokes, 0), totPar = cur.holes.reduce((a, x) => a + (x.strokes ? x.par : 0), 0);
    const club = curClub(), part = (a, b) => cur.holes.reduce((s, x) => s + (x.n >= a && x.n <= b ? x.strokes : 0), 0) || '–';
    el.innerHTML = `<div class="row"><h2 style="margin:0">Hoyo ${curHole} · par ${h.par}</h2><div style="text-align:right;flex:none"><b>${tot}</b> <span class="mute">${tot ? (tot === totPar ? 'par' : (tot > totPar ? '+' : '') + (tot - totPar)) : ''}</span></div></div>
      ${last > 9 ? `<p class="mute">${curHole > 9 ? `Segunda vuelta: es el hoyo ${h.n} de la cancha. ` : ''}Ida ${part(1, 9)} · Vuelta ${part(10, 18)}</p>` : ''}
      <div class="hscroll" id="holes" style="padding:10px 0">${cur.holes.map(x => `<button class="hb ${x.n === curHole ? 'on' : ''}" data-go="${x.n}">${x.n}<small>${x.strokes || '·'}</small></button>`).join('')}</div>
      <div class="card" data-gps="${h.n}">${gpsBlock(h)}</div>
      <button id="shot" class="shotbtn">Registrar golpe<small>${esc(club)} · golpe ${(c.strokes || 0) + 1}</small></button>
      <div class="hscroll clubs" id="clubs">${CLUBS.map(k => `<button class="hb ${k === club ? 'on' : ''}" data-club="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <div class="card">
        <div class="row"><b>Golpes en este hoyo: ${c.strokes || 0}</b>${shots.length ? '<button class="link" id="undo" style="flex:none">Deshacer último</button>' : ''}</div>
        ${shots.length ? `<ol class="shots">${shots.map((s, i) => `<li><span>${esc(s.club)}</span><span class="mute">${s.dist != null ? fmtD(s.dist) + ' ' + U() : s.club === 'Putter' ? '' : !s.xy ? 'sin GPS' : i === shots.length - 1 ? 'midiendo…' : ''}</span></li>`).join('')}</ol>` : '<p class="mute">Parado junto a la bola, elegí el palo y tocá Registrar golpe. La distancia se calcula cuando registrás el golpe siguiente.</p>'}
      </div>
      <details class="card"><summary><b>Corregir tarjeta y detalles</b></summary>
        <div class="step"><span>Golpes</span><button class="sec" data-inc="strokes:-1">−</button><output>${c.strokes || 0}</output><button class="sec" data-inc="strokes:1">+</button></div>
        <div class="step"><span>Putts</span><button class="sec" data-inc="putts:-1">−</button><output>${c.putts}</output><button class="sec" data-inc="putts:1">+</button></div>
        ${h.par >= 4 ? `<label>Salida</label><div class="seg">${[['left', '← Izquierda'], ['hit', 'Fairway'], ['right', 'Derecha →']].map(([k, t]) => `<button data-fw="${k}" class="${c.fairway === k ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
        <label>Detalles</label>
        <div class="grid3"><button class="tog ${c.gir ? 'on' : ''}" data-tog="gir" aria-pressed="${!!c.gir}">Green en reg.</button><button class="tog ${c.sand ? 'on' : ''}" data-tog="sand" aria-pressed="${!!c.sand}">Bunker</button><button class="tog ${c.pen ? 'on' : ''}" data-inc="pen:1">Penalidad${c.pen ? ' ×' + c.pen : ''}</button></div>
      </details>
      <div class="grid2"><button class="sec" id="prev" ${curHole === 1 ? 'disabled' : ''}>← ${curHole === 1 ? 'Anterior' : 'Hoyo ' + (curHole - 1)}</button>${curHole < last ? `<button class="sec" id="next">Hoyo ${curHole + 1} →</button>` : '<button class="sec" id="finish">Terminar ronda</button>'}</div>
      ${curHole === 9 && last === 9 ? '<button class="sec" id="more" style="width:100%;margin-top:10px">Seguir con otros 9 hoyos</button>' : ''}
      ${last > 9 && curHole >= 9 && curHole < last ? '<button class="sec" id="finish" style="width:100%;margin-top:10px">Terminar la ronda acá</button>' : ''}
      <button class="link" id="cancel" style="margin-top:14px">Descartar esta ronda</button>`;
    if (openDetails) el.querySelector('details').open = true;
    const chips = el.querySelector('#holes'), on = chips.querySelector('.on'); chips.scrollLeft = on.offsetLeft - chips.offsetLeft - (chips.clientWidth - on.offsetWidth) / 2;
    const sel = el.querySelector('#clubs .on'); if (sel) sel.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
  let openDetails = false;
  function autoGir(c) { if (c.girAuto) c.gir = c.strokes > 0 && c.strokes - c.putts <= c.par - 2; }
  $('#v-ronda').addEventListener('toggle', e => { if (e.target.tagName === 'DETAILS') openDetails = e.target.open; }, true);
  $('#v-ronda').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.len) return setLen(t);
    if (t.id === 'r-new') { newRound(); return renderRonda(); }
    if (t.id === 'r-later') return openDlg(`<h2>Cargar ronda pasada</h2><label for="rd">Fecha</label><input id="rd" type="date" value="${today()}" max="${today()}"><label>Cantidad de hoyos</label>${lenSeg()}<div class="grid2" style="margin-top:14px"><button value="cancel" class="sec">Cancelar</button><button id="rd-ok">Empezar</button></div>`);
    if (t.dataset.del) return openDlg(`<h2>¿Borrar la ronda?</h2><p>No se puede deshacer.</p><div class="grid2"><button class="sec">Cancelar</button><button class="warn" data-delok="${t.dataset.del}">Borrar</button></div>`);
    if (t.dataset.open) { const r = S.db.rounds.find(x => x.id === t.dataset.open); r.open = true; S.updateRound(); curHole = 1; return renderRonda(); }
    const c = cur && cur.holes.find(x => x.n === curHole); if (!c) return;
    if (t.dataset.go) { closeHole(c); curHole = +t.dataset.go; }
    if (t.dataset.club) { S.db.profile.lastClub = t.dataset.club; }
    if (t.id === 'shot') { registerShot(c); if (navigator.vibrate) navigator.vibrate(30); }
    if (t.id === 'undo') undoShot(c);
    if (t.dataset.inc) { const [k, d] = t.dataset.inc.split(':'); c[k] = Math.max(0, (c[k] || 0) + +d); if (k === 'pen' && c.pen > 3) c.pen = 0; autoGir(c); }
    if (t.dataset.fw) c.fairway = c.fairway === t.dataset.fw ? null : t.dataset.fw;
    if (t.dataset.tog) { c[t.dataset.tog] = !c[t.dataset.tog]; if (t.dataset.tog === 'gir') c.girAuto = false; }
    if (t.id === 'prev') { closeHole(c); curHole--; }
    if (t.id === 'next' || t.id === 'finish') {
      closeHole(c);
      if (t.id === 'next') curHole++; else { delete cur.open; S.updateRound(); go('progreso'); return; }
    }
    if (t.id === 'more') { closeHole(c); cur.holes.push(...S.blankHoles(10, 18)); curHole = 10; }
    if (t.id === 'cancel') return openDlg(`<h2>¿Descartar la ronda?</h2><p>Se borra todo lo cargado en esta ronda.</p><div class="grid2"><button class="sec">Seguir jugando</button><button class="warn" data-delok="${cur.id}">Descartar</button></div>`);
    S.updateRound(); renderRonda();
  });

  // Botones dentro de los diálogos
  dlg.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.len) return setLen(t);
    if (t.id === 'rd-ok') { newRound($('#rd').value); dlg.close(); renderRonda(); }
    if (t.dataset.delok) { S.delRound(t.dataset.delok); dlg.close(); renderRonda(); }
    if (t.dataset.delp) { S.delPractice(t.dataset.delp); dlg.close(); renderPractica(); }
  });

  // ---------- Práctica ----------
  function renderPractica() {
    const area = S.db.profile.lastArea || 'putt', P = S.db.practice.slice().reverse();
    $('#v-practica').innerHTML = `<h2>Sesión de práctica</h2><p class="mute">Anotá qué practicaste y cómo te fue. Los consejos usan esto para ver si estás practicando lo que más hace falta.</p>
      <form id="pf" class="card">
        <div class="grid2"><div><label for="p-date">Fecha</label><input id="p-date" type="date" value="${today()}" max="${today()}"></div><div><label for="p-min">Minutos</label><input id="p-min" type="number" inputmode="numeric" value="30" min="5" step="5"></div></div>
        <label for="p-area">Qué practicó</label><select id="p-area">${Object.entries(AREAS).map(([k, v]) => `<option value="${k}" ${k === area ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <label for="p-drill">Ejercicio</label><select id="p-drill"></select>
        <div class="grid2"><div><label for="p-tries">Intentos</label><input id="p-tries" type="number" inputmode="numeric" min="0" placeholder="20"></div><div><label for="p-ok">Aciertos</label><input id="p-ok" type="number" inputmode="numeric" min="0" placeholder="12"></div></div>
        <label for="p-dist">Distancias (opcional): palo y metros de cada golpe</label>
        <div class="row"><select id="p-club">${CLUBS.slice(0, -1).map(k => `<option>${k}</option>`).join('')}</select><input id="p-dist" inputmode="decimal" placeholder="120, 125, 118"></div>
        <label for="p-notes">Notas</label><input id="p-notes" placeholder="Sensaciones, qué ajustó…">
        <button style="margin-top:14px;width:100%">Guardar sesión</button>
      </form>
      <h3>Sesiones anteriores</h3><div class="list">${P.length ? P.map(p => `<div class="card"><div><b>${AREAS[p.area] || esc(p.area)}</b> · ${p.min} min ${p.demo ? '<span class="mute">(ejemplo)</span>' : ''}<br><span class="mute">${new Date(p.date).toLocaleDateString('es-AR')}${p.tries ? ` · ${p.ok || 0}/${p.tries} (${Math.round(100 * (p.ok || 0) / p.tries)}%)` : ''}${p.drill ? ' · ' + esc(p.drill) : ''}</span></div><button class="link" data-dp="${p.id}" style="flex:none">Borrar</button></div>`).join('') : '<p class="mute">Todavía no hay sesiones.</p>'}</div>`;
    const fill = () => { const a = $('#p-area').value, d = S.DRILLS[a]; $('#p-drill').innerHTML = '<option value="">Libre</option>' + (d ? d.items.map(i => `<option>${esc(i)}</option>`).join('') : ''); };
    fill(); $('#p-area').onchange = fill;
    $('#pf').onsubmit = e => {
      e.preventDefault();
      const a = $('#p-area').value; S.db.profile.lastArea = a;
      S.addPractice({ date: new Date($('#p-date').value + 'T12:00').toISOString(), area: a, min: +$('#p-min').value || 0, drill: $('#p-drill').value, tries: +$('#p-tries').value || 0, ok: +$('#p-ok').value || 0, notes: $('#p-notes').value });
      const ds = $('#p-dist').value.split(/[ ,;]+/).map(parseFloat).filter(v => v > 0);
      const k = unit() === 'yd' ? 0.9144 : 1;
      if (ds.length) S.addShots(ds.map(v => ({ club: $('#p-club').value, dist: v * k, src: 'practica', date: new Date().toISOString() })));
      renderPractica();
    };
    $('#v-practica .list').onclick = e => { const b = e.target.closest('[data-dp]'); if (b) openDlg(`<h2>¿Borrar la sesión?</h2><div class="grid2"><button class="sec">Cancelar</button><button class="warn" data-delp="${b.dataset.dp}">Borrar</button></div>`); };
  }

  // ---------- Progreso ----------
  function chart(rounds) {
    const R = rounds.map(r => { const H = r.holes.filter(h => h.strokes); return H.length ? { d: new Date(r.date), v: H.reduce((a, h) => a + h.strokes, 0) * 9 / H.length } : null; }).filter(Boolean);
    if (R.length < 2) return '<p class="mute">El gráfico aparece con 2 rondas o más.</p>';
    const max = Math.max(...R.map(x => x.v)), min = Math.min(...R.map(x => x.v)), lo = Math.max(0, min - 6);
    const last = R[R.length - 1], prev = R[R.length - 2], diff = last.v - prev.v;
    return `<div class="charthead"><span class="mute">Golpes cada 9 hoyos</span><span><b>${Math.round(last.v)}</b> <span class="mute">${diff ? (diff < 0 ? '▼ ' : '▲ ') + Math.abs(diff).toFixed(0) + ' vs anterior' : 'igual que la anterior'}</span></span></div>
      <div class="bars" role="img" aria-label="Golpes cada 9 hoyos por ronda">${R.map((x, i) => `<div><b>${Math.round(x.v)}</b><span class="col"><i class="${i === R.length - 1 ? 'now' : ''}" style="height:${(15 + 85 * (x.v - lo) / (max - lo || 1)).toFixed(0)}%"></i></span><span>${x.d.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })}</span></div>`).join('')}</div>
      <p class="mute">Barra más baja es mejor. En verde, la última ronda.</p>`;
  }
  function renderProgreso() {
    const R = S.db.rounds.filter(r => !r.open), s = S.holeStats(R), last5 = S.holeStats(R.slice(-5)), A = S.advice(), b = A.b, cs = S.clubStats();
    const k = (lbl, v, sub) => `<div class="kpi"><span>${lbl}</span><b>${v}</b><span>${sub || ''}</span></div>`;
    const cmp = (lbl, v, ref, suf, lowerBetter) => { if (v == null) return ''; const max = Math.max(v, ref) * 1.25 || 1; return `<tr><td>${lbl}</td><td class="n">${v.toFixed(suf === '%' ? 0 : 1)}${suf}</td><td class="n mute">${ref.toFixed(suf === '%' ? 0 : 1)}${suf}</td><td style="width:35%"><div class="bar"><i style="width:${100 * v / max}%;background:${(lowerBetter ? v <= ref : v >= ref) ? '#2f8a4f' : '#e5402a'}"></i><em style="left:${100 * ref / max}%"></em></div></td></tr>`; };
    $('#v-progreso').innerHTML = `<h2>${R.length ? `Promedio: ${sign(s.toPar9)} cada 9 hoyos` : 'Progreso'}</h2>
      ${R.length ? '' : '<p class="mute">Cargá una ronda o tocá Ajustes > Datos de ejemplo para ver cómo se ve.</p>'}
      <div class="kpis">${k('Rondas', R.length, s.holes + ' hoyos')}${k('Últimas 5', sign(last5.toPar9), 'sobre el par / 9 hoyos')}${k('Putts', fmt(s.putts9, 1), 'cada 9 hoyos')}${k('Fairways', fmt(s.fir, 0, '%'), 'pares 4 y 5')}${k('Greens en regulación', fmt(s.gir, 0, '%'))}${k('Salva el par', fmt(s.scramble, 0, '%'), 'tras errar el green')}</div>
      <h3>Evolución</h3><div class="card">${chart(R.slice(-8))}</div>
      ${b ? `<h3>Comparado con jugadores de hándicap ${S.db.profile.hcp}</h3><div class="card scroll"><table><thead><tr><th>Estadística</th><th class="n">Él</th><th class="n">Ref.</th><th></th></tr></thead><tbody>
        ${cmp('Fairways', s.fir, b.fir, '%')}${cmp('Greens en regulación', s.gir, b.gir, '%')}${cmp('Salva el par', s.scramble, b.scramble, '%')}${cmp('Putts por green en reg.', s.puttsGir, b.puttsGir, '', true)}${cmp('Tres-putts / 9 hoyos', s.threePutt9, b.threePutt9, '', true)}${cmp('Penalidades / 9 hoyos', s.pen9, b.pen9, '', true)}${cmp('Sale del bunker y salva', s.sandSave, b.sandSave, '%')}
      </tbody></table><p class="mute">Barra verde: igual o mejor que la referencia (línea). Roja: hay margen para mejorar.</p></div>` : ''}
      <h3>Promedio por tipo de hoyo</h3><div class="grid3">${k('Par 3', sign(s.par3))}${k('Par 4', sign(s.par4))}${k('Par 5', sign(s.par5))}</div>
      <h3>Distancia por palo</h3><div class="card">${cs.length ? `<table><thead><tr><th>Palo</th><th class="n">Promedio</th><th class="n">Máx.</th><th class="n">±</th><th class="n">Golpes</th></tr></thead><tbody>${cs.map(c => `<tr><td>${esc(c.club)}</td><td class="n"><b>${fmtD(c.avg)}</b></td><td class="n">${fmtD(c.max)}</td><td class="n">${fmtD(c.sd)}</td><td class="n">${c.n}</td></tr>`).join('')}</tbody></table><p class="mute">En ${U()}. "±" es la dispersión: cuanto más chica, más consistente.</p>` : '<p class="mute">Se llena con los golpes marcados con GPS, las distancias de práctica o un archivo de launch monitor (Ajustes > Importar).</p>'}</div>`;
  }

  // ---------- Consejos ----------
  function renderConsejos() {
    const A = S.advice(), el = $('#v-consejos');
    if (!A.ready) { el.innerHTML = `<h2>Consejos de práctica</h2><p>Hacen falta al menos 9 hoyos cargados para saber en qué conviene enfocarse.</p><button id="go-r" style="width:100%">Cargar una ronda</button>`; $('#go-r').onclick = () => go('ronda'); return; }
    if (!A.top.length) { el.innerHTML = `<h2>Todo en línea con su hándicap</h2><p>Sus números están a la altura de un hándicap ${S.db.profile.hcp} en todas las áreas. Buen momento para bajar el hándicap en Ajustes y apuntar más alto.</p>`; return; }
    el.innerHTML = `<h2>Prioridad: ${esc(A.top[0].area)}</h2><p class="mute">Según sus últimas ${Math.min(10, S.db.rounds.length)} rondas, comparado con jugadores de hándicap ${S.db.profile.hcp}.</p>
      ${A.top.map((g, i) => `<div class="card ${i === 0 ? 'pri' : ''}"><h3>${i + 1}. ${esc(g.area)}</h3><p>${esc(g.why)}.</p>
        <p class="mute">Tiempo sugerido: ${g.suggest}% de la práctica${A.total ? ` · el último mes le dedicó ${g.share}% (${g.practiced} min)` : ''}</p>
        <div class="bar"><i style="width:${g.suggest}%;background:#e5402a"></i>${A.total ? `<em style="left:${g.share}%"></em>` : ''}</div>
        <b style="display:block;margin-top:10px">Ejercicios</b><ol>${g.items.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>`).join('')}
      <div class="card"><b>Cómo se calcula</b><p class="mute">Se mide qué tan lejos está cada área de lo típico para su hándicap y se ordenan de mayor a menor diferencia. El resto del tiempo (alrededor de 20%) conviene repartirlo entre lo que ya hace bien, para no perderlo.</p></div>`;
  }

  // ---------- Copia en la nube ----------
  const cloudLine = () => { const s = NUBE.status(); return s.on || s.lost ? s.text : ''; };
  function cloudBlock() {
    const s = NUBE.status();
    return `<p class="mute" id="s-cloudtxt">${esc(s.text)}</p>` + (!NUBE.configured ? '' : s.on
      ? `<div class="grid2"><button type="button" class="sec" id="s-sync">Guardar ahora</button><button type="button" class="link" id="s-out">Desconectar</button></div>`
      : `<button type="button" class="sec" id="s-in" style="width:100%">Conectar</button>`);
  }
  function bindCloud() {
    const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
    on('#s-sync', () => NUBE.sync());
    on('#s-in', loginDlg);
    on('#s-out', () => { if (!$('#s-out').dataset.sure) { $('#s-out').dataset.sure = 1; $('#s-out').textContent = 'Tocá otra vez para desconectar'; return; } NUBE.logout(); });
  }
  function loginDlg() {
    dlg.close();
    openDlg(`<h2>Conectar la copia</h2><p class="mute">Se hace una sola vez por equipo. Si es un teléfono nuevo, al entrar aparecen las rondas guardadas.</p>
      <label for="c-mail">Email</label><input id="c-mail" type="email" autocomplete="username" autocapitalize="off">
      <label for="c-pass">Contraseña</label><input id="c-pass" type="password" autocomplete="current-password">
      <p class="mute" id="c-msg" role="status"></p>
      <div class="grid2"><button type="button" class="sec" id="c-no">Cancelar</button><button type="button" id="c-ok">Entrar</button></div>`);
    const enter = async () => {
      const mail = $('#c-mail').value.trim(), pass = $('#c-pass').value, say = t => { if ($('#c-msg')) $('#c-msg').textContent = t; };
      if (!mail || !pass) return say('Completá el email y la contraseña.');
      $('#c-ok').disabled = true; say('Conectando…');
      try {
        const r = await NUBE.login(mail, pass);
        if ($('#c-msg')) dlg.close();
        openDlg(r === 'ok' ? '<h2>Listo</h2><p>La copia en la nube quedó activada. Desde ahora se guarda sola.</p><button>Entendido</button>'
          : '<h2>Conectado, falta copiar</h2><p>La cuenta es correcta, pero todavía no se pudo guardar en la nube. Se vuelve a intentar solo; en Ajustes se ve cómo va.</p><button>Entendido</button>');
      } catch (e) {
        if ($('#c-ok')) $('#c-ok').disabled = false;
        say(/INVALID|NOT_FOUND|MISSING/.test(e.code) && !/API.key/i.test(e.code) ? 'El email o la contraseña no coinciden.' : /TOO_MANY/.test(e.code) ? 'Demasiados intentos. Esperá unos minutos.' : e.code === 'RED' ? 'No hay conexión. Probá con señal.' : 'No se pudo entrar (' + e.code + ').');
      }
    };
    $('#c-ok').onclick = enter; $('#c-no').onclick = () => dlg.close();
    $('#c-mail').onkeydown = $('#c-pass').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); enter(); } };
  }
  NUBE.onchange = () => {
    const l = $('#cloudline'), b = $('#s-cloud'); if (l) l.textContent = cloudLine();
    if (b) { b.innerHTML = cloudBlock(); bindCloud(); }
  };
  // Llegaron datos de otro equipo: se refresca la pantalla, salvo que esté escribiendo una práctica
  NUBE.ondata = () => { if (view === 'cancha') { Course3D.drawHoles(S.holes(), selHole); renderCancha(); } else if (view !== 'practica') ({ ronda: renderRonda, progreso: renderProgreso, consejos: renderConsejos })[view](); };

  // ---------- Ajustes ----------
  $('#gear').onclick = () => {
    const p = S.db.profile;
    openDlg(`<h2>Ajustes</h2>
      <div class="grid2"><div><label for="s-hcp">Hándicap</label><input id="s-hcp" type="number" inputmode="numeric" min="0" max="54" value="${p.hcp}"></div>
      <div><label for="s-unit">Distancias en</label><select id="s-unit"><option value="m">metros</option><option value="yd" ${unit() === 'yd' ? 'selected' : ''}>yardas</option></select></div></div>
      <h3>Importar de dispositivos</h3>
      <p class="mute">Launch monitor (Garmin R10, Rapsodo, Mevo, etc.) o reloj: exportá el archivo CSV y elegilo acá. Tiene que tener una columna de palo y una de distancia (carry o total).</p>
      <div class="row"><select id="s-csvu"><option value="m">CSV en metros</option><option value="yd">CSV en yardas</option></select><input id="s-csv" type="file" accept=".csv,.txt"></div>
      <h3>Copia en la nube</h3><div id="s-cloud">${cloudBlock()}</div>
      <h3>Copia en un archivo</h3>
      <div class="grid2"><button type="button" class="sec" id="s-exp">Guardar copia</button><label class="btn sec" style="margin:0;text-align:center;color:var(--ink)">Restaurar copia<input id="s-imp" type="file" accept=".json" hidden></label></div>
      <h3>Datos de ejemplo</h3>
      <div class="grid2"><button type="button" class="sec" id="s-demo">Cargar ejemplo</button><button type="button" class="sec" id="s-clear">Quitar ejemplo</button></div>
      <p class="mute" id="s-msg"></p>
      <button style="width:100%;margin-top:12px" id="s-ok">Guardar ajustes</button>
      <p class="mute">Imagen satelital: Esri World Imagery. Relieve: AWS Terrain Tiles (Mapzen). Límite de la cancha: © OpenStreetMap.</p>`);
    bindCloud();
    const msg = t => $('#s-msg').textContent = t;
    $('#s-ok').onclick = () => { const p = S.db.profile; p.hcp = Math.max(0, Math.min(54, +$('#s-hcp').value || 18)); p.unit = $('#s-unit').value; S.save(); go(view); };
    $('#s-demo').onclick = () => { S.seedDemo(); msg('Listo: 6 rondas, distancias y prácticas de ejemplo.'); };
    $('#s-clear').onclick = () => { S.clearDemo(); msg('Se quitaron los datos de ejemplo.'); };
    $('#s-exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([S.exportJSON()], { type: 'application/json' })); a.download = `golf-copia-${today()}.json`; a.click(); };
    $('#s-imp').onchange = async e => { try { S.importJSON(await e.target.files[0].text()); msg('Copia restaurada.'); } catch (err) { msg('No se pudo leer: ' + err.message); } };
    $('#s-csv').onchange = async e => { try { const n = S.importCSV(await e.target.files[0].text(), $('#s-csvu').value); msg(`Se importaron ${n} golpes.`); } catch (err) { msg('No se pudo importar: ' + err.message); } };
  };

  // ---------- Inicio ----------
  if (active()) curHole = firstEmpty(active()); // sigue donde quedó
  go('cancha');
  Course3D.init($('#map3d'), t => $('#mapstatus').textContent = t).catch(e => { $('#mapstatus').textContent = 'No se pudo abrir la vista 3D en este equipo.'; console.error(e); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
}
