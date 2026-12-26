/*
 * Moteur de simulation de foule (aucune dépendance, utilisable dans le navigateur et sous Node).
 *
 * Unités : mètres, secondes. Origine en haut à gauche, y vers le bas.
 *
 * 1. Navigation : pour chaque foule, une carte des temps de trajet jusqu'à ses arrivées est
 *    calculée par « fast marching » sur une grille. Chacun descend cette carte. Elle est
 *    recalculée en continu avec un surcoût là où c'est dense, d'où les détours.
 * 2. Évitement : force d'anticipation fondée sur le temps avant collision
 *    (Karamouzas, Skinner et Guy, 2014), distance de sécurité avec la personne devant
 *    (Tordeux et al., 2016), répulsion courte portée des murs.
 * 3. Contacts : les chevauchements sont corrigés en position, les murs ont le dernier mot.
 *
 * Plan attendu :
 *   { w, h, sol: [], obstacles: [], foules: [], options: { bouchons, empressement } }
 *   obstacle : { t:'mur', pts:[[x,y],…], e } | { t:'bloc', x, y, w, h, a } | { t:'poteau', x, y, r }
 *              + passe:[idFoule] pour laisser passer certaines foules
 *   foule    : { id, nom, c, nb, debit, v, attente, dep:[zone], arr:[zone] }
 *   zone     : { x, y, w, h } | { pts:[[x,y],…] }
 */
(function (racine, fabrique) {
  if (typeof module === 'object' && module.exports) module.exports = fabrique();
  else racine.Simulation = fabrique();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DT = 0.05;            // pas de temps
  const MAX = 3000;           // nombre maximal de personnes présentes
  const R_MIN = 0.19, R_MAX = 0.235;
  const DEGAGEMENT = 0.165;   // un centre de corps ne passe pas plus près d'un mur
  const PORTEE = 4;           // portée de l'anticipation
  const CELL = 2;             // cellule de la grille des voisins
  const CELL_MUR = 1;         // cellule de la grille des obstacles
  const CELL_DENS = 0.5;      // cellule de la carte de densité

  /* ------------------------------ géométrie ------------------------------ */

  function boite(z) {
    if (!z.pts) return [z.x, z.y, z.x + z.w, z.y + z.h];
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of z.pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
    return [a, b, c, d];
  }

  function dansZone(z, x, y) {
    if (!z.pts) return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
    let dedans = false;
    const p = z.pts;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if ((p[i][1] > y) !== (p[j][1] > y) &&
          x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) dedans = !dedans;
    }
    return dedans;
  }

  // Décompose un obstacle en primitives : segment épais, boîte orientée ou disque.
  function primitives(o) {
    if (o.t === 'mur') {
      const res = [];
      for (let i = 1; i < o.pts.length; i++) {
        const [x1, y1] = o.pts[i - 1], [x2, y2] = o.pts[i];
        res.push({ k: 0, x1, y1, dx: x2 - x1, dy: y2 - y1, l2: (x2 - x1) ** 2 + (y2 - y1) ** 2 || 1e-9, e: (o.e || 0.2) / 2,
          b: [Math.min(x1, x2) - 0.2, Math.min(y1, y2) - 0.2, Math.max(x1, x2) + 0.2, Math.max(y1, y2) + 0.2] });
      }
      return res;
    }
    if (o.t === 'poteau') return [{ k: 2, x: o.x, y: o.y, r: o.r, b: [o.x - o.r, o.y - o.r, o.x + o.r, o.y + o.r] }];
    const a = o.a || 0, c = Math.cos(a), s = Math.sin(a), hw = o.w / 2, hh = o.h / 2;
    const cx = o.x + hw, cy = o.y + hh, ex = Math.abs(c) * hw + Math.abs(s) * hh, ey = Math.abs(s) * hw + Math.abs(c) * hh;
    return [{ k: 1, cx, cy, hw, hh, c, s, b: [cx - ex, cy - ey, cx + ex, cy + ey] }];
  }

  // Distance signée d'un point à une primitive ; la normale sortante est écrite dans N.
  const N = { x: 0, y: 0 };
  function distance(p, x, y) {
    if (p.k === 0) {
      let t = ((x - p.x1) * p.dx + (y - p.y1) * p.dy) / p.l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const vx = x - p.x1 - t * p.dx, vy = y - p.y1 - t * p.dy, d = Math.sqrt(vx * vx + vy * vy);
      if (d > 1e-6) { N.x = vx / d; N.y = vy / d; } else { const l = Math.sqrt(p.l2); N.x = -p.dy / l; N.y = p.dx / l; }
      return d - p.e;
    }
    if (p.k === 2) {
      const vx = x - p.x, vy = y - p.y, d = Math.sqrt(vx * vx + vy * vy);
      if (d > 1e-6) { N.x = vx / d; N.y = vy / d; } else { N.x = 1; N.y = 0; }
      return d - p.r;
    }
    const gx = x - p.cx, gy = y - p.cy, lx = gx * p.c + gy * p.s, ly = -gx * p.s + gy * p.c;
    const qx = Math.abs(lx) - p.hw, qy = Math.abs(ly) - p.hh, sx = lx < 0 ? -1 : 1, sy = ly < 0 ? -1 : 1;
    let nx, ny, d;
    if (qx > 0 && qy > 0) { d = Math.sqrt(qx * qx + qy * qy); nx = sx * qx / d; ny = sy * qy / d; }
    else if (qx > qy) { d = qx; nx = sx; ny = 0; } else { d = qy; nx = 0; ny = sy; }
    N.x = nx * p.c - ny * p.s; N.y = nx * p.s + ny * p.c;
    return d;
  }

  // Générateur pseudo-aléatoire : un même plan redonne toujours le même résultat.
  function hasard(graine) {
    return function () {
      graine = (graine + 0x6D2B79F5) | 0;
      let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------- carte de navigation ------------------------- */

  class Navigation {
    constructor(nx, ny, h) {
      const n = nx * ny;
      this.nx = nx; this.ny = ny; this.h = h; this.n = n;
      this.mur = new Float32Array(n);          // distance à l'obstacle le plus proche
      this.lent = new Float32Array(n);         // surcoût statique, 0 = infranchissable
      this.cout = new Float32Array(n);
      this.T = new Float32Array(n); this.T2 = new Float32Array(n);
      this.ux = new Float32Array(n); this.uy = new Float32Array(n);
      this.etat = new Uint8Array(n);
      this.tas = new Int32Array(n); this.rang = new Int32Array(n); this.nt = 0;
      this.enCours = false;
    }

    preparer(mur) {
      this.mur.set(mur);
      for (let i = 0; i < this.n; i++) {
        const d = mur[i];
        this.lent[i] = d < DEGAGEMENT ? 0 : 1 + 2.2 * Math.max(0, 1 - (d - DEGAGEMENT) / 0.45) ** 2;
      }
    }

    // Tas binaire indexé par T2
    monter(i) {
      const { tas, rang, T2 } = this, k = tas[i], v = T2[k];
      while (i > 0) { const p = (i - 1) >> 1, q = tas[p]; if (T2[q] <= v) break; tas[i] = q; rang[q] = i; i = p; }
      tas[i] = k; rang[k] = i;
    }
    descendre(i) {
      const { tas, rang, T2, nt } = this, k = tas[i], v = T2[k];
      for (;;) {
        let f = 2 * i + 1; if (f >= nt) break;
        if (f + 1 < nt && T2[tas[f + 1]] < T2[tas[f]]) f++;
        if (T2[tas[f]] >= v) break;
        tas[i] = tas[f]; rang[tas[i]] = i; i = f;
      }
      tas[i] = k; rang[k] = i;
    }

    lancer(zones, surcout) {
      const { nx, ny, h, n, T2, etat, cout, lent } = this;
      T2.fill(Infinity); etat.fill(0); this.nt = 0; this.enCours = true;
      if (surcout) for (let i = 0; i < n; i++) cout[i] = lent[i] * surcout(i % nx * h, ((i / nx) | 0) * h);
      else cout.set(lent);
      for (const z of zones) {
        const [x0, y0, x1, y1] = boite(z);
        let trouve = false;
        for (let j = Math.max(0, Math.ceil(y0 / h)); j <= Math.min(ny - 1, y1 / h); j++)
          for (let i = Math.max(0, Math.ceil(x0 / h)); i <= Math.min(nx - 1, x1 / h); i++)
            if (dansZone(z, i * h, j * h)) { this.source(j * nx + i); trouve = true; }
        if (!trouve) {
          const i = Math.min(nx - 1, Math.max(0, Math.round((x0 + x1) / 2 / h)));
          const j = Math.min(ny - 1, Math.max(0, Math.round((y0 + y1) / 2 / h)));
          this.source(j * nx + i);
        }
      }
    }
    source(k) {
      if (!this.lent[k] || this.etat[k]) return;
      this.T2[k] = 0; this.etat[k] = 1; this.tas[this.nt] = k; this.monter(this.nt++);
    }

    // Traite au plus `budget` nœuds ; renvoie vrai quand la carte est terminée et publiée.
    avancer(budget) {
      const { nx, ny, h, T2, etat, cout, tas, rang } = this;
      while (this.nt > 0 && budget-- > 0) {
        const k = tas[0]; etat[k] = 2;
        if (--this.nt > 0) { tas[0] = tas[this.nt]; rang[tas[0]] = 0; this.descendre(0); }
        const ci = k % nx, cj = (k / nx) | 0;
        for (let v = 0; v < 4; v++) {
          const i = ci + (v === 0 ? 1 : v === 1 ? -1 : 0), j = cj + (v === 2 ? 1 : v === 3 ? -1 : 0);
          if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
          const q = j * nx + i;
          if (etat[q] === 2 || !cout[q]) continue;
          const a = Math.min(i > 0 && etat[q - 1] === 2 ? T2[q - 1] : Infinity, i < nx - 1 && etat[q + 1] === 2 ? T2[q + 1] : Infinity);
          const b = Math.min(j > 0 && etat[q - nx] === 2 ? T2[q - nx] : Infinity, j < ny - 1 && etat[q + nx] === 2 ? T2[q + nx] : Infinity);
          const c = cout[q] * h, m = Math.min(a, b), M = Math.max(a, b);
          const t = M - m >= c ? m + c : (a + b + Math.sqrt(2 * c * c - (a - b) * (a - b))) / 2;
          if (t < T2[q]) {
            T2[q] = t;
            if (!etat[q]) { etat[q] = 1; tas[this.nt] = q; this.monter(this.nt++); } else this.monter(rang[q]);
          }
        }
      }
      if (this.nt > 0) return false;
      this.publier();
      return true;
    }

    publier() {
      const { nx, ny, T2, ux, uy } = this;
      this.enCours = false;
      const t = this.T; this.T = this.T2; this.T2 = t;
      for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
        const v = T2[k];
        if (v === Infinity) { ux[k] = uy[k] = 0; continue; }
        const g = i > 0 ? T2[k - 1] : Infinity, d = i < nx - 1 ? T2[k + 1] : Infinity;
        const s = j > 0 ? T2[k - nx] : Infinity, b = j < ny - 1 ? T2[k + nx] : Infinity;
        let x = g < v && g <= d ? g - v : d < v ? v - d : 0, y = s < v && s <= b ? s - v : b < v ? v - b : 0;
        const l = Math.sqrt(x * x + y * y);
        if (l > 1e-9) { x /= l; y /= l; }
        ux[k] = x; uy[k] = y;
      }
    }

    // Direction à suivre au point (x, y), écrite dans D. Renvoie faux si aucun chemin n'existe.
    direction(x, y, D) {
      const { nx, ny, h, T, ux, uy } = this;
      const fx = Math.min(nx - 1.001, Math.max(0, x / h)), fy = Math.min(ny - 1.001, Math.max(0, y / h));
      const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, k = j * nx + i;
      let sx = 0, sy = 0, w = 0;
      for (let v = 0; v < 4; v++) {
        const q = k + (v & 1) + (v >> 1) * nx;
        if (T[q] === Infinity) continue;
        const p = ((v & 1) ? a : 1 - a) * ((v >> 1) ? b : 1 - b) + 1e-4;
        sx += p * ux[q]; sy += p * uy[q]; w += p;
      }
      const l = Math.sqrt(sx * sx + sy * sy);
      if (!w) { D.x = D.y = 0; return false; }
      if (l > 1e-6) { D.x = sx / l; D.y = sy / l; } else { D.x = D.y = 0; }
      return true;
    }
  }

  /* ------------------------------ simulation ------------------------------ */

  class Simulation {
    constructor(plan, graine = 7) {
      this.graine = graine;
      for (const c of ['x', 'y', 'ox', 'oy', 'vx', 'vy', 'hx', 'hy', 'r', 'v0', 'imp', 'ax', 'ay', 'mx', 'my', 'dl', 'ex', 'ey'])
        this[c] = new Float32Array(MAX);
      this.f = new Uint8Array(MAX);
      this.paires = new Int32Array(MAX * 24);
      this.pairesR = new Float32Array(MAX * 12);
      this.charger(plan);
    }

    charger(plan) {
      this.plan = plan;
      this.geometrie();
      this.recommencer();
    }

    // À appeler quand obstacles ou arrivées changent ; les personnes présentes restent en place.
    geometrie() {
      const { w, h, obstacles, foules } = this.plan;
      const pas = Math.max(0.2, Math.sqrt(w * h / 60000));
      const nx = Math.ceil(w / pas) + 1, ny = Math.ceil(h / pas) + 1;
      this.pas = pas; this.nx = nx; this.ny = ny;

      // Obstacles communs dans `base`, obstacles sélectifs rangés à part
      const base = this.base = new Float32Array(nx * ny).fill(1.5);
      this.murs = [];
      const selectifs = [];
      for (const o of obstacles) {
        const passe = o.passe && o.passe.length ? o.passe : null;
        for (const p of primitives(o)) {
          p.bloque = passe ? foules.map(f => !passe.includes(f.id)) : null;
          this.murs.push(p);
          if (passe) selectifs.push(p); else this.tracer(base, p);
        }
      }
      this.navs = foules.map((f, i) => {
        const nav = new Navigation(nx, ny, pas);
        let carte = base;
        const siens = selectifs.filter(p => p.bloque[i]);
        if (siens.length) { carte = base.slice(); for (const p of siens) this.tracer(carte, p); }
        nav.preparer(carte);
        nav.lancer(f.arr, null);
        nav.avancer(Infinity);
        return nav;
      });
      this.tour = 0;

      // Index spatial des obstacles
      const cx = this.mnx = Math.ceil(w / CELL_MUR) + 1, cy = this.mny = Math.ceil(h / CELL_MUR) + 1;
      this.casesMurs = Array.from({ length: cx * cy }, () => null);
      const marge = 0.6;
      for (const p of this.murs) {
        const [x0, y0, x1, y1] = p.b;
        for (let j = Math.max(0, Math.floor((y0 - marge) / CELL_MUR)); j <= Math.min(cy - 1, Math.floor((y1 + marge) / CELL_MUR)); j++)
          for (let i = Math.max(0, Math.floor((x0 - marge) / CELL_MUR)); i <= Math.min(cx - 1, Math.floor((x1 + marge) / CELL_MUR)); i++)
            if (distance(p, (i + 0.5) * CELL_MUR, (j + 0.5) * CELL_MUR) < marge + 0.71 * CELL_MUR) {
              const k = j * cx + i; (this.casesMurs[k] || (this.casesMurs[k] = [])).push(p);
            }
      }
      this.gnx = Math.ceil(w / CELL) + 1; this.gny = Math.ceil(h / CELL) + 1;
      this.debut = new Int32Array(this.gnx * this.gny + 1);
      this.ordre = new Int32Array(MAX);
      this.dnx = Math.ceil(w / CELL_DENS) + 1; this.dny = Math.ceil(h / CELL_DENS) + 1;
      this.dens = new Float32Array(this.dnx * this.dny);
      this.densF = foules.map(() => new Float32Array(this.dnx * this.dny));
      if (this.n) this.densite();
    }

    tracer(carte, p) {
      const { nx, ny, pas } = this, m = 1.5;
      for (let j = Math.max(0, Math.floor((p.b[1] - m) / pas)); j <= Math.min(ny - 1, Math.ceil((p.b[3] + m) / pas)); j++)
        for (let i = Math.max(0, Math.floor((p.b[0] - m) / pas)); i <= Math.min(nx - 1, Math.ceil((p.b[2] + m) / pas)); i++) {
          const d = distance(p, i * pas, j * pas), k = j * nx + i;
          if (d < carte[k]) carte[k] = d;
        }
    }

    recommencer() {
      const F = this.plan.foules;
      this.alea = hasard(this.graine);
      this.n = 0; this.t = 0; this.pasFaits = 0;
      this.entres = F.map(() => 0); this.arrives = F.map(() => 0);
      this.credit = F.map(() => 0);
      this.recents = [];                       // instants d'arrivée des 10 dernières secondes
      this.densMax = 0; this.densPic = 0; this.sansIssue = 0; this.derniere = 0;
      this.histo = [{ t: 0, arr: 0 }];
      F.forEach((f, i) => this.placer(i, Math.round(f.nb || 0)));
      this.demande = F.map((f, i) => Math.round(f.nb || 0) - this.entres[i]);
      this.densite();
    }

    get total() { return this.arrives.reduce((a, b) => a + b, 0); }
    get debit() { return this.recents.length * 60 / Math.min(10, Math.max(1, this.t)); }
    get fini() {
      return this.n === 0 && this.t > 0 && this.plan.foules.every(f => !(f.debit > 0));
    }

    /* --- apparition des personnes --- */

    libre(x, y, f, ecart) {
      const { w, h } = this.plan;
      if (x < 0.2 || y < 0.2 || x > w - 0.2 || y > h - 0.2) return false;
      const c = this.casesMurs[((y / CELL_MUR) | 0) * this.mnx + ((x / CELL_MUR) | 0)];
      if (c) for (const p of c) if ((!p.bloque || p.bloque[f]) && distance(p, x, y) < 0.22) return false;
      if (this.semis) {
        const i0 = (x / 0.5) | 0, j0 = (y / 0.5) | 0;
        for (let j = j0 - 2; j <= j0 + 2; j++) for (let i = i0 - 2; i <= i0 + 2; i++) {
          const l = this.semis.get(j * 4096 + i);
          if (l) for (const k of l) if ((this.x[k] - x) ** 2 + (this.y[k] - y) ** 2 < ecart * ecart) return false;
        }
        return true;
      }
      for (let k = 0; k < this.n; k++) if ((this.x[k] - x) ** 2 + (this.y[k] - y) ** 2 < ecart * ecart) return false;
      return true;
    }

    ajouter(x, y, f) {
      if (this.n >= MAX) return false;
      const k = this.n++, a = this.alea;
      this.x[k] = this.ox[k] = this.mx[k] = x; this.y[k] = this.oy[k] = this.my[k] = y;
      this.vx[k] = this.vy[k] = this.imp[k] = this.dl[k] = 0;
      this.r[k] = R_MIN + (R_MAX - R_MIN) * a();
      // Vitesse individuelle : loi normale tronquée autour de la moyenne de la foule
      const g = Math.sqrt(-2 * Math.log(1 - a())) * Math.cos(6.2832 * a());
      this.v0[k] = Math.min(1.45, Math.max(0.6, 1 + 0.16 * g));
      const D = { x: 0, y: 0 };
      this.navs[f].direction(x, y, D);
      const l = Math.hypot(D.x, D.y) || 1;
      this.hx[k] = D.x / l || 1; this.hy[k] = D.y / l || 0;
      this.f[k] = f;
      this.entres[f]++;
      if (this.semis) {
        const c = ((y / 0.5) | 0) * 4096 + ((x / 0.5) | 0);
        if (!this.semis.has(c)) this.semis.set(c, []);
        this.semis.get(c).push(k);
      }
      return k + 1;   // indice + 1, pour qu'une réussite soit toujours « vraie »
    }

    tirer(zones, total) {
      let u = this.alea() * total;
      for (const z of zones) { u -= z.aire; if (u <= 0) return z; }
      return zones[zones.length - 1];
    }

    placer(f, nb) {
      const zones = this.plan.foules[f].dep.map(z => {
        const b = boite(z); return { z, b, aire: Math.max(1e-6, (b[2] - b[0]) * (b[3] - b[1])) };
      });
      if (!zones.length || !nb) return;
      const total = zones.reduce((s, z) => s + z.aire, 0);
      if (!this.semis) this.semis = new Map();
      this.semis.clear();
      for (let k = 0; k < this.n; k++) {
        const c = ((this.y[k] / 0.5) | 0) * 4096 + ((this.x[k] / 0.5) | 0);
        if (!this.semis.has(c)) this.semis.set(c, []);
        this.semis.get(c).push(k);
      }
      // On commence espacé puis on resserre si la zone est petite
      let reste = nb;
      for (const ecart of [0.8, 0.62, 0.52, 0.46]) {
        for (let e = 0; e < nb * 14 && reste > 0; e++) {
          const { z, b } = this.tirer(zones, total);
          const x = b[0] + this.alea() * (b[2] - b[0]), y = b[1] + this.alea() * (b[3] - b[1]);
          if (dansZone(z, x, y) && this.libre(x, y, f, ecart) && this.ajouter(x, y, f)) reste--;
        }
        if (!reste) break;
      }
      this.semis = null;
    }

    // Pinceau : ajoute une grappe de personnes autour d'un point
    semer(f, x, y, nb, rayon) {
      let fait = 0;
      for (let e = 0; e < nb * 12 && fait < nb; e++) {
        const a = this.alea() * 6.2832, d = Math.sqrt(this.alea()) * rayon;
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
        if (this.libre(px, py, f, 0.46) && this.ajouter(px, py, f)) fait++;
      }
      return fait;
    }

    retirer(k) {
      const d = --this.n;
      if (k === d) return;
      for (const c of ['x', 'y', 'ox', 'oy', 'vx', 'vy', 'hx', 'hy', 'r', 'v0', 'imp', 'mx', 'my', 'dl', 'f']) this[c][k] = this[c][d];
    }

    /* --- densité (noyau gaussien, personnes par m²) --- */

    densite() {
      const { dens, densF, dnx, dny } = this, R2 = 0.49, A = 1 / (Math.PI * R2);
      dens.fill(0); for (const d of densF) d.fill(0);
      for (let k = 0; k < this.n; k++) {
        const x = this.x[k] / CELL_DENS, y = this.y[k] / CELL_DENS, i0 = Math.round(x), j0 = Math.round(y), df = densF[this.f[k]];
        for (let j = Math.max(0, j0 - 3); j <= Math.min(dny - 1, j0 + 3); j++)
          for (let i = Math.max(0, i0 - 3); i <= Math.min(dnx - 1, i0 + 3); i++) {
            const g = A * Math.exp(-((i - x) ** 2 + (j - y) ** 2) * CELL_DENS * CELL_DENS / R2), q = j * dnx + i;
            dens[q] += g; df[q] += g;
          }
      }
      let m = 0;
      for (let k = 0; k < this.n; k++) {
        const q = Math.round(this.y[k] / CELL_DENS) * dnx + Math.round(this.x[k] / CELL_DENS);
        this.dl[k] = dens[q]; if (dens[q] > m) m = dens[q];
      }
      this.densMax = m; if (m > this.densPic) this.densPic = m;
    }

    // Surcoût de trajet : on évite les bouchons, et davantage encore ceux des autres foules
    surcout(f) {
      const { dens, densF, dnx, dny } = this, siens = densF[f];
      return (x, y) => {
        const q = Math.min(dny - 1, Math.round(y / CELL_DENS)) * dnx + Math.min(dnx - 1, Math.round(x / CELL_DENS));
        const r = dens[q] + 0.8 * (dens[q] - siens[q]);
        return r > 0.4 ? 1 + 0.32 * (r - 0.4) ** 1.4 : 1;
      };
    }

    /* --- un mur sépare-t-il deux personnes ? (marche le long de la carte des distances) --- */

    separes(x, y, dx, dy, d) {
      const { base, nx, ny, pas } = this;
      for (let s = 0.12; s < d;) {
        const fx = (x + dx * s) / pas, fy = (y + dy * s) / pas, i = fx | 0, j = fy | 0;
        if (i < 0 || j < 0 || i >= nx - 1 || j >= ny - 1) return false;
        const a = fx - i, b = fy - j, k = j * nx + i;
        const v = (base[k] * (1 - a) + base[k + 1] * a) * (1 - b) + (base[k + nx] * (1 - a) + base[k + nx + 1] * a) * b;
        if (v < 0.09) return true;
        s += v > 0.12 ? v : 0.12;
      }
      return false;
    }

    /* --- un pas de temps --- */

    avancer() {
      const P = this.plan, F = P.foules, alea = this.alea, options = P.options || {};
      const presse = options.empressement == null ? 0.3 : options.empressement;
      const { x, y, vx, vy, r, v0, imp, f, ex, ey, ax, ay, dl, hx, hy, mx, my, ox, oy } = this;
      this.t += DT; this.pasFaits++;

      // Arrivées continues
      F.forEach((foule, i) => {
        if (!(foule.debit > 0) || !foule.dep.length) return;
        this.credit[i] = Math.min(12, this.credit[i] + foule.debit / 60 * DT);
        for (let e = 0; e < 8 && this.credit[i] >= 1; e++) {
          const z = foule.dep[(alea() * foule.dep.length) | 0], b = boite(z);
          const px = b[0] + alea() * (b[2] - b[0]), py = b[1] + alea() * (b[3] - b[1]);
          if (dansZone(z, px, py) && this.libre(px, py, i, 0.7)) {
            const k = this.ajouter(px, py, i);
            if (!k) break;
            const v = 0.8 * (foule.v || 1.3);
            vx[k - 1] = hx[k - 1] * v; vy[k - 1] = hy[k - 1] * v;
            this.credit[i] -= 0.75 + 0.5 * alea();
          }
        }
      });

      // Cartes : densité 4 fois par seconde, navigation recalculée par tranches
      if (this.pasFaits % 5 === 0) this.densite();
      if (options.bouchons !== false && this.navs.length) {
        const nav = this.navs[this.tour % this.navs.length];
        if (!nav.enCours) nav.lancer(F[this.tour % this.navs.length].arr, this.surcout(this.tour % this.navs.length));
        if (nav.avancer(4000)) this.tour++;
      }

      // Grille des voisins (tri par dénombrement)
      const n = this.n, { gnx, gny, debut, ordre } = this;
      debut.fill(0);
      const cell = k => Math.min(gny - 1, (y[k] / CELL) | 0) * gnx + Math.min(gnx - 1, (x[k] / CELL) | 0);
      for (let k = 0; k < n; k++) debut[cell(k) + 1]++;
      for (let c = 0; c < gnx * gny; c++) debut[c + 1] += debut[c];
      const curseur = debut.slice();
      for (let k = 0; k < n; k++) ordre[curseur[cell(k)]++] = k;

      // Directions souhaitées
      const D = { x: 0, y: 0 }, vs = this.vs || (this.vs = new Float32Array(MAX));
      let sansIssue = 0;
      const attend = F.map(foule => this.t < (foule.attente || 0));
      for (let k = 0; k < n; k++) {
        const i = f[k];
        if (attend[i]) {
          // En attente : on reste à sa place, on y revient si on a été écarté
          const dx = mx[k] - x[k], dy = my[k] - y[k], d = Math.hypot(dx, dy);
          vs[k] = d > 0.35 ? Math.min(0.7, d) : 0;
          ex[k] = d > 0.35 ? dx / d : 0; ey[k] = d > 0.35 ? dy / d : 0;
        } else {
          if (!this.navs[i].direction(x[k], y[k], D)) sansIssue++;
          ex[k] = D.x; ey[k] = D.y;
          vs[k] = D.x || D.y ? v0[k] * (F[i].v || 1.3) * (0.92 + 0.27 * presse) : 0;
        }
      }
      this.sansIssue = sansIssue;

      // Forces
      const T = 0.62 - 0.4 * presse, K = 1.5, T0 = 3;
      let np = 0;
      for (let k = 0; k < n; k++) {
        const xi = x[k], yi = y[k], vxi = vx[k], vyi = vy[k], ri = r[k], exi = ex[k], eyi = ey[k], serre = dl[k] > 1.6;
        const portee = serre ? 2 : PORTEE, port2 = portee * portee, voisinage = serre ? 1 : 2;
        const prochesMurs = this.base[Math.min(this.ny - 1, Math.round(yi / this.pas)) * this.nx + Math.min(this.nx - 1, Math.round(xi / this.pas))];
        const ci = Math.min(gnx - 1, (xi / CELL) | 0), cj = Math.min(gny - 1, (yi / CELL) | 0);
        let fx = 0, fy = 0, vlim = vs[k], deFace = false;
        for (let j = Math.max(0, cj - voisinage); j <= Math.min(gny - 1, cj + voisinage); j++) {
          const deb = debut[j * gnx + Math.max(0, ci - voisinage)], fin = debut[j * gnx + Math.min(gnx - 1, ci + voisinage) + 1];
          for (let q = deb; q < fin; q++) {
            const m = ordre[q];
            if (m === k) continue;
            const dx = x[m] - xi, dy = y[m] - yi, d2 = dx * dx + dy * dy;
            if (d2 > port2 || d2 < 1e-9) continue;
            const d = Math.sqrt(d2), nxm = dx / d, nym = dy / d;
            const oppose = exi * ex[m] + eyi * ey[m] < -0.1;
            const g = imp[k] > imp[m] ? imp[k] : imp[m];
            // De face et coincé, on pivote les épaules : l'encombrement diminue
            const R = (ri + r[m]) * (oppose || !vs[m] ? 1 - 0.34 * g : 1 - 0.06 * g);
            if (k < m && d < R + 0.14 && np < this.pairesR.length) {
              this.paires[2 * np] = k; this.paires[2 * np + 1] = m; this.pairesR[np++] = R;
            }
            if (prochesMurs < d && this.separes(xi, yi, nxm, nym, d)) continue;

            const devant = nxm * exi + nym * eyi, ecart = d - R;
            if (oppose && ecart < 0.8) deFace = true;
            const vue = 0.25 + 0.75 * (1 + devant) / 2;
            // Répulsion de proximité
            if (ecart < 0.5) {
              const a = 1.5 * Math.exp(-ecart / 0.12) * vue;
              fx -= a * nxm; fy -= a * nym;
            }
            // Distance de sécurité avec la personne devant
            if (devant > 0.25 && Math.abs(dx * eyi - dy * exi) < R * 0.95) {
              const vm = vx[m] * exi + vy[m] * eyi;
              if (vm > -0.15) {
                const lim = (ecart > 0 ? ecart : 0) / T + 0.55 * (vm > 0 ? vm : 0);
                if (lim < vlim) vlim = lim;
              } else if (ecart < 0.35 && vlim > 0.45) vlim = 0.45;
            }
            // Anticipation des collisions
            const wx = vxi - vx[m], wy = vyi - vy[m], a = wx * wx + wy * wy;
            if (a > 0.01) {
              const b = dx * wx + dy * wy;
              if (b > 0) {
                const c = d2 - Math.min(R * R, 0.98 * d2), delta = b * b - a * c;
                if (delta > 1e-6) {
                  const s = Math.sqrt(delta), t = (b - s) / a;
                  if (t > 0 && t < 6) {
                    const tt = t < 0.25 ? 0.25 : t;
                    let c0 = K * Math.exp(-tt / T0) * (2 / tt + 1 / T0) / (a * tt * tt) * vue;
                    let gx = -c0 * (wx - (b * wx - a * dx) / s), gy = -c0 * (wy - (b * wy - a * dy) / s);
                    // Face à face parfait : on se décale plutôt sur sa droite
                    if (oppose) { const e = 0.35 * Math.min(1, 1 / tt); gx -= eyi * e; gy += exi * e; }
                    const l = Math.sqrt(gx * gx + gy * gy);
                    if (l > 4) { gx *= 4 / l; gy *= 4 / l; }
                    fx += gx; fy += gy;
                  }
                }
              }
            }
          }
        }
        // Murs
        const murs = this.casesMurs[((yi / CELL_MUR) | 0) * this.mnx + ((xi / CELL_MUR) | 0)];
        if (murs) for (const p of murs) {
          if (p.bloque && !p.bloque[f[k]]) continue;
          const e = distance(p, xi, yi) - ri;
          if (e < 0.4) { const a = 2.2 * Math.exp(-(e > 0 ? e : 0) / 0.08); fx += a * N.x; fy += a * N.y; }
        }
        // Coincé depuis un moment : on se décale, sur sa droite si l'on est face à quelqu'un
        if (imp[k] > 0.3 && vs[k]) {
          const cote = deFace || v0[k] > 1 ? 1 : -1, a = 1.1 * (imp[k] - 0.3) * (0.6 + 0.8 * alea()) * cote;
          fx -= eyi * a; fy += exi * a;
        }
        const l = Math.sqrt(fx * fx + fy * fy), lmax = 9;
        if (l > lmax) { fx *= lmax / l; fy *= lmax / l; }
        ax[k] = fx + (vlim * exi - vxi) / 0.4 + (alea() - 0.5) * 0.5;
        ay[k] = fy + (vlim * eyi - vyi) / 0.4 + (alea() - 0.5) * 0.5;
      }

      // Intégration
      for (let k = 0; k < n; k++) {
        ox[k] = x[k]; oy[k] = y[k];
        let nvx = vx[k] + ax[k] * DT, nvy = vy[k] + ay[k] * DT;
        const s = Math.sqrt(nvx * nvx + nvy * nvy), smax = Math.max(0.8, 1.25 * vs[k]);
        if (s > smax) { nvx *= smax / s; nvy *= smax / s; }
        x[k] += nvx * DT; y[k] += nvy * DT;
      }

      // Contacts entre corps puis avec les murs
      const { paires, pairesR } = this;
      for (let it = 0; it < 4; it++) {
        for (let q = 0; q < np; q++) {
          const a = paires[2 * q], b = paires[2 * q + 1], dx = x[b] - x[a], dy = y[b] - y[a], d2 = dx * dx + dy * dy, R = pairesR[q];
          if (d2 >= R * R || d2 < 1e-9) continue;
          const d = Math.sqrt(d2), c = 0.42 * (R - d) / d;
          x[a] -= c * dx; y[a] -= c * dy; x[b] += c * dx; y[b] += c * dy;
        }
        for (let k = 0; k < n; k++) this.murer(k);
      }

      // Vitesse réelle, orientation, impatience
      for (let k = 0; k < n; k++) {
        const nvx = (x[k] - ox[k]) / DT, nvy = (y[k] - oy[k]) / DT;
        vx[k] = nvx; vy[k] = nvy;
        const s = Math.sqrt(nvx * nvx + nvy * nvy);
        const px = s > 0.25 ? nvx / s : ex[k], py = s > 0.25 ? nvy / s : ey[k], a = s > 0.25 ? 0.18 : 0.05;
        hx[k] += a * (px - hx[k]); hy[k] += a * (py - hy[k]);
        const lent = vs[k] > 0 && nvx * ex[k] + nvy * ey[k] < 0.15 * vs[k];
        imp[k] = lent ? Math.min(1, imp[k] + DT / 3) : Math.max(0, imp[k] - DT / 1.2);
      }

      // Arrivées
      for (let k = this.n - 1; k >= 0; k--) {
        const i = f[k];
        if (attend[i]) continue;
        for (const z of F[i].arr) if (dansZone(z, x[k], y[k])) {
          this.arrives[i]++; this.recents.push(this.t); this.derniere = this.t;
          this.retirer(k); break;
        }
      }
      while (this.recents.length && this.recents[0] < this.t - 10) this.recents.shift();
      if (this.pasFaits % 10 === 0 && !this.finNotee) this.noter();
      this.finNotee = this.fini;
    }

    // Repousse une personne hors des obstacles et des bords du plan
    murer(k) {
      const { x, y } = this, { w, h } = this.plan, r = this.r[k];
      const c = this.casesMurs[Math.max(0, Math.min(this.mny - 1, (y[k] / CELL_MUR) | 0)) * this.mnx + Math.max(0, Math.min(this.mnx - 1, (x[k] / CELL_MUR) | 0))];
      if (c) for (const p of c) {
        if (p.bloque && !p.bloque[this.f[k]]) continue;
        const d = distance(p, x[k], y[k]);
        if (d < r) { const e = Math.min(r - d, 0.5); x[k] += e * N.x; y[k] += e * N.y; }
      }
      x[k] = x[k] < r ? r : x[k] > w - r ? w - r : x[k];
      y[k] = y[k] < r ? r : y[k] > h - r ? h - r : y[k];
    }

    noter() {
      const h = this.histo;
      h.push({ t: this.t, arr: this.total });
      if (h.length > 1200) this.histo = h.filter((_, i) => i % 2 === 0 || i === h.length - 1);
    }
  }

  Simulation.DT = DT; Simulation.MAX = MAX; Simulation.CELL_DENS = CELL_DENS;
  Simulation.boite = boite; Simulation.dansZone = dansZone;
  Simulation.primitives = primitives; Simulation.distance = distance;
  return Simulation;
});
