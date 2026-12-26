/* Dessin du plan et des personnes sur canvas. */
(function (racine) {
  'use strict';
  const S = racine.Simulation;

  const PALETTES = {
    clair: {
      foules: ['#1d5fd6', '#e8431f', '#0e9a6b', '#e39a00', '#a13fb0'],
      tetes: ['#0d3480', '#8f210a', '#065a3d', '#8a5a00', '#5e1c69'],
      fond: '#ffffff', encre: '#16263a', texte: 'rgba(22,38,58,.62)', texteClair: '#ffffff', ombre: 'rgba(16,34,58,.17)', selection: '#e8431f',
      sol: { dalle: '#eff1f3', quai: '#eff1f3', bande: '#dde1e6', herbe: '#69b877', route: '#c3c9d1', bordure: '#9aa4b1', ligne: '#ffffff', rail: '#8d97a5', rameSol: '#dfe5ec', podo: '#f4c62e', escalier: '#e2e6eb' },
      marche: '#c2c9d2', craie: '#ffffff',
      look: { immeuble: '#22395a', siege: '#a9b4c2', barriere: '#5d6e83', rame: '#16263a', borne: '#3a4f6a', bois: '#a8713f', arbre: '#2f8f4c', vitre: '#5fa9d8', scene: '#16263a' },
      chaleur: [[255, 214, 199, 0], [255, 190, 166, 200], [240, 104, 62, 235], [196, 44, 14, 245], [110, 16, 2, 250]],
    },
    sombre: {
      foules: ['#4f8dff', '#ef4e2b', '#1fa87a', '#cfa010', '#c95fdc'],
      tetes: ['#cfe0ff', '#ffd3c6', '#c2f0de', '#fbe9b0', '#f5d3fb'],
      fond: '#141b26', encre: '#c9d6e6', texte: 'rgba(214,226,240,.6)', texteClair: '#dbe6f3', ombre: 'rgba(0,0,0,.35)', selection: '#ff8a68',
      sol: { dalle: '#1b2431', quai: '#1b2431', bande: '#263243', herbe: '#1f5233', route: '#0f151e', bordure: '#46566b', ligne: '#46556a', rail: '#0c1118', rameSol: '#222e3f', podo: '#8f7a22', escalier: '#222d3c' },
      marche: '#34435a', craie: '#6fa583',
      look: { immeuble: '#33486a', siege: '#465871', barriere: '#7c90aa', rame: '#c9d6e6', borne: '#5f7898', bois: '#9b6a3f', arbre: '#3f9a5a', vitre: '#5fa9d8', scene: '#4a5f80' },
      chaleur: [[90, 30, 16, 0], [122, 38, 18, 190], [205, 66, 32, 225], [255, 128, 88, 240], [255, 222, 206, 250]],
    },
  };

  const chemin = (c, pts) => { c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); };

  function tracerObstacle(c, o) {
    c.beginPath();
    if (o.t === 'poteau') c.arc(o.x, o.y, o.r, 0, 7);
    else if (o.t === 'bloc') {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2, a = o.a || 0, co = Math.cos(a), si = Math.sin(a);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], i) => {
        const x = u * o.w / 2, y = v * o.h / 2, px = cx + x * co - y * si, py = cy + x * si + y * co;
        i ? c.lineTo(px, py) : c.moveTo(px, py);
      });
      c.closePath();
    } else o.pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
  }

  function remplir(c, o, couleur) {
    if (o.t === 'mur') { c.strokeStyle = couleur; c.lineWidth = o.e || 0.2; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); }
    else { c.fillStyle = couleur; c.fill(); }
  }

  function tracerZone(c, z) {
    if (z.pts) { chemin(c, z.pts); c.closePath(); } else { c.beginPath(); c.rect(z.x, z.y, z.w, z.h); }
  }

  // Le contexte est déjà mis à l'échelle : on dessine en mètres. `px` est la taille d'un pixel.
  function dessinerSol(c, plan, pal, px) {
    c.fillStyle = pal.fond; c.fillRect(0, 0, plan.w, plan.h);
    for (const s of plan.sol || []) {
      if (s.t === 'texte') continue;
      c.fillStyle = pal.sol[s.c] || pal.sol.dalle;
      if (s.t === 'ellipse') { c.beginPath(); c.ellipse(s.x, s.y, s.rx, s.ry, 0, 0, 7); c.fill(); }
      else if (s.t === 'terrain') {
        c.strokeStyle = pal.craie; c.lineWidth = Math.max(0.12, px); c.strokeRect(s.x, s.y, s.w, s.h);
        const m = s.x + s.w / 2, n = s.y + s.h / 2;
        c.beginPath(); c.moveTo(m, s.y); c.lineTo(m, s.y + s.h); c.moveTo(m + 2.2, n); c.arc(m, n, 2.2, 0, 7);
        for (const x of [s.x, s.x + s.w - 3.2]) c.rect(x, n - 3.6, 3.2, 7.2);
        c.stroke();
      } else {
        c.fillRect(s.x, s.y, s.w, s.h);
        if (s.c === 'escalier') {
          c.strokeStyle = pal.marche; c.lineWidth = Math.max(0.05, px); c.beginPath();
          if (s.w > s.h * 1.05 || s.h < 5) for (let y = s.y + 0.35; y < s.y + s.h; y += 0.35) { c.moveTo(s.x, y); c.lineTo(s.x + s.w, y); }
          else for (let x = s.x + 0.35; x < s.x + s.w; x += 0.35) { c.moveTo(x, s.y); c.lineTo(x, s.y + s.h); }
          c.stroke();
        }
      }
    }
  }

  function dessinerZones(c, plan, pal, px) {
    plan.foules.forEach(f => {
      const col = pal.foules[f.c % 5];
      for (const z of f.dep) {
        tracerZone(c, z); c.globalAlpha = 0.09; c.fillStyle = col; c.fill();
        c.globalAlpha = 0.75; c.strokeStyle = col; c.lineWidth = 1.2 * px; c.setLineDash([4 * px, 4 * px]); c.stroke(); c.setLineDash([]);
      }
      for (const z of f.arr) {
        const [x0, y0, x1, y1] = S.boite(z);
        c.save(); tracerZone(c, z); c.globalAlpha = 0.2; c.fillStyle = col; c.fill(); c.clip();
        c.globalAlpha = 0.75; c.strokeStyle = col; c.lineWidth = 2 * px; c.beginPath();
        for (let d = x0 - (y1 - y0) + f.c * 2 * px; d < x1; d += 8 * px) { c.moveTo(d, y1); c.lineTo(d + y1 - y0, y0); }
        c.stroke(); c.restore();
        tracerZone(c, z); c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = 1.6 * px; c.stroke();
      }
      c.globalAlpha = 1;
    });
  }

  function dessinerObstacles(c, plan, pal, px) {
    c.save(); c.translate(0.16, 0.2);
    for (const o of plan.obstacles) if (!['siege', 'barriere', 'vitre'].includes(o.look) && !o.passe) { tracerObstacle(c, o); remplir(c, o, pal.ombre); }
    c.restore();
    for (const o of plan.obstacles) {
      tracerObstacle(c, o);
      if (o.passe && o.passe.length) {
        const f = plan.foules.filter(q => o.passe.includes(q.id));
        remplir(c, o, f.length ? pal.foules[f[0].c % 5] : pal.encre);
        if (o.t !== 'mur') { c.strokeStyle = pal.encre; c.lineWidth = px; c.stroke(); }
      } else {
        remplir(c, o, pal.look[o.look] || pal.encre);
        if (o.look === 'arbre') { c.globalAlpha = 0.22; c.beginPath(); c.arc(o.x, o.y, o.r * 2.7, 0, 7); c.fill(); c.globalAlpha = 1; }
      }
    }
    // Textes, clairs quand ils tombent sur un obstacle plein
    const ecrire = (s, x, y, taille, a, dessus) => {
      if (taille / px < 7) return;
      c.save(); c.translate(x, y); if (a) c.rotate(a);
      c.font = `600 ${taille}px Overpass, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      // Halo de la couleur du sol : le nom reste lisible quand des gens passent dessous
      if (!dessus) { c.globalAlpha = 0.75; c.strokeStyle = pal.sol.dalle; c.lineWidth = taille * 0.28; c.lineJoin = 'round'; c.strokeText(s, 0, taille * 0.06); c.globalAlpha = 1; }
      c.fillStyle = dessus ? pal.texteClair : pal.texte; c.fillText(s, 0, taille * 0.06); c.restore();
    };
    const blocs = plan.obstacles.filter(o => o.t === 'bloc');
    for (const s of plan.sol || []) if (s.t === 'texte')
      ecrire(s.s, s.x, s.y, s.taille, s.a, blocs.some(b => !b.a && s.x > b.x && s.x < b.x + b.w && s.y > b.y && s.y < b.y + b.h));
    for (const o of blocs) if (o.nom) ecrire(o.nom, o.x + o.w / 2, o.y + o.h / 2, Math.min(1.4, Math.max(o.w, o.h) * 0.28), o.h > o.w ? -Math.PI / 2 : 0, true);
  }

  function dessinerPersonnes(c, sim, pal, px, alpha, neutre) {
    const { x, y, ox, oy, hx, hy, r, f, n } = sim, F = sim.plan.foules, detail = 1 / px > 12;
    const X = k => ox[k] + (x[k] - ox[k]) * alpha, Y = k => oy[k] + (y[k] - oy[k]) * alpha, mini = 1.7 * px;
    if (detail && !neutre) {
      c.fillStyle = pal.ombre; c.beginPath();
      for (let k = 0; k < n; k++) { const a = X(k) + 0.05, b = Y(k) + 0.07; c.moveTo(a + r[k], b); c.arc(a, b, r[k], 0, 7); }
      c.fill();
    }
    for (let i = 0; i < F.length; i++) {
      c.fillStyle = neutre ? pal.encre : pal.foules[F[i].c % 5]; c.beginPath();
      for (let k = 0; k < n; k++) if (f[k] === i) {
        const a = X(k), b = Y(k);
        if (neutre) { const q = Math.max(1.1 * px, 0.09); c.moveTo(a + q, b); c.arc(a, b, q, 0, 7); }
        else if (detail) {
          const t = Math.atan2(hy[k], hx[k]) + Math.PI / 2, u = r[k] * 1.12;
          c.moveTo(a + u * Math.cos(t), b + u * Math.sin(t)); c.ellipse(a, b, u, r[k] * 0.72, t, 0, 7);
        } else { const q = Math.max(mini, r[k] * 1.05); c.moveTo(a + q, b); c.arc(a, b, q, 0, 7); }
      }
      c.fill();
      if (detail && !neutre) {
        c.fillStyle = pal.tetes[F[i].c % 5]; c.beginPath();
        for (let k = 0; k < n; k++) if (f[k] === i) {
          const a = X(k) + hx[k] * 0.04, b = Y(k) + hy[k] * 0.04, q = r[k] * 0.5; c.moveTo(a + q, b); c.arc(a, b, q, 0, 7);
        }
        c.fill();
      }
    }
  }

  // Carte de chaleur : 0 à 6 personnes par m²
  function couleurChaleur(pal, v) {
    const t = Math.max(0, Math.min(0.9999, v / 6)) * 4, i = t | 0, a = t - i;
    return pal.chaleur[i].map((q, k) => q + (pal.chaleur[i + 1][k] - q) * a);
  }
  let tampon = null;
  function dessinerDensite(c, sim, pal) {
    const { dnx, dny, dens } = sim;
    if (!tampon || tampon.width !== dnx || tampon.height !== dny) { tampon = document.createElement('canvas'); tampon.width = dnx; tampon.height = dny; }
    const t = tampon.getContext('2d'), img = t.createImageData(dnx, dny);
    for (let k = 0; k < dens.length; k++) { const q = couleurChaleur(pal, dens[k]); for (let i = 0; i < 4; i++) img.data[4 * k + i] = q[i]; }
    t.putImageData(img, 0, 0);
    const d = S.CELL_DENS;
    c.save(); c.beginPath(); c.rect(0, 0, sim.plan.w, sim.plan.h); c.clip();
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(tampon, -d / 2, -d / 2, dnx * d, dny * d); c.restore();
  }

  function dessinerDirections(c, sim, i, pal, px) {
    const nav = sim.navs[i]; if (!nav) return;
    const { w, h, foules } = sim.plan, pas = Math.max(0.8, 20 * px), D = { x: 0, y: 0 }, l = pas * 0.34;
    c.strokeStyle = pal.foules[foules[i].c % 5]; c.lineWidth = 1.5 * px; c.lineCap = 'round'; c.globalAlpha = 0.8; c.beginPath();
    for (let y = pas / 2; y < h; y += pas) for (let x = pas / 2; x < w; x += pas) {
      const q = Math.round(y / nav.h) * nav.nx + Math.round(x / nav.h);
      if (nav.T[q] === Infinity || !nav.direction(x, y, D) || (!D.x && !D.y)) continue;
      const a = x + D.x * l, b = y + D.y * l;
      c.moveTo(x - D.x * l, y - D.y * l); c.lineTo(a, b);
      c.moveTo(a - (D.x + D.y) * l * 0.6, b - (D.y - D.x) * l * 0.6); c.lineTo(a, b); c.lineTo(a - (D.x - D.y) * l * 0.6, b - (D.y + D.x) * l * 0.6);
    }
    c.stroke(); c.globalAlpha = 1;
  }

  // Miniature : le plan et quelques points à la place des personnes
  function miniature(canvas, plan, pal) {
    const L = canvas.clientWidth || 132, H = canvas.clientHeight || 76, d = Math.min(3, racine.devicePixelRatio || 1);
    canvas.width = L * d; canvas.height = H * d;
    const c = canvas.getContext('2d'), s = Math.max(L / plan.w, H / plan.h), px = 1 / s;
    c.scale(d, d); c.translate((L - plan.w * s) / 2, (H - plan.h * s) / 2); c.scale(s, s);
    dessinerSol(c, plan, pal, px); dessinerObstacles(c, plan, pal, px);
    let g = 1; const alea = () => (g = (g * 16807) % 2147483647) / 2147483647;
    for (const f of plan.foules) {
      c.fillStyle = pal.foules[f.c % 5];
      const nb = Math.min(260, f.nb * 0.4 + f.debit * 0.25) / Math.max(1, f.dep.length);
      for (const z of f.dep) {
        const b = S.boite(z);
        for (let i = 0; i < nb; i++) {
          const x = b[0] + alea() * (b[2] - b[0]), y = b[1] + alea() * (b[3] - b[1]);
          if (S.dansZone(z, x, y)) { c.beginPath(); c.arc(x, y, Math.max(0.24, 1.3 * px), 0, 7); c.fill(); }
        }
      }
    }
  }

  racine.Rendu = { PALETTES, dessinerSol, dessinerZones, dessinerObstacles, dessinerPersonnes, dessinerDensite, dessinerDirections, tracerObstacle, tracerZone, couleurChaleur, miniature };
})(window);
