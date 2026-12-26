/*
 * Scénarios d'exemple. Chaque entrée fabrique un plan neuf (voir simulation.js pour le format).
 * `sol` est un simple décor dessiné sous les personnes, sans effet sur la simulation.
 */
(function (racine, fabrique) {
  if (typeof module === 'object' && module.exports) module.exports = fabrique();
  else racine.Scenarios = fabrique();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const bloc = (x, y, w, h, look, plus) => ({ t: 'bloc', x, y, w, h, ...(look && { look }), ...plus });
  const mur = (pts, e = 0.25, look) => ({ t: 'mur', pts, e, ...(look && { look }) });
  const poteau = (x, y, r, look) => ({ t: 'poteau', x, y, r, ...(look && { look }) });
  const zone = (x, y, w, h) => ({ x, y, w, h });
  const sol = (c, x, y, w, h) => ({ t: 'rect', c, x, y, w, h });
  const texte = (s, x, y, taille = 1, a = 0) => ({ t: 'texte', s, x, y, taille, a });
  const foule = (id, nom, c, o) => ({ id, nom, c, nb: 0, debit: 0, v: 1.3, attente: 0, dep: [], arr: [], ...o });
  const arrondi = v => Math.round(v * 100) / 100;

  /* ---------------------------------- stade ---------------------------------- */

  function stade() {
    const w = 66, h = 50, cx = w / 2, cy = h / 2, a0 = 17.5, b0 = 10.8, rangs = 8, pas = 0.92, nBlocs = 16;
    const obstacles = [], domicile = [], visiteurs = [];
    // Point du gradin à l'angle q (tour complet = 2π), à la distance d du premier rang
    const pt = (q, d) => [cx + (a0 + d) * Math.cos(q), cy + (b0 + d) * Math.sin(q)];
    const angle = i => (i / nBlocs) * 2 * Math.PI;      // allée numéro i
    const versAllee = (p, q) => {                       // distance d'un point à l'axe de l'allée
      const [x1, y1] = pt(q, 0), [x2, y2] = pt(q, 10), dx = x2 - x1, dy = y2 - y1;
      return Math.abs((p[0] - x1) * dy - (p[1] - y1) * dx) / Math.hypot(dx, dy);
    };
    const arc = (i, d, demi, n = 40) => {               // arc entre les allées i et i+1
      const res = [];
      for (let k = 0; k <= n; k++) {
        const p = pt(angle(i) + (k / n) * (angle(i + 1) - angle(i)), d);
        if (versAllee(p, angle(i)) >= demi && versAllee(p, angle(i + 1)) >= demi) res.push(p.map(arrondi));
      }
      const m = 5;
      return Array.from({ length: m }, (_, k) => res[Math.round(k * (res.length - 1) / (m - 1))]);
    };
    const estVisiteur = i => i === 14 || i === 15 || i === 0;
    for (let i = 0; i < nBlocs; i++) {
      for (let k = 1; k < rangs; k++) obstacles.push(mur(arc(i, k * pas, 0.75), 0.12, 'siege'));
      // Mur arrière des gradins, ouvert au droit des allées
      obstacles.push(mur(arc(i, rangs * pas + 0.1, 0.85), 0.3));
      const contour = [...arc(i, 0.1, 0.8), ...arc(i, rangs * pas - 0.1, 0.8).reverse()];
      (estVisiteur(i) ? visiteurs : domicile).push({ pts: contour });
    }
    // Barrière du terrain
    const tour = (d, de, a, n) => Array.from({ length: n + 1 }, (_, k) => pt(de + (k / n) * (a - de), d).map(arrondi));
    obstacles.push(mur(tour(-1.1, 0, 2 * Math.PI, 48), 0.2, 'barriere'));
    // Enceinte extérieure et ses portes
    const dExt = rangs * pas + 4.4;
    const portes = [[0.31, 1.9], [Math.PI / 2, 1.8], [2.5, 1.7], [Math.PI + 0.02, 1.8], [3.85, 1.7], [4.71, 1.8], [-0.36, 1.6]];
    const bords = portes.map(([q, l]) => {
      const p1 = pt(q - 0.01, dExt), p2 = pt(q + 0.01, dExt), parRad = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.02;
      return [q - l / parRad, q + l / parRad, q, l];
    }).sort((p, q) => p[2] - q[2]);
    const sorties = bords.map(([, , q, l]) => {
      const [x, y] = pt(q, dExt + 1.7);
      return zone(arrondi(x - l), arrondi(y - 0.8), arrondi(2 * l), 1.6);
    });
    bords.forEach((b, i) => {
      const suivant = i + 1 < bords.length ? bords[i + 1][0] : bords[0][0] + 2 * Math.PI;
      obstacles.push(mur(tour(dExt, b[1], suivant, Math.max(4, Math.round((suivant - b[1]) * 8))), 0.4));
    });
    // Séparation des visiteurs, du terrain jusqu'à l'enceinte
    for (const q of [angle(1), angle(14)])
      obstacles.push(mur([pt(q, -1.1).map(arrondi), pt(q, dExt).map(arrondi)], 0.2, 'barriere'));
    return {
      w, h, obstacles,
      sol: [
        { t: 'ellipse', c: 'dalle', x: cx, y: cy, rx: a0 + dExt, ry: b0 + dExt },
        { t: 'ellipse', c: 'herbe', x: cx, y: cy, rx: a0 - 1.1, ry: b0 - 1.1 },
        { t: 'terrain', x: cx - 12, y: cy - 6.6, w: 24, h: 13.2 },
      ],
      foules: [
        foule('dom', 'Supporters locaux', 0, { nb: 900, v: 1.3, dep: domicile, arr: sorties.filter((_, i) => i !== 0 && i !== 1) }),
        foule('vis', 'Visiteurs', 1, { nb: 165, v: 1.3, dep: visiteurs, arr: [sorties[0], sorties[1]] }),
      ],
      options: { bouchons: true, empressement: 0.4 },
    };
  }

  /* ------------------------------- rue piétonne ------------------------------- */

  function rue() {
    const w = 44, h = 15;
    return {
      w, h,
      sol: [sol('dalle', 0, 2, w, 11), sol('bande', 0, 7.35, w, 0.3), texte('Boulangerie', 7, 1, 0.8), texte('Librairie', 20, 1, 0.8),
        texte('Café', 34.5, 1, 0.8), texte('Pharmacie', 11, 14, 0.8), texte('Fleuriste', 26, 14, 0.8), texte('Cinéma', 38, 14, 0.8)],
      obstacles: [
        bloc(0, 0, w, 2, 'immeuble'), bloc(0, 13, w, 2, 'immeuble'),
        poteau(9, 7.5, 0.5, 'arbre'), poteau(19, 7.5, 0.5, 'arbre'), poteau(35, 7.5, 0.5, 'arbre'),
        bloc(25.5, 7.1, 2.6, 0.8, 'bois'),
        poteau(31.5, 3, 0.45, 'bois'), poteau(33.3, 3.1, 0.45, 'bois'), poteau(35.1, 3, 0.45, 'bois'), poteau(36.9, 3.1, 0.45, 'bois'),
        bloc(24.5, 12, 2.6, 1, 'bois'),
      ],
      foules: [
        foule('est', 'Vers la place', 0, { nb: 55, debit: 105, v: 1.35, dep: [zone(0.3, 2.6, 3, 9.8)], arr: [zone(42.8, 2, 1.2, 11)] }),
        foule('ouest', 'Vers la gare', 1, { nb: 55, debit: 105, v: 1.35, dep: [zone(40.7, 2.6, 3, 9.8)], arr: [zone(0, 2, 1.2, 11)] }),
      ],
      options: { bouchons: true, empressement: 0.3 },
    };
  }

  /* ------------------------------- quai de métro ------------------------------- */

  function metro() {
    const w = 32, h = 16, bas = 4.3, haut = 1.4, portes = [4.4, 11.2, 20.4, 27.2], demi = 0.85;
    const obstacles = [], sieges = [], attente = [], rame = [];
    // Deux voitures accolées : parois, puis façade percée de portes
    for (const [x0, x1] of [[0.8, 15.6], [16, 31.2]]) {
      obstacles.push(mur([[x0, bas], [x0, haut], [x1, haut], [x1, bas]], 0.2, 'rame'));
      const p = portes.filter(q => q > x0 && q < x1);
      [x0, ...p.map(q => q + demi)].forEach((d, i) => obstacles.push(mur([[d, bas], [i < p.length ? p[i] - demi : x1, bas]], 0.2, 'rame')));
      const milieux = [x0 + 0.1, ...p.slice(1).map((q, i) => (q + p[i]) / 2), x1 - 0.1];
      milieux.forEach((m, i) => {
        const g = i === 0 ? m : m - 1.25, d = i === milieux.length - 1 ? m : m + 1.25;
        if (d - g < 1.2) return;
        sieges.push(bloc(arrondi(g), 1.5, arrondi(Math.min(d - g, 2.5)), 0.55, 'siege'), bloc(arrondi(g), 3.65, arrondi(Math.min(d - g, 2.5)), 0.55, 'siege'));
      });
    }
    for (const q of portes) {
      rame.push(zone(q - 2.6, 2.1, 5.2, 1.5));
      attente.push(zone(q - 2.9, 4.75, 1.9, 2.1), zone(q + 1, 4.75, 1.9, 2.1));
    }
    const colonnes = [7.8, 15.8, 23.8].map(x => poteau(x, 9, 0.35));
    return {
      w, h,
      sol: [sol('rail', 0, 0, w, bas + 0.1), sol('rameSol', 0.8, haut, 14.8, bas - haut), sol('rameSol', 16, haut, 15.2, bas - haut),
        sol('quai', 0, bas + 0.1, w, 7.6), sol('podo', 0, bas + 0.28, w, 0.32),
        sol('escalier', 1, 12, 5.6, 4), sol('escalier', 25.4, 12, 5.6, 4), sol('escalier', 13.4, 12, 4.8, 4),
        texte('Sortie', 3.8, 14.3, 0.8), texte('Sortie', 28.2, 14.3, 0.8), texte('Accès', 15.8, 14.3, 0.8)],
      obstacles: [...obstacles, ...sieges, ...colonnes,
        bloc(0, 12, 1, 4, 'immeuble'), bloc(6.6, 12, 6.8, 4, 'immeuble'), bloc(18.2, 12, 7.2, 4, 'immeuble'), bloc(31, 12, 1, 4, 'immeuble'),
        bloc(8.6, 11, 2.6, 0.7, 'bois'), bloc(20.6, 11, 2.6, 0.7, 'bois')],
      foules: [
        foule('desc', 'Descendent', 1, { nb: 100, v: 1.25, attente: 1, dep: rame, arr: [zone(1.1, 15.1, 5.4, 0.9), zone(25.5, 15.1, 5.4, 0.9)] }),
        foule('mont', 'Montent', 0, { nb: 90, v: 1.2, attente: 16, dep: attente, arr: portes.map(q => zone(q - 0.9, 2.2, 1.8, 1)) }),
        foule('retard', 'Arrivent en courant', 3, { debit: 45, v: 1.7, dep: [zone(13.6, 15.1, 4.4, 0.8)], arr: portes.map(q => zone(q - 0.9, 2.2, 1.8, 1)) }),
      ],
      options: { bouchons: true, empressement: 0.4 },
    };
  }

  /* --------------------------------- portillons -------------------------------- */

  function portillons() {
    const w = 34, h = 17, xp = 16, obstacles = [], entree = ['ent'], sortie = ['sor'];
    // Onze passages de 0,66 m séparés par des bornes ; les six du haut servent à entrer
    const pas = 1.06, y0 = 2.3, n = 11;
    for (let i = 0; i <= n; i++) obstacles.push(bloc(xp, arrondi(y0 + i * pas - 0.2), 1.9, 0.4, 'borne'));
    for (let i = 0; i < n; i++)
      obstacles.push(bloc(xp + 0.85, arrondi(y0 + i * pas + 0.2), 0.14, 0.66, null, { passe: i < 6 ? entree : sortie }));
    return {
      w, h,
      sol: [sol('dalle', 0, 0, w, h), sol('escalier', 29.5, 1, 4.5, 6.2), sol('escalier', 29.5, 9.8, 4.5, 6.2), sol('escalier', 0, 1, 3.6, 5.6), sol('escalier', 0, 10.4, 3.6, 5.6),
        texte('Rue', 1.9, 3.8, 0.9), texte('Rue', 1.9, 13.2, 0.9), texte('Quais', 31.9, 4.1, 0.9), texte('Quais', 31.9, 12.9, 0.9)],
      obstacles: [
        bloc(0, 0, w, 1, 'immeuble'), bloc(0, 16, w, 1, 'immeuble'),
        bloc(xp + 0.6, 1, 0.7, 1.1), bloc(xp + 0.6, 14.16, 0.7, 1.84),
        bloc(0, 6.6, 3.6, 3.8, 'immeuble'), bloc(29.5, 7.2, 4.5, 2.6, 'immeuble'),
        bloc(8, 7.4, 1.6, 2.2, 'bois'), poteau(12, 4.2, 0.4), poteau(12, 12.8, 0.4), poteau(23.5, 4.2, 0.4), poteau(23.5, 12.8, 0.4),
        ...obstacles],
      foules: [
        foule('ent', 'Entrent', 0, { nb: 40, debit: 95, v: 1.3, dep: [zone(0.4, 1.4, 4.4, 4.8), zone(0.4, 10.8, 4.4, 4.8)], arr: [zone(33, 1, 1, 6.2), zone(33, 9.8, 1, 6.2)] }),
        foule('sor', 'Sortent', 1, { nb: 90, debit: 70, v: 1.4, dep: [zone(27, 1.4, 6.4, 5.4), zone(27, 10.2, 6.4, 5.4)], arr: [zone(0, 1, 1, 5.6), zone(0, 10.4, 1, 5.6)] }),
      ],
      options: { bouchons: true, empressement: 0.4 },
    };
  }

  /* ------------------------------------ bus ------------------------------------ */

  function bus() {
    const w = 28, h = 13, x0 = 7, x1 = 21, haut = 1.1, bas = 3.9, portes = [[8.6, 0.65], [14, 0.75], [19.6, 0.6]], obstacles = [];
    obstacles.push(mur([[x0, bas], [x0, haut], [x1, haut], [x1, bas]], 0.18, 'rame'));
    [x0, ...portes.map(([q, d]) => q + d)].forEach((d, i) => obstacles.push(mur([[d, bas], [i < 3 ? portes[i][0] - portes[i][1] : x1, bas]], 0.18, 'rame')));
    // Sièges côté fenêtres, poste de conduite à l'avant
    for (const x of [7.3, 8.5, 9.7, 10.9, 12.1, 15.4, 16.6, 17.8]) obstacles.push(bloc(x, 1.25, 0.8, 0.8, 'siege'));
    for (const x of [10.1, 11.4, 15.4, 16.7]) obstacles.push(bloc(x, 3.1, 0.8, 0.65, 'siege'));
    obstacles.push(bloc(19.9, 1.2, 0.98, 1.1, 'borne'));
    // Montée à l'avant, descente au milieu et à l'arrière
    obstacles.push(bloc(19, 3.82, 1.2, 0.16, null, { passe: ['mont'] }));
    obstacles.push(bloc(7.95, 3.82, 1.3, 0.16, null, { passe: ['desc'] }), bloc(13.25, 3.82, 1.5, 0.16, null, { passe: ['desc'] }));
    return {
      w, h,
      sol: [sol('route', 0, 0, w, 4.1), sol('rameSol', x0, haut, x1 - x0, bas - haut), sol('bordure', 0, 4.1, w, 0.22), sol('dalle', 0, 4.32, w, 6.7),
        texte('Bus', 13.9, 0.55, 0.7), texte('Boulangerie', 6, 12, 0.8), texte('Presse', 21.5, 12, 0.8)],
      obstacles: [
        bloc(0, 11, w, 2, 'immeuble'), ...obstacles,
        // Abribus ouvert côté chaussée
        mur([[16.2, 7.1], [16.2, 7.9], [21, 7.9], [21, 7.1]], 0.12, 'vitre'), bloc(17.2, 7.35, 2.6, 0.4, 'bois'),
        poteau(22.6, 5, 0.12), poteau(4.5, 5.4, 0.45, 'arbre'), poteau(25.5, 5.4, 0.45, 'arbre'), bloc(11.2, 10.4, 1.6, 0.6, 'bois'),
      ],
      foules: [
        foule('desc', 'Descendent', 1, { nb: 30, v: 1.15, attente: 1, dep: [zone(7.3, 2.15, 11.4, 0.95)], arr: [zone(0, 4.4, 0.8, 6.5), zone(27.2, 4.4, 0.8, 6.5)] }),
        foule('mont', 'Montent', 0, { nb: 32, v: 1.2, attente: 5, dep: [zone(16, 4.6, 6, 2.3)], arr: [zone(8, 2.15, 9.5, 0.95)] }),
        foule('pass', 'Passants', 2, { nb: 10, debit: 34, v: 1.35, dep: [zone(0.3, 7.6, 1.4, 3)], arr: [zone(27.2, 4.4, 0.8, 6.5)] }),
        foule('pass2', 'Passants pressés', 3, { nb: 6, debit: 22, v: 1.6, dep: [zone(26.3, 7.6, 1.4, 3)], arr: [zone(0, 4.4, 0.8, 6.5)] }),
      ],
      options: { bouchons: true, empressement: 0.35 },
    };
  }

  /* ----------------------------- grand passage piéton ---------------------------- */

  function carrefour() {
    const w = 44, h = 32, c = 9, d = 7;                 // emprise des immeubles d'angle
    const zebra = [];
    for (let x = c + 0.6; x < w - c - 0.6; x += 1.3) zebra.push(sol('ligne', x, d, 0.65, 3), sol('ligne', x, h - d - 3, 0.65, 3));
    for (let y = d + 3.6; y < h - d - 3.6; y += 1.3) zebra.push(sol('ligne', c, y, 3, 0.65), sol('ligne', w - c - 3, y, 3, 0.65));
    // Trottoirs d'angle : on attend autour de l'immeuble, côté carrefour
    const attente = (x, y) => [
      zone(x ? w - c - 2.3 : c - 0.6, y ? h - d + 0.3 : 1.5, 2.6, d - 1.9),
      zone(x ? w - c + 0.6 : 1.2, y ? h - d - 2.4 : d - 0.2, c - 1.8, 2.4)];
    const arrivee = (x, y) => [zone(x ? w - 1 : 0, y ? h - d - 3 : d - 0.6, 1, 3.6), zone(x ? w - c - 3 : c - 0.6, y ? h - 1 : 0, 3.6, 1)];
    const immeuble = (x, y) => bloc(x ? w - c + 0.6 : 0, y ? h - d + 0.6 : 0, c - 0.6, d - 0.6, 'immeuble');
    return {
      w, h,
      sol: [sol('route', 0, 0, w, h),
        ...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => sol('dalle', x ? w - c - 2.6 : 0, y ? h - d - 2.6 : 0, c + 2.6, d + 2.6)),
        ...zebra],
      obstacles: [immeuble(0, 0), immeuble(1, 0), immeuble(0, 1), immeuble(1, 1),
        ...[[c + 2, d + 2], [w - c - 2, d + 2], [c + 2, h - d - 2], [w - c - 2, h - d - 2]].map(([x, y]) => poteau(x, y, 0.18))],
      foules: [
        foule('no', 'Du nord-ouest', 0, { nb: 85, debit: 36, attente: 1, dep: attente(0, 0), arr: arrivee(1, 1) }),
        foule('ne', 'Du nord-est', 1, { nb: 85, debit: 36, attente: 1, dep: attente(1, 0), arr: arrivee(0, 1) }),
        foule('so', 'Du sud-ouest', 2, { nb: 85, debit: 36, attente: 1, dep: attente(0, 1), arr: arrivee(1, 0) }),
        foule('se', 'Du sud-est', 3, { nb: 85, debit: 36, attente: 1, dep: attente(1, 1), arr: arrivee(0, 0) }),
      ],
      options: { bouchons: true, empressement: 0.3 },
    };
  }

  /* ------------------------------ deux salles, un poteau ------------------------------ */

  function salles() {
    const w = 34, h = 15, m = w / 2, porte = 0.55, yb = 11.5;
    const salle = x => [
      mur([[x + 6.5 + 1.75 - porte, yb], [x + 1.2, yb], [x + 1.2, 1], [x + 15.3, 1], [x + 15.3, yb], [x + 8.25 + porte, yb]], 0.35)];
    return {
      w, h,
      sol: [sol('dalle', 1.2, 1, 14.1, 10.5), sol('dalle', m + 1.2, 1, 14.1, 10.5), texte('Sans poteau', 3.6, 13.4, 0.9), texte('Avec poteau', m + 3.6, 13.4, 0.9)],
      obstacles: [...salle(0), ...salle(m), poteau(m + 8.55, 10, 0.4), bloc(m - 0.2, 0, 0.4, h, 'immeuble')],
      foules: [
        foule('a', 'Salle de gauche', 0, { nb: 160, v: 1.4, dep: [zone(1.6, 1.4, 13.3, 7.4)], arr: [zone(6.2, 14, 4.1, 1)] }),
        foule('b', 'Salle de droite', 1, { nb: 160, v: 1.4, dep: [zone(m + 1.6, 1.4, 13.3, 7.4)], arr: [zone(m + 6.2, 14, 4.1, 1)] }),
      ],
      options: { bouchons: false, empressement: 0.7 },
    };
  }

  /* ------------------------------- sortie de concert ------------------------------- */

  function concert() {
    const w = 54, h = 34;
    const barrieres = [];
    for (const x of [15, 27, 39]) barrieres.push(mur([[x - 4.2, 15], [x + 4.2, 15]], 0.15, 'barriere'));
    return {
      w, h,
      sol: [sol('herbe', 0, 0, w, h), sol('dalle', 1, 8, w - 2, 25), texte('Sortie ouest', 4.6, 9.4, 1), texte('Sortie sud', 13.4, 32, 1), texte('Sortie principale', 38.6, 32, 1)],
      obstacles: [
        bloc(16, 1, 22, 5.5, 'scene', { nom: 'Scène' }), mur([[12, 8.2], [42, 8.2]], 0.15, 'barriere'), mur([[12, 8.2], [12, 1]], 0.15, 'barriere'), mur([[42, 8.2], [42, 1]], 0.15, 'barriere'),
        ...barrieres,
        mur([[1, 4.6], [1, 33], [7.8, 33]], 0.3), mur([[10.2, 33], [43.6, 33]], 0.3), mur([[47.6, 33], [53, 33], [53, 1], [42, 1]], 0.3), mur([[12, 1], [1, 1], [1, 2.6]], 0.3),
        bloc(22.5, 22.5, 3, 3, 'borne', { nom: 'Régie' }),
        bloc(3, 13, 2.2, 5, 'bois', { nom: 'Bar' }), bloc(48.4, 11, 2.2, 5, 'bois', { nom: 'Bar' }), bloc(33, 28.5, 5, 2.2, 'bois', { nom: 'Bar' }),
        poteau(12, 26, 0.6, 'arbre'), poteau(18, 29, 0.6, 'arbre'), poteau(43, 22, 0.6, 'arbre'),
      ],
      foules: [
        foule('pub', 'Public', 4, { nb: 760, v: 1.25, dep: [zone(13, 9, 28, 5.6), zone(11, 15.6, 32, 6)], arr: [zone(0, 2.4, 0.8, 2.4), zone(7.9, 33.3, 2.2, 0.7), zone(43.7, 33.3, 3.8, 0.7)] }),
        foule('sec', 'Secours', 0, { nb: 8, v: 1.8, attente: 10, dep: [zone(43.6, 30, 3.8, 2.4)], arr: [zone(25, 9.2, 4, 1.4)] }),
      ],
      options: { bouchons: true, empressement: 0.35 },
    };
  }

  function vide() {
    return {
      w: 30, h: 18, sol: [sol('dalle', 0, 0, 30, 18)], obstacles: [],
      foules: [foule('f1', 'Foule 1', 0, { nb: 60, debit: 0, v: 1.3, dep: [zone(1, 5, 4, 8)], arr: [zone(28.5, 5, 1.5, 8)] })],
      options: { bouchons: true, empressement: 0.3 },
    };
  }

  return [
    { id: 'stade', nom: 'Évacuation d’un stade', plan: stade, note: 'Les locaux et les visiteurs rejoignent chacun leurs portes. Effacez un pan de l’enceinte ou ajoutez une arrivée, puis recommencez : la courbe compare les deux essais.' },
    { id: 'metro', nom: 'Quai de métro', plan: metro, note: 'On laisse descendre avant de monter. Mettez l’attente de « Montent » à 0 s : les portes se bouchent et la descente dure plus de deux fois plus longtemps.' },
    { id: 'rue', nom: 'Rue piétonne', plan: rue, note: 'Deux flux opposés : des files se forment toutes seules. La vue Traces les fait apparaître.' },
    { id: 'bus', nom: 'Arrêt de bus', plan: bus, note: 'Montée à l’avant, descente au milieu et à l’arrière. Effacez les barrières colorées pour autoriser toutes les portes à tous.' },
    { id: 'portillons', nom: 'Portillons', plan: portillons, note: 'Six passages pour entrer, cinq pour sortir. Sélectionnez une barrière colorée pour changer son sens.' },
    { id: 'carrefour', nom: 'Grand passage piéton', plan: carrefour, note: 'Quatre foules traversent en diagonale au même moment.' },
    { id: 'salles', nom: 'Une porte, un poteau', plan: salles, note: 'Même salle, même nombre de personnes, avec et sans poteau devant la porte. Déplacez-le et relancez.' },
    { id: 'concert', nom: 'Sortie de concert', plan: concert, note: 'Trois sorties de tailles inégales, et des secours qui remontent le flux vers la scène.' },
    { id: 'vide', nom: 'Plan vide', plan: vide, note: 'Un départ, une arrivée, et rien entre les deux : dessinez vos murs.' },
  ];
});
