// Datos de la cancha: Tamariscos Golf Club (Rawson, Chubut).
// Par y yardas: tarjeta del club ("Recorrido 2"). Índice de dificultad (si): Hole19, la tarjeta no lo trae.
// Tees y greens: plano del club ubicado sobre la foto satelital (error estimado de 1 a 3 m).
// Se pueden corregir desde la app: Cancha > hoyo > "Marcar con GPS".
window.COURSE = {
  name: 'Tamariscos Golf Club',
  place: 'Rawson, Chubut',
  center: { lat: -43.2980, lon: -65.1146 },
  // Límite de la cancha según OpenStreetMap (way 1150597524)
  boundary: [[-43.299874,-65.115447],[-43.299963,-65.115287],[-43.300072,-65.115263],[-43.300186,-65.115202],[-43.300291,-65.115079],[-43.300407,-65.114468],[-43.298705,-65.113849],[-43.297944,-65.113608],[-43.297224,-65.113392],[-43.296043,-65.113138],[-43.295697,-65.113061],[-43.295683,-65.113681],[-43.295941,-65.114165],[-43.296161,-65.114569],[-43.296839,-65.115476],[-43.297,-65.115337],[-43.298108,-65.116552],[-43.298384,-65.115073],[-43.299874,-65.115447]],
  // Metros respecto de center (x = este, y = norte). tee = salida azul; via = quiebre del hoyo (dogleg).
  holes: [
    { n: 1, par: 3, yds: 142, si: 7, card: { azules: 142, blancas: 129, rojas: 125 }, tee: [-127.5, -5.8], green: [-55.8, 98.1],
      tees: { azules: [-127.5, -5.8], blancas: [-126.6, 4.7], rojas: [-123.6, 8.2] } },
    { n: 2, par: 4, yds: 157, si: 4, card: { azules: 157, blancas: 151, rojas: 148 }, tee: [-51.2, 131.5], via: [[21.8, 218.9]], green: [-9.3, 254.4],
      tees: { azules: [-51.2, 131.5], blancas: [-46.4, 137.3], rojas: [-41.9, 142.6] } },
    { n: 3, par: 3, yds: 193, si: 5, card: { azules: 193, blancas: 183, rojas: 183 }, tee: [57.5, 248.0], green: [3.3, 92.7],
      tees: { azules: [57.5, 248.0], blancas: [56.6, 243.8], rojas: [55.7, 238.5] } },
    { n: 4, par: 3, yds: 231, si: 6, card: { azules: 231, blancas: 195, rojas: 193 }, tee: [8.7, 37.5], green: [85.4, 234.3],
      tees: { azules: [8.7, 37.5], blancas: [17.4, 53.8], rojas: [19.0, 57.9] } },
    { n: 5, par: 4, yds: 269, si: 3, card: { azules: 269, blancas: 261, rojas: 259 }, tee: [128.4, 241.5], via: [[110.3, 233.8]], green: [62.6, -8.9],
      tees: { azules: [128.4, 241.5], blancas: [110.3, 233.8], rojas: [109.8, 229.1] } },
    { n: 6, par: 3, yds: 105, si: 8, card: { azules: 105, blancas: 102, rojas: 99 }, tee: [62.2, -114.1], green: [91.6, -28.6],
      tees: { azules: [62.2, -114.1], blancas: [64.2, -106.0], rojas: [65.0, -103.2] } },
    { n: 7, par: 4, yds: 327, si: 1, card: { azules: 327, blancas: 321, rojas: 318 }, tee: [23.1, 23.0], green: [-14.6, -275.2],
      tees: { azules: [23.1, 23.0], blancas: [28.0, 18.6], rojas: [26.8, 14.6] } },
    { n: 8, par: 4, yds: 306, si: 2, card: { azules: 306, blancas: 293, rojas: 289 }, tee: [-90.5, -223.9], via: [[-32.7, -74.3]], green: [-15.2, 35.8],
      tees: { azules: [-90.5, -223.9], blancas: [-84.6, -210.6], rojas: [-79.4, -198.3] } },
    { n: 9, par: 3, yds: 134, si: 9, card: { azules: 134, blancas: 125, rojas: 116 }, tee: [-20.6, 100.8], green: [-62.3, -11.4],
      tees: { azules: [-20.6, 100.8], blancas: [-23.3, 94.7], rojas: [-25.7, 90.5] } }
  ]
};

// Conversión metros <-> lat/lon alrededor del centro
(function () {
  const C = window.COURSE.center;
  const mLat = 111132, mLon = 111320 * Math.cos(C.lat * Math.PI / 180);
  window.GEO = {
    toLL: ([x, y]) => ({ lat: C.lat + y / mLat, lon: C.lon + x / mLon }),
    toXY: (lat, lon) => [(lon - C.lon) * mLon, (lat - C.lat) * mLat],
    dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  };
})();
