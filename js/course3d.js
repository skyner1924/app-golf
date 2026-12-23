// Vista 3D de la cancha.
// Modo "Maqueta" (por defecto): modelo construido con la geometría del plano del club (course-map.js):
//   greens, bunkers, lagunas, tees, fairways, calles, edificios y árboles, sobre el relieve suavizado.
// Modo "Satélite": el mismo terreno con la foto de Esri World Imagery encima.
(function () {
  const MAP = window.COURSE_MAP, S = { xw: MAP.bounds.w, xe: MAP.bounds.e, ys: MAP.bounds.s, yn: MAP.bounds.n };
  S.w = S.xe - S.xw; S.h = S.yn - S.ys;
  const V = window.Course3D = { mode: 'maqueta', exag: 1.5, size: S };
  THREE.ColorManagement.legacyMode = false; // los colores hex se leen como sRGB

  // ---------- Utilidades ----------
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const rand = seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  // Curva cerrada (Catmull-Rom) que pasa por los puntos trazados
  function curve(p, n = 5) {
    const o = [], L = p.length;
    for (let i = 0; i < L; i++) {
      const a = p[(i + L - 1) % L], b = p[i], c = p[(i + 1) % L], d = p[(i + 2) % L];
      for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t; o.push([0, 1].map(j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3))); }
    }
    return o;
  }
  // Distancia con signo a un polígono (negativa adentro)
  function sdist(x, y, P) {
    let m = 1e18, ins = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const ax = P[j][0], ay = P[j][1], bx = P[i][0], by = P[i][1], dx = bx - ax, dy = by - ay;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1), ex = x - ax - t * dx, ey = y - ay - t * dy, d = ex * ex + ey * ey;
      if (d < m) m = d;
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) ins = !ins;
    }
    return ins ? -Math.sqrt(m) : Math.sqrt(m);
  }
  const box = P => P.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
  const mid = P => { const b = box(P); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  const along = (P, step, f) => { let rest = 0; for (let i = 1; i < P.length; i++) { const [ax, ay] = P[i - 1], [bx, by] = P[i], L = Math.hypot(bx - ax, by - ay); let d = rest; for (; d < L; d += step) f(ax + (bx - ax) * d / L, ay + (by - ay) * d / L); rest = d - L; } };

  // Ruido repetible: R = manchas finas, G/B = pendiente para ondas
  function noiseTile() {
    const N = 256, H = new Float32Array(N * N), R = rand(77);
    for (let cells = 8, amp = 1; cells <= 128; cells *= 2, amp *= 0.62) {
      const g = Float32Array.from({ length: cells * cells }, R), k = cells / N;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x * k, fy = y * k, i = fx | 0, j = fy | 0, u = smooth(0, 1, fx - i), v = smooth(0, 1, fy - j), i1 = (i + 1) % cells, j1 = (j + 1) % cells;
        H[y * N + x] += amp * ((g[j * cells + i] * (1 - u) + g[j * cells + i1] * u) * (1 - v) + (g[j1 * cells + i] * (1 - u) + g[j1 * cells + i1] * u) * v);
      }
    }
    let lo = 1e9, hi = -1e9; H.forEach(v => { lo = Math.min(lo, v); hi = Math.max(hi, v); });
    const d = new Uint8Array(N * N * 4), at = (x, y) => (H[((y + N) % N) * N + (x + N) % N] - lo) / (hi - lo);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = at(x, y) * 255; d[i + 1] = clamp(128 + (at(x + 1, y) - at(x - 1, y)) * 700, 0, 255); d[i + 2] = clamp(128 + (at(x, y + 1) - at(x, y - 1)) * 700, 0, 255); d[i + 3] = 255; }
    const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; t.raw = d;
    return t;
  }

  // ---------- Terreno ----------
  const RIVER = curve(MAP.river, 3);
  const NG = 2.8, nW = Math.round(S.w / NG), nH = Math.round(S.h / NG); // distancia al río en grilla gruesa
  const riverGrid = new Float32Array((nW + 1) * (nH + 1));
  for (let j = 0; j <= nH; j++) for (let i = 0; i <= nW; i++) riverGrid[j * (nW + 1) + i] = sdist(S.xw + i * S.w / nW, S.yn - j * S.h / nH, RIVER);
  function bil(A, w, h, fx, fy) { fx = clamp(fx, 0, w - 1.001); fy = clamp(fy, 0, h - 1.001); const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, k = j * w + i; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + w] * (1 - a) + A[k + w + 1] * a) * b; }
  const riverD = (x, y) => bil(riverGrid, nW + 1, nH + 1, (x - S.xw) / S.w * nW, (S.yn - y) / S.h * nH);
  const DEM = MAP.dem, DMIN = Math.min(...DEM.h);
  function demAt(x, y) { // B-spline cúbica: sin quiebres entre celdas
    const fx = (x - DEM.x0) / DEM.step, fy = (DEM.y0 - y) / DEM.step, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const w = t => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6], a = w(u), b = w(v);
    let s = 0; for (let n = 0; n < 4; n++) for (let m = 0; m < 4; m++) s += a[m] * b[n] * DEM.h[(j + n - 1) * DEM.nx + i + m - 1];
    return s;
  }
  const WATER = 0;
  function baseH(x, y) { // terreno sin greens ni bunkers; el agua del río está en 0
    const land = 2.4 + (demAt(x, y) - DMIN) * V.exag;
    const k = smooth(-5, 9, riverD(x, y));
    return -2.6 + (land + 2.6) * k;
  }
  // Mapa de detalle (0,35 m por punto): alturas agregadas por greens, tees, bunkers y lagunas
  const DR = 0.35, dW = Math.round(S.w / DR), dH = Math.round(S.h / DR);
  const detail = new Float32Array(dW * dH);
  const detAt = (x, y) => bil(detail, dW, dH, (x - S.xw) / DR - 0.5, (S.yn - y) / DR - 0.5);
  V.heightAt = (x, y) => baseH(x, y) + (V.mode === 'maqueta' ? detAt(x, y) : 0);

  // Geometría de cada elemento; si el usuario marcó tee o green con GPS, se mueve con él
  function features(holes) {
    const off = {};
    COURSE.holes.forEach(b => { const h = holes.find(x => x.n === b.n) || b; off[b.n] = { g: [h.green[0] - b.green[0], h.green[1] - b.green[1]], t: [h.tee[0] - b.tee[0], h.tee[1] - b.tee[1]], green: b.green }; });
    const mv = (p, o) => p.map(q => [q[0] + o[0], q[1] + o[1]]);
    const near = f => { const o = off[f.h]; if (!o) return [0, 0]; const c = mid(f.p); return Math.hypot(c[0] - o.green[0], c[1] - o.green[1]) < 35 ? o.g : [0, 0]; };
    return {
      greens: MAP.greens.map(f => ({ h: f.h, p: curve(mv(f.p, off[f.h] ? off[f.h].g : [0, 0])) })),
      bunkers: MAP.bunkers.map(f => ({ clear: f.clear, p: curve(mv(f.p, near(f)), 4) })),
      ponds: MAP.ponds.map(f => ({ p: curve(mv(f.p, near(f)), 3) })),
      tees: MAP.tees.map(f => ({ h: f.h, p: curve(mv(f.p, off[f.h] ? off[f.h].t : [0, 0]), 3) })),
      fairways: MAP.fairways.map(f => ({ h: f.h, p: curve(f.p, 4) }))
    };
  }
  function buildDetail(F) {
    detail.fill(0);
    const add = (P, pad, f) => {
      const b = box(P), i0 = Math.max(0, Math.floor((b[0] - pad - S.xw) / DR)), i1 = Math.min(dW - 1, Math.ceil((b[2] + pad - S.xw) / DR)), j0 = Math.max(0, Math.floor((S.yn - b[3] - pad) / DR)), j1 = Math.min(dH - 1, Math.ceil((S.yn - b[1] + pad) / DR));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = S.xw + (i + 0.5) * DR, y = S.yn - (j + 0.5) * DR; detail[j * dW + i] += f(sdist(x, y, P)); }
    };
    F.greens.forEach(g => add(g.p, 7, d => 0.95 * (1 - smooth(-3.5, 6, d))));
    F.tees.forEach(t => add(t.p, 2, d => 0.75 * (1 - smooth(-0.3, 1.7, d))));
    F.bunkers.forEach(b => { const k = b.clear ? 1 : 0.5; add(b.p, 3, d => k * (0.4 * smooth(3, 0.3, d) * smooth(-0.5, 0.3, d) - 1.05 * (1 - smooth(-1.8, 0.2, d)))); });
    F.ponds.forEach(p => add(p.p, 2, d => -0.9 * (1 - smooth(-1.4, 0.9, d))));
  }

  // ---------- Pintura ----------
  function paint(F, holes) {
    const max = Math.min(4096, V.renderer.capabilities.maxTextureSize), k = max / S.h, CW = Math.round(S.w * k), CH = max;
    const c = V.maqCanvas || (V.maqCanvas = canvas(CW, CH)), g = c.getContext('2d'), R = rand(11);
    const X = x => (x - S.xw) * k, Y = y => (S.yn - y) * k;
    const path = (p, close = true) => { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1]))); if (close) g.closePath(); };
    const fill = (p, col) => { path(p); g.fillStyle = col; g.fill(); };
    const line = (p, w, col, close) => { path(p, close); g.lineWidth = w * k; g.strokeStyle = col; g.stroke(); };
    // borde difuso: varias pasadas anchas y transparentes
    const soft = (p, rgb, w, a, close = true) => { for (let i = 4; i >= 1; i--) line(p, w * i / 4 * 2, `rgba(${rgb},${a})`, close); };
    g.lineCap = g.lineJoin = 'round'; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;

    // manchas grandes de ruido, reutilizadas en varias escalas
    const N = 256, nz = canvas(N, N), ng = nz.getContext('2d'), id = ng.createImageData(N, N), raw = V.noise.raw;
    const blot = (rgb, scale, thr, alpha, ox, oy) => {
      for (let i = 0; i < N * N; i++) { const v = clamp((raw[i * 4] / 255 - thr) * 4, 0, 1); id.data[i * 4] = rgb[0]; id.data[i * 4 + 1] = rgb[1]; id.data[i * 4 + 2] = rgb[2]; id.data[i * 4 + 3] = v * alpha * 255; }
      ng.putImageData(id, 0, 0); const s = scale * k; for (let y = -oy * s; y < CH; y += s) for (let x = -ox * s; x < CW; x += s) g.drawImage(nz, x, y, s, s);
    };
    // campo seco patagónico
    g.fillStyle = '#a79c6b'; g.fillRect(0, 0, CW, CH);
    blot([122, 134, 74], 300, 0.42, 0.75, 0.2, 0.5); blot([190, 175, 132], 170, 0.55, 0.6, 0.6, 0.1); blot([98, 112, 62], 95, 0.58, 0.45, 0.3, 0.8);
    // rough de la cancha, más verde
    const course = COURSE.boundary.map(([a, b]) => GEO.toXY(a, b));
    g.save(); soft(course, '126,150,70', 9, 0.18); fill(course, 'rgba(132,156,74,.62)'); path(course); g.clip();
    blot([104, 138, 58], 120, 0.5, 0.55, 0.4, 0.3); blot([176, 170, 104], 80, 0.6, 0.55, 0.1, 0.7); g.restore();
    // barrio y depósito de autos
    fill(MAP.town, 'rgba(188,178,156,.75)'); MAP.scrap.forEach(p => { soft(p, '150,142,122', 5, 0.15); fill(p, 'rgba(150,142,122,.7)'); });
    // suelo oscuro bajo los árboles
    const T = MAP.trees;
    for (let i = 0; i < T.length; i += 3) { const x = X(T[i] + 0.8), y = Y(T[i + 1] - 0.6), r = T[i + 2] * 1.75 * k, q = g.createRadialGradient(x, y, r * 0.2, x, y, r); q.addColorStop(0, 'rgba(48,58,30,.6)'); q.addColorStop(1, 'rgba(48,58,30,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    // costa y lecho del río
    soft(RIVER, '128,112,78', 7, 0.3); fill(RIVER, '#4b513c');
    // calles de ripio
    MAP.roads.forEach(r => { soft(r.p, '196,182,150', r.w * 0.75, 0.22, false); line(r.p, r.w, '#cbbd9b', false); line(r.p, r.w * 0.5, 'rgba(180,164,130,.6)', false); line(r.p, r.w * 0.22, 'rgba(214,202,172,.8)', false); });
    fill([...MAP.buildings.club], '#cfc4aa'); line(MAP.buildings.club, 6, '#cfc4aa');
    // fairways con franjas de corte en la dirección del hoyo
    F.fairways.forEach(f => {
      const h = holes.find(x => x.n === f.h), a = h.via && h.via.length && Math.hypot(h.via[0][0] - mid(f.p)[0], h.via[0][1] - mid(f.p)[1]) > 60 ? h.via[0] : h.tee;
      const ang = Math.atan2(h.green[1] - a[1], h.green[0] - a[0]), b = box(f.p), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, L = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + 8;
      soft(f.p, '112,160,62', 3.2, 0.24); fill(f.p, '#5f9c36');
      g.save(); path(f.p); g.clip(); blot([146, 176, 84], 70, 0.52, 0.42, 0.5, 0.2);
      const ux = Math.cos(ang), uy = Math.sin(ang);
      for (let s = -L, n = 0; s < L; s += 6.5, n++) { if (n % 2) continue; const q = (u, v) => [cx + ux * u - uy * v, cy + uy * u + ux * v]; fill([q(-L, s), q(L, s), q(L, s + 6.5), q(-L, s + 6.5)], 'rgba(190,225,110,.17)'); }
      g.restore();
    });
    // antegreen y green con corte cruzado
    F.greens.forEach(q => {
      soft(q.p, '104,164,60', 3.6, 0.35); line(q.p, 3.2, '#74ad45'); fill(q.p, '#3f9a41');
      g.save(); path(q.p); g.clip(); const b = box(q.p);
      for (let i = 0, x = b[0]; x < b[2]; x += 1.6, i++) if (i % 2) { g.fillStyle = 'rgba(200,245,150,.09)'; g.fillRect(X(x), Y(b[3]), 1.6 * k, (b[3] - b[1]) * k); }
      for (let i = 0, y = b[1]; y < b[3]; y += 1.6, i++) if (i % 2) { g.fillStyle = 'rgba(200,245,150,.09)'; g.fillRect(X(b[0]), Y(y + 1.6), (b[2] - b[0]) * k, 1.6 * k); }
      g.restore(); line(q.p, 0.3, 'rgba(40,95,40,.5)');
    });
    F.tees.forEach(t => { soft(t.p, '110,158,64', 1.6, 0.3); fill(t.p, '#69a83f'); line(t.p, 0.35, 'rgba(70,115,45,.5)'); });
    // bunkers: borde de pasto, sombra del labio y arena
    F.bunkers.forEach(b => { line(b.p, 1.5, b.clear ? '#5f8f3b' : 'rgba(110,140,66,.7)'); fill(b.p, b.clear ? '#eddfb6' : '#d9cc9f'); line(b.p, 0.3, 'rgba(120,98,58,.6)'); });
    F.ponds.forEach(p => { line(p.p, 1.7, '#8d8a72'); fill(p.p, '#2f5a5c'); });

    // máscara de textura: cuánto grano lleva cada superficie
    const m = canvas(dW, dH), mg = m.getContext('2d', { willReadFrequently: true }), mk = 1 / DR;
    const mf = (p, v, w, open) => { mg.beginPath(); p.forEach((q, i) => mg[i ? 'lineTo' : 'moveTo']((q[0] - S.xw) * mk, (S.yn - q[1]) * mk)); mg.fillStyle = mg.strokeStyle = `rgb(${v},${v},${v})`; if (open) { mg.lineWidth = w * mk; mg.stroke(); } else { mg.closePath(); mg.fill(); } };
    mg.fillStyle = '#fff'; mg.fillRect(0, 0, dW, dH);
    F.fairways.forEach(f => mf(f.p, 120)); MAP.roads.forEach(r => mf(r.p, 90, r.w, true)); F.tees.forEach(t => mf(t.p, 60)); F.greens.forEach(q => mf(q.p, 30)); F.bunkers.forEach(b => mf(b.p, 45));
    const md = mg.getImageData(0, 0, dW, dH).data, nd = V.nrmData || (V.nrmData = new Uint8Array(dW * dH * 4));
    for (let j = 0; j < dH; j++) for (let i = 0; i < dW; i++) {
      const q = j * dW + i, o = ((dH - 1 - j) * dW + i) * 4, l = i ? q - 1 : q, r = i < dW - 1 ? q + 1 : q, u = j ? q - dW : q, d = j < dH - 1 ? q + dW : q;
      nd[o] = clamp(128 + (detail[r] - detail[l]) / (2 * DR) * 100, 0, 255); nd[o + 1] = clamp(128 + (detail[u] - detail[d]) / (2 * DR) * 100, 0, 255); nd[o + 2] = md[q * 4]; nd[o + 3] = 255;
    }
    if (!V.maqTex) {
      V.maqTex = new THREE.CanvasTexture(c); V.maqTex.encoding = THREE.sRGBEncoding; V.maqTex.anisotropy = Math.min(8, V.renderer.capabilities.getMaxAnisotropy());
      V.nrmTex = new THREE.DataTexture(nd, dW, dH); V.nrmTex.magFilter = THREE.LinearFilter; V.nrmTex.minFilter = THREE.LinearMipmapLinearFilter; V.nrmTex.generateMipmaps = true; V.nrmTex.anisotropy = 4;
      V.uni.uNrm.value = V.nrmTex;
    }
    V.maqTex.needsUpdate = V.nrmTex.needsUpdate = true;
  }

  // ---------- Materiales ----------
  const std = (color, o) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.9, metalness: 0 }, o));
  const worldPos = sh => { // posición en metros disponible en el fragment shader
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n vec4 wq = vec4(transformed,1.);\n#ifdef USE_INSTANCING\n wq = instanceMatrix * wq;\n#endif\n vW = (modelMatrix * wq).xyz;`);
  };
  function groundMat() {
    const m = std(0xffffff, { roughness: 0.95 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, V.uni); worldPos(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uNoise, uNrm; uniform float uDet; uniform vec4 uB;\nvec4 gN;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          gN = texture2D(uNrm, vec2((vW.x-uB.x)/uB.z, (-vW.z-uB.y)/uB.w));
          float dn = 1.-smoothstep(50.,380.,distance(cameraPosition,vW));
          float a1 = texture2D(uNoise, vW.xz*.31).r-.5, a2 = texture2D(uNoise, vW.zx*.047+.3).r-.5, a3 = texture2D(uNoise, vW.xz*1.3).r-.5;
          diffuseColor.rgb *= 1. + uDet*((a1*.75+a3*.5)*dn*(.12+.88*gN.b) + a2*.3*gN.b);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec2 sl = (gN.rg-.50196)*2.55 + (texture2D(uNoise, vW.xz*.31).gb-.5)*.5*gN.b*dn;
          normal = normalize(normal + uDet*(viewMatrix*vec4(-sl.x,0.,sl.y,0.)).xyz);`);
    };
    return m;
  }
  function waterMat(color, amp) {
    const m = std(color, { roughness: 0.16, envMapIntensity: 1.25 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, V.uni); worldPos(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uNoise; uniform float uT;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec2 w1 = texture2D(uNoise, vW.xz*.045+vec2(uT*.006,uT*.011)).gb-.5, w2 = texture2D(uNoise, vW.zx*.11-vec2(uT*.013,uT*.004)).gb-.5;
          vec2 wv = (w1+w2)*${amp.toFixed(2)}; normal = normalize(normal + (viewMatrix*vec4(wv.x,0.,wv.y,0.)).xyz);`);
    };
    return m;
  }
  function leafMat() {
    const m = std(0xffffff, { vertexColors: true, roughness: 0.85, envMapIntensity: 0.5 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, V.uni); worldPos(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uNoise;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 lf = texture2D(uNoise, vW.xz*.23+vW.y*.19).rgb; float lk = texture2D(uNoise, vec2(vW.x+vW.z, vW.y*1.3)*.27).r;
          diffuseColor.rgb *= .5 + .62*lf.r + .5*lk;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          normal = normalize(normal + (viewMatrix*vec4((lf.g-.5)*1.5,(lk-.5)*1.2,(lf.b-.5)*1.5,0.)).xyz);`);
    };
    return m;
  }

  // ---------- Geometrías ----------
  function merge(parts) { // [{geo, color(y)}] -> una sola geometría con colores por vértice
    const P = [], N = [], C = [];
    parts.forEach(({ geo, col }) => { const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); const c = col(p.getX(i), p.getY(i), p.getZ(i)); C.push(c.r, c.g, c.b); } });
    const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return o;
  }
  // Árbol de radio 1: copa de varios volúmenes, más oscura abajo
  function treeGeo(seed, lumps, trunk) {
    const R = rand(seed), parts = [], lo = new THREE.Color(0x39512a), hi = new THREE.Color(0xd4e59a), tr = new THREE.Color(0x6a5238);
    for (let i = 0; i < lumps; i++) {
      const g = new THREE.IcosahedronGeometry(1, 1), a = i / lumps * 6.283 + R(), r = lumps > 1 ? (i ? 0.5 + R() * 0.16 : 0.74) : 1, q = lumps > 1 && i ? 0.5 : 0, cy = lumps > 1 ? (i ? 0.9 + R() * 0.75 : 1.55) : 1.2;
      const p = g.attributes.position, n = g.attributes.normal, bump = {};
      for (let v = 0; v < p.count; v++) {
        const x = p.getX(v), y = p.getY(v), z = p.getZ(v), key = [x, y, z].map(t => t.toFixed(2)).join(), b = bump[key] || (bump[key] = 0.93 + R() * 0.14);
        const X = x * r * b + Math.cos(a) * q, Y = y * r * b * 1.08 + cy, Z = z * r * b + Math.sin(a) * q; p.setXYZ(v, X, Y, Z);
        const nl = new THREE.Vector3(x + X * 0.6, y + (Y - 1.1) * 0.6, z + Z * 0.6).normalize(); n.setXYZ(v, nl.x, nl.y, nl.z);
      }
      parts.push({ geo: g, col: (x, y) => lo.clone().lerp(hi, clamp((y - 0.3) / 2, 0, 1)) });
    }
    if (trunk) { const t = new THREE.CylinderGeometry(0.07, 0.12, 0.9, 5, 1, true); t.translate(0, 0.3, 0); parts.push({ geo: t, col: () => tr }); }
    return merge(parts);
  }
  function instances(geo, mat, list, set, opt = {}) {
    const m = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D(), c = new THREE.Color();
    list.forEach((it, i) => { o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); set(o, it, c, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (opt.color) m.setColorAt(i, c); });
    m.castShadow = opt.cast !== false; m.receiveShadow = !!opt.receive; m.frustumCulled = false; return m;
  }
  // Edificio de planta cuadrilátera; ridge > 0 agrega techo a dos aguas
  function building(P, z0, h, ridge, wall, roof) {
    const v = [], C = [], w = new THREE.Color(wall), r = new THREE.Color(roof), Q = P.map(p => [p[0], -p[1]]), tri = (a, b, c, col) => { v.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) C.push(col.r, col.g, col.b); };
    const len = i => Math.hypot(Q[(i + 1) % 4][0] - Q[i][0], Q[(i + 1) % 4][1] - Q[i][1]), k = len(0) > len(1) ? 0 : 1, q = [0, 1, 2, 3].map(i => Q[(i + k) % 4]);
    const lo = q.map(p => [p[0], z0 - 3, p[1]]), hi = q.map(p => [p[0], z0 + h, p[1]]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(lo[i], lo[j], hi[j], w); tri(lo[i], hi[j], hi[i], w); }
    const m = (a, b) => [(a[0] + b[0]) / 2, z0 + h + ridge, (a[2] + b[2]) / 2], A = m(hi[1], hi[2]), B = m(hi[3], hi[0]);
    tri(hi[0], hi[1], A, r); tri(hi[0], A, B, r); tri(hi[2], hi[3], B, r); tri(hi[2], B, A, r); tri(hi[1], hi[2], A, w); tri(hi[3], hi[0], B, w);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
  }

  // ---------- Construcción ----------
  function dispose(g) { if (!g) return; V.scene.remove(g); g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }

  V.rebuild = function (holes) {
    if (!V.ground) return;
    const F = V.F = features(holes); V.key = JSON.stringify(holes.map(h => [h.tee, h.green]));
    buildDetail(F);
    const geo = V.ground.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, maq = V.mode === 'maqueta';
    const nx = V.nx + 1, bh = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = -pos.getZ(i); bh[i] = baseH(x, y); pos.setY(i, bh[i] + (maq ? detAt(x, y) : 0)); }
    const sx = S.w / V.nx, sz = S.h / V.ny;
    for (let j = 0; j <= V.ny; j++) for (let i = 0; i < nx; i++) { // normales del terreno liso; el detalle va en el mapa de normales
      const l = i ? 1 : 0, r = i < V.nx ? 1 : 0, u = j ? 1 : 0, d = j < V.ny ? 1 : 0, q = j * nx + i;
      const gx = (bh[q + r] - bh[q - l]) / ((l + r) * sx), gz = (bh[q + d * nx] - bh[q - u * nx]) / ((u + d) * sz), L = Math.hypot(gx, 1, gz); nor.setXYZ(q, -gx / L, 1 / L, -gz / L);
    }
    pos.needsUpdate = nor.needsUpdate = true; geo.computeBoundingSphere();
    buildSkirt(); paint(F, holes); buildProps(F);
    if (V.view) openView(...V.view);
    V.shadowDirty = true; V.dirty = true;
  };

  function buildSkirt() { // corte de tierra de la maqueta, con el agua del río en el corte
    const p = V.ground.geometry.attributes.position, n = V.nx + 1, B = -13, ring = [];
    for (let i = 0; i < n; i++) ring.push(i);
    for (let r = 1; r <= V.ny; r++) ring.push(r * n + n - 1);
    for (let i = n - 2; i >= 0; i--) ring.push(V.ny * n + i);
    for (let r = V.ny - 1; r >= 0; r--) ring.push(r * n);
    const P = [], C = [], cs = [0x7d8a48, 0x8a6b48, 0x6f5338, 0x4a3726].map(h => new THREE.Color(h)), wc = [new THREE.Color(0x5b8079), new THREE.Color(0x35534f)];
    const quad = (ax, az, bx, bz, a1, b1, a0, b0, c1, c0) => { P.push(ax, a1, az, bx, b1, bz, ax, a0, az, bx, b1, bz, bx, b0, bz, ax, a0, az); [c1, c1, c0, c1, c0, c0].forEach(c => C.push(c.r, c.g, c.b)); };
    for (let k = 0; k < ring.length - 1; k++) {
      const a = ring[k], b = ring[k + 1], ax = p.getX(a), ay = p.getY(a), az = p.getZ(a), bx = p.getX(b), by = p.getY(b), bz = p.getZ(b);
      if (ay < WATER || by < WATER) quad(ax, az, bx, bz, Math.max(ay, WATER), Math.max(by, WATER), ay, by, wc[0], wc[1]);
      quad(ax, az, bx, bz, ay, by, ay - 0.7, by - 0.7, cs[0], cs[0]); quad(ax, az, bx, bz, ay - 0.7, by - 0.7, ay - 4, by - 4, cs[1], cs[2]); quad(ax, az, bx, bz, ay - 4, by - 4, B, B, cs[2], cs[3]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
    V.skirt.geometry.dispose(); V.skirt.geometry = g;
  }

  function buildProps(F) {
    dispose(V.props); const G = V.props = new THREE.Group(), hAt = V.heightAt, R = rand(23); V.scene.add(G);
    // agua
    const riv = new THREE.Mesh(new THREE.PlaneGeometry(S.w, S.h), V.mWater); riv.rotation.x = -Math.PI / 2; riv.position.set((S.xw + S.xe) / 2, WATER, -(S.ys + S.yn) / 2); riv.receiveShadow = true; G.add(riv);
    F.ponds.forEach(q => {
      const sh = new THREE.Shape(q.p.map(p => new THREE.Vector2(p[0], p[1]))), m = new THREE.Mesh(new THREE.ShapeGeometry(sh), V.mPond), y = q.p.reduce((a, p) => a + baseH(p[0], p[1]), 0) / q.p.length;
      m.rotation.x = -Math.PI / 2; m.position.y = y - 0.12; m.receiveShadow = true; G.add(m);
    });
    // árboles: más detalle cerca de los hoyos
    const T = MAP.trees, near = [[], [], []], far = [], gold = MAP.gold.map(p => [p[0], p[1], 4.4, 1]), paths = COURSE.holes.map(h => [h.tee, ...(h.via || []), h.green]);
    const dPath = (x, y) => Math.min(...paths.map(P => { let m = 1e9; for (let i = 1; i < P.length; i++) { const [ax, ay] = P[i - 1], [bx, by] = P[i], dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1); m = Math.min(m, Math.hypot(x - ax - t * dx, y - ay - t * dy)); } return m; }));
    const clear = (x, y, r) => F.greens.every(g => sdist(x, y, g.p) > r) && F.tees.every(t => sdist(x, y, t.p) > r * 0.7);
    for (let i = 0; i < T.length; i += 3) { const t = [T[i], T[i + 1], T[i + 2]]; const dp = dPath(t[0], t[1]); if (!clear(...t) || dp < t[2] * 0.6) continue; (dp < 48 ? near[(R() * 3) | 0] : far).push(t); }
    gold.forEach(t => near[0].push(t));
    const tones = [0x5f8a3c, 0x6f9845, 0x557f3a, 0x7fa04c, 0x4f7a40, 0x8aa556].map(c => new THREE.Color(c)), au = new THREE.Color(0xd9ae3a);
    const put = (o, t, c) => { const s = t[2] * 1.12, w = clamp(1.5 - t[2] * 0.1, 1.05, 1.35) * (0.88 + R() * 0.35); o.position.set(t[0], hAt(t[0], t[1]) - 0.25, -t[1]); o.scale.set(s, s * w, s); o.rotation.y = R() * 6.28; c.copy(t[3] ? au : tones[(R() * tones.length) | 0]).multiplyScalar(0.9 + R() * 0.3); };
    V.nearTrees = [0, 1, 2].map(i => { const m = instances(treeGeo(31 + i * 9, 6, true), V.mLeaf, near[i], put, { color: true, receive: true }); m.userData = { list: near[i], all: m.instanceMatrix.array.slice() }; G.add(m); return m; });
    G.add(instances(treeGeo(91, 1, false), V.mLeaf, far, put, { color: true, receive: true }));
    // edificios
    const B = MAP.buildings, bl = [[B.club, 3.4, 2.4, 0xf1ebdd, 0x59605f], [B.clubw, 3, 1.4, 0xe7dfcd, 0x6a7170], [B.galpon, 7, 2, 0xc9c6bd, 0xb9a99a], [B.fabrica, 7, 1.6, 0xdedcd4, 0xe9ebea], [B.fabrica2, 6, 0.8, 0xdedcd4, 0xf1f1ee], [B.casa, 3, 1.4, 0xe9e2d2, 0xd8dbd9], [B.casilla, 2.6, 0.9, 0xe9e2d2, 0xe3e6e6]];
    bl.forEach(([p, h, r, w, t]) => { const c = mid(p), m = new THREE.Mesh(building(p, hAt(c[0], c[1]), h, r, w, t), V.mBuild); m.castShadow = m.receiveShadow = true; G.add(m); });
    // casas del barrio y autos del depósito (decorativos)
    const inP = (P, n, gap) => { const b = box(P), o = []; for (let i = 0; i < n * 14 && o.length < n; i++) { const x = b[0] + R() * (b[2] - b[0]), y = b[1] + R() * (b[3] - b[1]); if (x > S.xw + 5 && x < S.xe - 6 && y > S.ys + 5 && y < S.yn - 5 && sdist(x, y, P) < -3 && o.every(q => Math.hypot(q[0] - x, q[1] - y) > gap)) o.push([x, y]); } return o; };
    const cube = new THREE.BoxGeometry(1, 1, 1); cube.translate(0, 0.5, 0);
    const roofs = [0xe8e6df, 0xd9d3c6, 0xb9c6cc, 0xc98f74, 0xcfcabd], cars = [0xf2f2ef, 0xe5e6e6, 0xb8bfc4, 0x7d8a95, 0xa5574a, 0x47525c];
    G.add(instances(cube, V.mPlain, inP(MAP.town, 70, 10.5), (o, p, c) => { o.position.set(p[0], hAt(p[0], p[1]) - 0.4, -p[1]); o.scale.set(7 + R() * 3, 3.2 + R() * 1.6, 7 + R() * 3); o.rotation.y = 0.62; c.set(roofs[(R() * 5) | 0]); }, { color: true, receive: true }));
    G.add(instances(cube, V.mPlain, [...inP(MAP.scrap[0], 130, 3.6), ...inP(MAP.scrap[1], 200, 3.8)], (o, p, c) => { o.position.set(p[0], hAt(p[0], p[1]), -p[1]); o.scale.set(1.8, 1.3, 4); o.rotation.y = R() < 0.7 ? 0.2 + R() * 0.2 : 1.7 + R() * 0.3; c.set(cars[(R() * 6) | 0]); }, { color: true, receive: true }));
    // estacas: blancas = fuera de límites, rojas = área de penalidad
    const st = []; MAP.fences.forEach(P => along(P, 7, (x, y) => st.push([x, y, 0xffffff]))); MAP.limit.forEach(P => along(P, 9, (x, y) => st.push([x, y, 0xd8352a])));
    const post = new THREE.CylinderGeometry(0.16, 0.16, 1.5, 6); post.translate(0, 0.7, 0);
    G.add(instances(post, V.mPlain, st, (o, p, c) => { o.position.set(p[0], hAt(p[0], p[1]), -p[1]); c.set(p[2]); }, { color: true }));
    // línea eléctrica que cruza el campo
    const pole = new THREE.CylinderGeometry(0.16, 0.24, 9, 6); pole.translate(0, 4.5, 0);
    G.add(instances(pole, V.mPlain, MAP.poles, (o, p, c) => { o.position.set(p[0], hAt(p[0], p[1]), -p[1]); c.set(0x8a7a66); }, { color: true }));
    const w = []; for (let i = 1; i < MAP.poles.length; i++) for (let k = 0; k < 12; k++) [k, k + 1].forEach(q => { const t = q / 12, a = MAP.poles[i - 1], b = MAP.poles[i]; w.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, (hAt(a[0], a[1]) + 8.8) * (1 - t) + (hAt(b[0], b[1]) + 8.8) * t - 5 * t * (1 - t), -(a[1] + (b[1] - a[1]) * t))); });
    G.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(w), new THREE.LineBasicMaterial({ color: 0x3c3f3d, transparent: true, opacity: 0.45 })));
  }

  // ---------- Inicio ----------
  V.init = async function (el, status) {
    V.status = status; status && status('Armando la cancha…');
    await new Promise(r => setTimeout(r, 30)); // deja pintar el aviso antes del cálculo
    const r = V.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    el.appendChild(r.domElement);
    const sc = V.scene = new THREE.Scene(), cam = V.camera = new THREE.PerspectiveCamera(38, 1, 2, 4000);
    const ctl = V.controls = new THREE.OrbitControls(cam, r.domElement);
    ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.maxPolarAngle = 1.45; ctl.minDistance = 25; ctl.maxDistance = 1900; ctl.screenSpacePanning = false;
    ctl.addEventListener('change', () => { V.dirty = true; }); ctl.addEventListener('end', () => { V.settle = 12; }); ctl.addEventListener('start', () => { V.fly = null; });

    // cielo: fondo y luz ambiente
    const bg = canvas(4, 256), q = bg.getContext('2d'), gr = q.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#a9c9dc'); gr.addColorStop(0.55, '#dbe6e1'); gr.addColorStop(1, '#eee9dc'); q.fillStyle = gr; q.fillRect(0, 0, 4, 256);
    sc.background = new THREE.CanvasTexture(bg); sc.background.encoding = THREE.sRGBEncoding;
    const es = new THREE.Scene(), pm = new THREE.PMREMGenerator(r);
    es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 p; void main(){ p=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 p; void main(){ vec3 s=mix(vec3(.72,.82,.88),vec3(.22,.45,.75),smoothstep(0.,.7,p.y)); gl_FragColor=vec4(p.y<0.?vec3(.30,.31,.20):s,1.); }' })));
    sc.environment = pm.fromScene(es).texture; pm.dispose();
    sc.add(new THREE.HemisphereLight(0xdcebf5, 0x6d6a44, 0.18));
    const sun = V.sun = new THREE.DirectionalLight(0xffeccb, 1.25); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0009; sun.shadow.normalBias = 0.9; sc.add(sun, sun.target);

    V.noise = noiseTile();
    V.uni = { uNoise: { value: V.noise }, uNrm: { value: null }, uT: { value: 0 }, uDet: { value: 1 }, uB: { value: new THREE.Vector4(S.xw, S.ys, S.w, S.h) } };
    V.mWater = waterMat(0x3f6e68, 0.55); V.mPond = waterMat(0x2f7f93, 0.35); V.mLeaf = leafMat();
    V.mBuild = std(0xffffff, { vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }); V.mPlain = std(0xffffff, { roughness: 0.75 });
    V.nx = Math.round(S.w / 1.4); V.ny = Math.round(S.h / 1.4);
    const geo = new THREE.PlaneGeometry(S.w, S.h, V.nx, V.ny); geo.rotateX(-Math.PI / 2); geo.translate((S.xw + S.xe) / 2, 0, -(S.ys + S.yn) / 2);
    V.mat = groundMat(); V.ground = new THREE.Mesh(geo, V.mat); V.ground.receiveShadow = true; sc.add(V.ground);
    V.skirt = new THREE.Mesh(new THREE.BufferGeometry(), std(0xffffff, { vertexColors: true, side: THREE.DoubleSide })); sc.add(V.skirt);

    V.resize = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; cam.setViewOffset(w, h, 0, h * 0.08, w, h); /* sube la imagen: los botones tapan la parte de abajo */ V.dirty = true; if (!V.moved) { const o = overview(); cam.position.copy(o.pos); ctl.target.copy(o.tgt); } };
    new ResizeObserver(V.resize).observe(el); V.resize();
    V.rebuild(STORE.holes()); V.applyLook(); V.drawHoles(STORE.holes()); fitShadow(true);
    status && status('');

    // Dibuja sólo cuando algo cambia; en reposo, a pocos cuadros para mover el agua (cuida la batería)
    let last = 0;
    V.frame = now => {
      if (V.fly) V.fly(now);
      ctl.update();
      if (V.settle && !--V.settle) fitShadow();
      if (!V.dirty && now - last < 90) return;
      if (V.shadowDirty) { r.shadowMap.needsUpdate = true; V.shadowDirty = false; }
      V.uni.uT.value = now / 1000 % 3600; last = now; V.dirty = false; r.render(sc, cam);
    };
    (function loop(now) { requestAnimationFrame(loop); if (V.paused || document.hidden || !el.offsetParent) return; V.frame(now || 0); })();
  };

  // Concentra la resolución de las sombras en la zona que se está mirando
  function fitShadow(force) {
    const t = V.controls.target, d = clamp(V.camera.position.distanceTo(t) * 0.62, 95, 420), f = V.shadowFit;
    if (!force && f && Math.abs(f.d - d) < d * 0.2 && Math.hypot(f.x - t.x, f.z - t.z) < d * 0.2) return;
    V.shadowFit = { d, x: t.x, z: t.z }; const c = V.sun.shadow.camera;
    V.sun.target.position.set(t.x, 0, t.z); V.sun.position.set(t.x - 330, 420, t.z + 190); V.sun.target.updateMatrixWorld();
    Object.assign(c, { left: -d, right: d, top: d, bottom: -d, near: 20, far: 1200 }); c.updateProjectionMatrix(); V.shadowDirty = V.dirty = true;
  }

  // Cambia entre maqueta y satélite
  V.applyLook = function () {
    const maq = V.mode === 'maqueta', m = V.mat;
    if (V.props) V.props.visible = maq;
    m.map = maq ? V.maqTex || null : V.satTex || null; m.color.set(m.map ? 0xffffff : 0x8f9a58); m.needsUpdate = true; V.uni.uDet.value = maq ? 1 : 0; V.shadowDirty = V.dirty = true;
  };
  const tx = (lon, z) => (lon + 180) / 360 * 2 ** z, ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
  async function satellite(z, onTile) {
    const a = GEO.toLL([S.xw, S.yn]), b = GEO.toLL([S.xe, S.ys]), X0 = tx(a.lon, z), X1 = tx(b.lon, z), Y0 = ty(a.lat, z), Y1 = ty(b.lat, z);
    const c = canvas(Math.round((X1 - X0) * 256), Math.round((Y1 - Y0) * 256)), g = c.getContext('2d'), jobs = [];
    for (let x = Math.floor(X0); x <= Math.floor(X1); x++) for (let y = Math.floor(Y0); y <= Math.floor(Y1); y++)
      jobs.push(new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => { g.drawImage(i, (x - X0) * 256, (y - Y0) * 256); onTile(); ok(); }; i.onerror = no; i.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`; }));
    await Promise.all(jobs); return c;
  }
  V.setMode = async function (mode) {
    V.mode = mode; V.status && V.status('');
    if (mode === 'sat' && !V.satTex) {
      try {
        let n = 0; const c = await satellite(17, () => V.status && V.status(`Imagen satelital ${++n}…`));
        V.satTex = new THREE.CanvasTexture(c); V.satTex.encoding = THREE.sRGBEncoding; V.satTex.anisotropy = 4; V.status && V.status('');
      } catch (e) { V.status && V.status('No se pudo bajar la imagen satelital'); }
    }
    if (V.ground) { V.rebuild(V.holes || STORE.holes()); V.applyLook(); V.drawHoles(V.holes || STORE.holes()); }
  };
  V.applyExag = function () { if (V.ground) { V.rebuild(V.holes || STORE.holes()); V.applyLook(); V.drawHoles(V.holes); } };

  // ---------- Hoyos ----------
  function label(text, color) {
    const c = canvas(128, 128), g = c.getContext('2d');
    g.fillStyle = color; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill(); g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; g.font = '700 66px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 69);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false, toneMapped: false })); s.material.map.encoding = THREE.sRGBEncoding;
    s.scale.setScalar(0.034); s.center.set(0.5, 0); s.renderOrder = 5; return s;
  }
  V.path = h => [h.tee, ...(h.via || []), h.green];

  V.drawHoles = function (holes, sel) {
    V.holes = holes; if (sel !== undefined) V.sel = sel;
    if (!V.ground) return;
    if (V.key !== JSON.stringify(holes.map(h => [h.tee, h.green]))) { V.rebuild(holes); V.applyLook(); }
    dispose(V.group);
    const G = V.group = new THREE.Group(), hAt = V.heightAt; V.scene.add(G);
    holes.forEach(h => {
      const on = V.sel == null || V.sel === h.n, [gx, gy] = h.green, gh = hAt(gx, gy), P = V.path(h);
      // marcas de salida: azules, blancas y rojas
      const base = COURSE.holes.find(b => b.n === h.n), dx = h.tee[0] - base.tee[0], dy = h.tee[1] - base.tee[1], dir = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]);
      Object.entries({ azules: 0x2b62d9, blancas: 0xffffff, rojas: 0xdb3527 }).forEach(([k, col]) => [-1.5, 1.5].forEach(o => {
        const t = base.tees[k], x = t[0] + dx - Math.sin(dir) * o, y = t[1] + dy + Math.cos(dir) * o, b = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), std(col, { roughness: 0.4 })); b.position.set(x, hAt(x, y) + 0.35, -y); b.castShadow = true; G.add(b);
      }));
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 7, 8), std(0xffffff, { roughness: 0.4 })); pole.position.set(gx, gh + 3.5, -gy); pole.castShadow = true; G.add(pole);
      const fg = new THREE.PlaneGeometry(3.4, 2.1, 8, 1); fg.translate(1.7, 0, 0); const fp = fg.attributes.position; for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin(fp.getX(i) * 1.9) * 0.28); fg.computeVertexNormals();
      const flag = new THREE.Mesh(fg, std(0xe5402a, { side: THREE.DoubleSide, roughness: 0.6 })); flag.position.set(gx, gh + 5.9, -gy); flag.castShadow = true; G.add(flag);
      if (V.sel === h.n || V.mode !== 'maqueta') { // línea de juego
        const pts = [], L = P.slice(1).map((p, i) => Math.hypot(p[0] - P[i][0], p[1] - P[i][1])), n = 26;
        L.forEach((l, i) => { for (let k = i ? 1 : 0; k <= n; k++) { const t = k / n, x = P[i][0] + (P[i + 1][0] - P[i][0]) * t, y = P[i][1] + (P[i + 1][1] - P[i][1]) * t; pts.push(new THREE.Vector3(x, hAt(x, y) + 0.9 + Math.sin(t * Math.PI) * l * 0.075, -y)); } });
        const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.2, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: on ? 0.9 : 0.35, toneMapped: false })); G.add(tube);
      }
      const l = label(String(h.n), on ? '#123f2e' : '#8b9691'); if (!on) l.material.opacity = 0.75; l.position.set(gx, gh + 8, -gy); G.add(l);
    });
    if (V.me) { const [x, y] = V.me, dot = new THREE.Mesh(new THREE.SphereGeometry(2.2, 20, 14), new THREE.MeshBasicMaterial({ color: 0x1e7cff })); if (x > S.xw && x < S.xe && y > S.ys && y < S.yn) { dot.position.set(x, hAt(x, y) + 2, -y); G.add(dot); } }
    V.shadowDirty = V.dirty = true;
  };

  // ---------- Cámara ----------
  function overview() { // encuadra toda la cancha según la forma de la pantalla
    const a = V.camera.aspect, tall = a < 1.25, half = Math.tan(V.camera.fov * Math.PI / 360);
    const d = tall ? Math.max(292 / (half * a), 300 / half * 0.9) : Math.max(390 / (half * a), 205 / half), el = tall ? 0.92 : 0.8, tgt = new THREE.Vector3(tall ? 5 : 10, 0, tall ? 38 : 15);
    const dir = tall ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0.1); dir.normalize();
    return { tgt, pos: tgt.clone().addScaledVector(dir, d * Math.cos(el)).add(new THREE.Vector3(0, d * Math.sin(el), 0)) };
  }
  // Saca de la vista los árboles que quedan entre la cámara y el tee (y los repone al salir)
  function openView(cam, tee) {
    V.view = [cam, tee];
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    (V.nearTrees || []).forEach(m => {
      m.instanceMatrix.array.set(m.userData.all);
      if (cam) m.userData.list.forEach((t, i) => { const dx = tee[0] - cam.x, dy = tee[1] + cam.z, k = clamp(((t[0] - cam.x) * dx + (t[1] + cam.z) * dy) / (dx * dx + dy * dy), -0.3, 1); if (Math.hypot(t[0] - cam.x - k * dx, t[1] + cam.z - k * dy) < t[2] + 7) m.setMatrixAt(i, z); });
      m.instanceMatrix.needsUpdate = true;
    });
    V.shadowDirty = V.dirty = true;
  }
  // Lleva la cámara detrás del tee mirando al green
  V.focus = function (h) {
    if (!V.ground) return; V.moved = true;
    const c = V.camera, t = V.controls.target; let to = overview();
    if (h) {
      const P = V.path(h), a = P[0], g = P[P.length - 1], dx = g[0] - a[0], dy = g[1] - a[1], L = Math.hypot(dx, dy), back = 38 + L * 0.2, up = 32 + L * 0.2, k = 0.47, x = a[0] + dx * k, y = a[1] + dy * k;
      to = { pos: new THREE.Vector3(a[0] - dx / L * back, V.heightAt(...a) + up, -(a[1] - dy / L * back)), tgt: new THREE.Vector3(x, V.heightAt(x, y), -y) }; openView(to.pos, a);
    } else { V.moved = false; openView(); }
    const p0 = c.position.clone(), t0 = t.clone(); let s = null;
    V.fly = now => { s = s ?? now; const u = Math.min(1, (now - s) / 1100), e = u * u * (3 - 2 * u); c.position.lerpVectors(p0, to.pos, e); t.lerpVectors(t0, to.tgt, e); V.dirty = true; if (u >= 1) { V.fly = null; fitShadow(); } };
  };
  V.setMe = function (xy) { V.me = xy; if (V.holes) V.drawHoles(V.holes); };
})();
