/* Interface : lecture, outils de dessin, foules, mesures, sauvegarde. */
(function () {
  'use strict';
  const S = window.Simulation, R = window.Rendu, SCENARIOS = window.Scenarios;
  const $ = id => document.getElementById(id);
  const nombre = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const duree = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const copie = o => JSON.parse(JSON.stringify(o));
  const arr = v => Math.round(v * 20) / 20;
  const borne = (v, a, b) => Math.min(b, Math.max(a, v));
  const el = (nom, attrs = {}, ...enfants) => {
    const e = document.createElement(nom);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
    }
    e.append(...enfants);
    return e;
  };

  /* ------------------------------- état ------------------------------- */

  const CLE = 'mouvement-foule.v1';
  const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scenario = SCENARIOS[0], plan, sim, lecture = !reduit, vitesse = 1, vue = 'gens', outil = 'select';
  let active = 0, selection = null, passe = [], futur = [], precedent = null, annonceFin = false, alerte = false;
  let vueX = 0, vueY = 0, echelle = 10, ajuste = true, sale = true, geste = null, survol = null;
  let sauvegardes = {};
  try { sauvegardes = JSON.parse(localStorage.getItem(CLE)) || {}; } catch { /* stockage indisponible */ }

  const canvas = $('plan'), ctx = canvas.getContext('2d');
  const couche = { sol: document.createElement('canvas'), murs: document.createElement('canvas'), traces: document.createElement('canvas') };
  const DPR = () => Math.min(2.5, window.devicePixelRatio || 1);
  const sombre = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  };
  let pal = R.PALETTES[sombre() ? 'sombre' : 'clair'];

  function sauver() {
    sauvegardes[scenario.id] = plan;
    try { localStorage.setItem(CLE, JSON.stringify(sauvegardes)); } catch { /* idem */ }
    $('retablir').disabled = false;
  }

  /* ----------------------- chargement et modifications ----------------------- */

  function choisir(s) {
    scenario = s;
    let p = null;
    if (sauvegardes[s.id]) try { p = valider(sauvegardes[s.id]); } catch { delete sauvegardes[s.id]; }
    $('retablir').disabled = !p;
    plan = p || s.plan();
    passe = []; futur = []; precedent = null; active = 0; selection = null; ajuste = true;
    regler('vitesse', plan.w * plan.h > 1500 ? 2 : 1);
    lecture = !reduit;
    demarrer();
    document.querySelectorAll('#scenarios button').forEach(b => {
      const ici = b.dataset.id === s.id;
      b.setAttribute('aria-current', ici);
      if (ici) b.parentNode.scrollTo({ left: b.offsetLeft - b.parentNode.offsetLeft - 40, behavior: reduit ? 'auto' : 'smooth' });
    });
    dessinerFoules(); dessinerReglages(); majSelection(); majNote(); majHistorique();
  }

  // Nouvelle simulation sur le plan courant
  function demarrer() {
    sim = new S(plan);
    $('cadre').style.setProperty('--rapport', plan.w / plan.h);
    viderTraces(); annonceFin = false; sale = true;
    if (ajuste) ajuster();
  }

  function recommencer() {
    if (sim.t > 5 && sim.total > 0) precedent = { histo: sim.histo.slice(), fin: sim.fini ? sim.derniere : 0 };
    sim.recommencer(); viderTraces(); annonceFin = false; majFoules();
    const trop = plan.foules.findIndex((f, i) => f.dep.length && sim.demande[i] > 0);
    majNote(trop < 0 ? '' : `Seulement ${nombre(sim.entres[trop])} personnes tiennent dans les départs de « ${plan.foules[trop].nom} ». Agrandissez-les ou ajoutez-en un.`);
  }

  /*
   * Toute modification du plan passe par ici.
   * effet : 'geo' (murs, arrivées), 'relance' (départs, effectifs), 'tout' (foules ajoutées ou retirées), sinon rien
   */
  function modifier(action, effet) {
    memoriser(); action(); appliquer(effet);
  }
  function memoriser(avant = JSON.stringify(plan)) {
    passe.push(avant); if (passe.length > 60) passe.shift();
    futur = []; majHistorique();
  }
  function appliquer(effet) {
    if (effet === 'geo') sim.geometrie();
    else if (effet === 'relance') { sim.geometrie(); recommencer(); }
    else if (effet === 'tout') { precedent = null; demarrer(); }
    sale = true; sauver(); majSelection();
  }
  function voyager(de, vers) {
    if (!de.length) return;
    const avant = plan;
    vers.push(JSON.stringify(plan)); plan = JSON.parse(de.pop());
    active = Math.min(active, plan.foules.length - 1); selection = null;
    // Si seuls les obstacles ont changé, les gens présents continuent leur chemin
    if (JSON.stringify([avant.foules, avant.w, avant.h]) === JSON.stringify([plan.foules, plan.w, plan.h])) { sim.plan = plan; sim.geometrie(); sale = true; }
    else demarrer();
    sauver(); dessinerFoules(); dessinerReglages(); majSelection(); majHistorique(); majNote();
  }
  function majHistorique() { $('annuler').disabled = !passe.length; $('retablir-action').disabled = !futur.length; }

  // Contrôle d'un plan venu de l'extérieur : on ne garde que ce que l'on connaît
  function valider(brut) {
    const n = (v, a, b, d) => { v = v === undefined && d !== undefined ? d : Number(v); if (!Number.isFinite(v)) throw new Error('un nombre est illisible'); return borne(v, a, b); };
    const w = n(brut.w, 6, 120), h = n(brut.h, 6, 120), mot = v => String(v).slice(0, 60);
    const pts = l => { if (!Array.isArray(l) || l.length < 2 || l.length > 400) throw new Error('un tracé est incomplet'); return l.map(p => [n(p[0], -20, 140), n(p[1], -20, 140)]); };
    const zone = z => z.pts ? { pts: pts(z.pts) } : { x: n(z.x, -5, 125), y: n(z.y, -5, 125), w: n(z.w, 0.2, 130), h: n(z.h, 0.2, 130) };
    if (!Array.isArray(brut.foules) || !brut.foules.length) throw new Error('il n’y a aucune foule');
    const foules = brut.foules.slice(0, 5).map((f, i) => ({
      id: mot(f.id ?? 'f' + i), nom: mot(f.nom ?? 'Foule ' + (i + 1)), c: Math.round(n(f.c, 0, 4, i)), nb: Math.round(n(f.nb, 0, 1500, 0)), debit: n(f.debit, 0, 400, 0),
      v: n(f.v, 0.4, 3, 1.3), attente: n(f.attente, 0, 120, 0), dep: (f.dep || []).map(zone), arr: (f.arr || []).map(zone),
    }));
    const obstacles = (brut.obstacles || []).slice(0, 2000).map(o => {
      const q = { t: o.t };
      if (o.t === 'mur') { q.pts = pts(o.pts); q.e = n(o.e, 0.05, 2, 0.2); }
      else if (o.t === 'bloc') { q.x = n(o.x, -20, 140); q.y = n(o.y, -20, 140); q.w = n(o.w, 0.05, 130); q.h = n(o.h, 0.05, 130); if (o.a) q.a = n(o.a, -7, 7); }
      else if (o.t === 'poteau') { q.x = n(o.x, -20, 140); q.y = n(o.y, -20, 140); q.r = n(o.r, 0.05, 30); }
      else throw new Error('un obstacle est d’un type inconnu');
      if (o.look) q.look = mot(o.look); if (o.nom) q.nom = mot(o.nom);
      if (Array.isArray(o.passe) && o.passe.length) q.passe = o.passe.map(mot);
      return q;
    });
    const sol = (brut.sol || []).slice(0, 400).map(s => {
      const q = { t: mot(s.t), x: n(s.x, -50, 170), y: n(s.y, -50, 170) };
      if (s.c) q.c = mot(s.c); if (s.s) q.s = mot(s.s);
      for (const k of ['w', 'h', 'rx', 'ry', 'taille', 'a']) if (s[k] !== undefined) q[k] = n(s[k], -200, 200);
      return q;
    });
    const o = brut.options || {};
    return { w, h, sol, obstacles, foules, options: { bouchons: o.bouchons !== false, empressement: n(o.empressement, 0, 1, 0.3) } };
  }

  /* -------------------------------- vue -------------------------------- */

  function ajuster() {
    const L = canvas.clientWidth, H = canvas.clientHeight; if (!L || !H) return;
    echelle = Math.min(L / plan.w, H / plan.h);
    vueX = (L - plan.w * echelle) / 2; vueY = (H - plan.h * echelle) / 2;
    ajuste = true; sale = true;
  }
  function zoomer(k, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) {
    const mini = Math.min(canvas.clientWidth / plan.w, canvas.clientHeight / plan.h), e = borne(echelle * k, mini * 0.8, 120);
    vueX = cx - (cx - vueX) * e / echelle; vueY = cy - (cy - vueY) * e / echelle;
    echelle = e; ajuste = false; sale = true;
  }
  const versPlan = e => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left - vueX) / echelle, (e.clientY - b.top - vueY) / echelle]; };

  function dimensionner() {
    const d = DPR(), L = Math.round(canvas.clientWidth * d), H = Math.round(canvas.clientHeight * d);
    if (!L || (canvas.width === L && canvas.height === H)) return;
    for (const c of [canvas, couche.sol, couche.murs]) { c.width = L; c.height = H; }
    if (ajuste) ajuster(); sale = true;
  }
  function viderTraces() {
    const k = Math.min(24, 1500 / Math.max(plan.w, plan.h));
    couche.traces.width = plan.w * k; couche.traces.height = plan.h * k; couche.k = k;
  }
  function accumulerTraces() {
    const c = couche.traces.getContext('2d'), k = couche.k, q = Math.max(1.2, 0.11 * k);
    c.globalAlpha = 0.13;
    plan.foules.forEach((f, i) => {
      c.fillStyle = pal.foules[f.c % 5];
      for (let a = 0; a < sim.n; a++) if (sim.f[a] === i) c.fillRect(sim.x[a] * k - q / 2, sim.y[a] * k - q / 2, q, q);
    });
  }
  function repere(c) { const d = DPR(); c.setTransform(d * echelle, 0, 0, d * echelle, d * vueX, d * vueY); }
  function effacer(c) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); }

  function couches() {
    const px = 1 / echelle;
    let c = couche.sol.getContext('2d'); effacer(c); repere(c);
    R.dessinerSol(c, plan, pal, px); R.dessinerZones(c, plan, pal, px);
    c = couche.murs.getContext('2d'); effacer(c); repere(c);
    c.save(); c.beginPath(); c.rect(0, 0, plan.w, plan.h); c.clip(); R.dessinerObstacles(c, plan, pal, px); c.restore();
    sale = false;
  }

  function dessiner(alpha) {
    dimensionner(); if (sale) couches();
    const px = 1 / echelle;
    effacer(ctx); ctx.drawImage(couche.sol, 0, 0); repere(ctx);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, plan.w, plan.h); ctx.clip();
    if (vue === 'densite') R.dessinerDensite(ctx, sim, pal);
    if (vue === 'traces') ctx.drawImage(couche.traces, 0, 0, plan.w, plan.h);
    if (vue === 'directions') R.dessinerDirections(ctx, sim, active, pal, px);
    R.dessinerPersonnes(ctx, sim, pal, px, alpha, vue === 'densite' || vue === 'traces');
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(couche.murs, 0, 0); repere(ctx);
    dessinerEdition(px);
  }

  /* ------------------------------ sélection ------------------------------ */

  const objet = s => !s ? null : s.type === 'obs' ? plan.obstacles[s.i] : (plan.foules[s.f] || {})[s.type]?.[s.i];

  function poignees(s) {
    const o = objet(s); if (!o) return [];
    if (o.t === 'mur') return o.pts.map((p, i) => ({ x: p[0], y: p[1], tirer: (x, y) => { o.pts[i] = [x, y]; } }));
    if (o.t === 'poteau') return [{ x: o.x + o.r, y: o.y, tirer: (x, y) => { o.r = Math.max(0.1, arr(Math.hypot(x - o.x, y - o.y))); } }];
    if (o.pts) return [];
    const a = o.a || 0, c = Math.cos(a), si = Math.sin(a), cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const coin = (m, n) => [cx + m * o.w / 2 * c - n * o.h / 2 * si, cy + m * o.w / 2 * si + n * o.h / 2 * c];
      const [x, y] = coin(u, v), fixe = coin(-u, -v);
      return { x, y, tirer: (px, py) => {
        // Le coin opposé reste en place, même si le bloc est tourné
        const dx = px - fixe[0], dy = py - fixe[1], w = Math.max(0.15, arr(u * (dx * c + dy * si))), h = Math.max(0.15, arr(v * (-dx * si + dy * c)));
        const mx = fixe[0] + (u * w * c - v * h * si) / 2, my = fixe[1] + (u * w * si + v * h * c) / 2;
        o.w = w; o.h = h; o.x = mx - w / 2; o.y = my - h / 2;
      } };
    });
  }

  function viser(x, y) {
    const tol = 7 / echelle; let mieux = null, dm = tol;
    plan.obstacles.forEach((o, i) => { for (const p of S.primitives(o)) { const d = S.distance(p, x, y); if (d < dm || (d <= 0 && dm <= 0)) { dm = Math.min(d, 0); mieux = { type: 'obs', i }; } } });
    if (mieux) return mieux;
    const ordre = [active, ...plan.foules.keys()];
    for (const type of ['arr', 'dep']) for (const f of ordre) for (let i = (plan.foules[f]?.[type].length || 0) - 1; i >= 0; i--)
      if (S.dansZone(plan.foules[f][type][i], x, y)) return { type, f, i };
    return null;
  }

  function dessinerEdition(px) {
    const o = objet(selection);
    if (survol && outil === 'gomme') contour(objet(survol), survol, 3);
    if (o) {
      contour(o, selection, 2.5);
      if (outil === 'select') for (const p of poignees(selection)) {
        ctx.beginPath(); ctx.arc(p.x, p.y, 6 * px, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = pal.selection; ctx.lineWidth = 2.5 * px; ctx.stroke();
      }
    }
    if (geste && geste.apercu) {
      const a = geste.apercu, col = geste.zone ? pal.foules[plan.foules[active].c] : pal.encre;
      ctx.globalAlpha = 0.55;
      if (geste.zone) { R.tracerZone(ctx, a); ctx.fillStyle = col; ctx.fill(); }
      else { R.tracerObstacle(ctx, a); if (a.t === 'mur') { ctx.strokeStyle = col; ctx.lineWidth = a.e; ctx.lineCap = 'round'; ctx.stroke(); } else { ctx.fillStyle = col; ctx.fill(); } }
      ctx.globalAlpha = 1;
      const m = a.t === 'mur' ? `${nombre(Math.hypot(a.pts[1][0] - a.pts[0][0], a.pts[1][1] - a.pts[0][1]), 1)} m` : a.t === 'poteau' ? `Ø ${nombre(2 * a.r, 1)} m` : `${nombre(a.w, 1)} × ${nombre(a.h, 1)} m`;
      ctx.font = `700 ${15 * px}px Overpass, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = 4 * px; ctx.strokeStyle = pal.fond; ctx.lineJoin = 'round'; ctx.fillStyle = pal.encre;
      const tx = Math.min(geste.x + 14 * px, plan.w - 80 * px), ty = Math.max(geste.y - 12 * px, 18 * px);
      ctx.strokeText(m, tx, ty); ctx.fillText(m, tx, ty);
    }
    function contour(q, s, l) {
      if (!q) return;
      ctx.strokeStyle = pal.selection; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      if (s.type === 'obs') {
        R.tracerObstacle(ctx, q);
        if (q.t === 'mur') { ctx.globalAlpha = 0.45; ctx.lineWidth = (q.e || 0.2) + 6 * px; ctx.stroke(); ctx.globalAlpha = 1; return; }
      } else R.tracerZone(ctx, q);
      ctx.lineWidth = l * px; ctx.stroke();
    }
  }

  function supprimer(s) {
    if (!objet(s)) return;
    if (s.type === 'obs') plan.obstacles.splice(s.i, 1); else plan.foules[s.f][s.type].splice(s.i, 1);
  }
  const effetDe = s => s.type === 'dep' && plan.foules[s.f].nb > 0 ? 'relance' : 'geo';

  function majSelection() {
    const b = $('selection'), o = objet(selection);
    b.hidden = !o || outil !== 'select'; if (b.hidden) return;
    const nom = selection.type === 'arr' ? 'Arrivée' : selection.type === 'dep' ? 'Départ' : { mur: 'Mur', bloc: 'Bloc', poteau: 'Poteau' }[o.t];
    const taille = o.t === 'poteau' ? `Ø ${nombre(o.r * 2, 1)} m` : o.w ? `${nombre(o.w, 1)} × ${nombre(o.h, 1)} m` : '';
    b.replaceChildren(el('strong', {}, nom), ...(taille ? [el('span', {}, taille)] : []));
    if (selection.type !== 'obs') b.append(el('span', {}, plan.foules[selection.f].nom));
    else {
      if (o.t === 'bloc') {
        let avant = null;
        b.append(el('label', {}, 'Angle', el('input', { id: 's-angle', type: 'range', min: -90, max: 90, step: 5, value: Math.round((o.a || 0) * 180 / Math.PI),
          oninput: e => { avant = avant || JSON.stringify(plan); o.a = e.target.value * Math.PI / 180; sale = true; },
          onchange: () => { if (avant) memoriser(avant); avant = null; appliquer('geo'); } })));
      }
      plan.foules.forEach(f => b.append(el('label', {},
        el('input', { id: 's-passe-' + f.id, type: 'checkbox', checked: !!o.passe?.includes(f.id), onchange: e => modifier(() => {
          const p = new Set(o.passe || []); e.target.checked ? p.add(f.id) : p.delete(f.id);
          if (p.size) o.passe = [...p]; else delete o.passe;
        }, 'geo') }), `Laisse passer « ${f.nom} »`)));
    }
    b.append(el('button', { id: 's-dupliquer', onclick: () => modifier(() => {
      const c = copie(o); if (c.pts) c.pts = c.pts.map(([x, y]) => [x + 0.8, y + 0.8]); else { c.x += 0.8; c.y += 0.8; }
      const l = selection.type === 'obs' ? plan.obstacles : plan.foules[selection.f][selection.type];
      l.push(c); selection = { ...selection, i: l.length - 1 };
    }, effetDe(selection)) }, 'Dupliquer'),
    el('button', { id: 's-supprimer', className: 'fort', onclick: effacerSelection }, 'Supprimer'));
  }
  function effacerSelection() { const s = selection; if (!objet(s)) return; selection = null; const e = effetDe(s); modifier(() => supprimer(s), e); }

  /* -------------------------------- outils -------------------------------- */

  const OUTILS = [
    ['select', 'Sélection', 'V', '<path d="M6 3l13 9-6 1.5L10 20z"/>', ''],
    ['mur', 'Mur', 'M', '<path d="M4 19L20 5" stroke-width="4"/>', 'Tirez un trait pour poser un mur. Il s’aligne tout seul sur les angles droits.'],
    ['bloc', 'Bloc', 'B', '<rect x="4" y="6" width="16" height="12" rx="1" fill="currentColor"/>', 'Tirez un rectangle : étal, comptoir, immeuble…'],
    ['poteau', 'Poteau', 'P', '<circle cx="12" cy="12" r="6" fill="currentColor"/>', 'Tirez depuis le centre pour régler le diamètre.'],
    ['dep', 'Départ', 'D', '<rect x="3" y="5" width="11" height="14" rx="1" stroke-dasharray="3 3"/><path d="M10 12h11M17 8l4 4-4 4"/>', 'Tirez un rectangle là où « % » commence.'],
    ['arr', 'Arrivée', 'A', '<rect x="10" y="5" width="11" height="14" rx="1"/><path d="M3 12h12M11 8l4 4-4 4"/>', 'Tirez un rectangle là où « % » doit arriver.'],
    ['semer', 'Ajouter', 'G', '<circle cx="8" cy="9" r="2.6" fill="currentColor"/><circle cx="16" cy="8" r="2.6" fill="currentColor"/><circle cx="12" cy="16" r="2.6" fill="currentColor"/>', 'Maintenez appuyé pour faire apparaître des gens de « % ».'],
    ['gomme', 'Effacer', 'E', '<path d="M4 16l8-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-5 5H7zM9 11l6 6"/>', 'Passez sur un mur, un obstacle ou une zone pour l’effacer.'],
    ['main', 'Déplacer', 'H', '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>', 'Faites glisser le plan. La molette ou deux doigts agrandissent.'],
  ];
  OUTILS.forEach(([id, nom, touche, dessin]) => {
    const b = el('button', { id: 'outil-' + id, title: `${nom} (${touche})`, onclick: () => prendre(id) });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${dessin}</svg>`; b.append(nom);
    $('outils').append(b);
  });
  function prendre(id) {
    outil = id; survol = null; if (id !== 'select') selection = null;
    OUTILS.forEach(([o]) => $('outil-' + o).setAttribute('aria-pressed', o === id));
    canvas.style.cursor = { select: 'default', main: 'grab', gomme: 'cell', semer: 'copy' }[id] || 'crosshair';
    majSelection(); majNote();
  }

  function majNote(message) {
    const o = OUTILS.find(q => q[0] === outil);
    $('note').textContent = message || (outil !== 'select' ? o[4].replace('%', plan.foules[active].nom) : scenario.note);
  }

  // Accroche : bouts de murs existants, sinon multiples de 45°
  function accrocher(x, y, origine) {
    const tol = Math.max(0.25, 9 / echelle);
    for (const o of plan.obstacles) if (o.t === 'mur') for (const p of o.pts) if (Math.hypot(p[0] - x, p[1] - y) < tol && !(origine && p[0] === origine[0] && p[1] === origine[1])) return [p[0], p[1]];
    if (origine) {
      const d = Math.hypot(x - origine[0], y - origine[1]), a = Math.atan2(y - origine[1], x - origine[0]), q = Math.round(a / (Math.PI / 4)) * Math.PI / 4;
      if (Math.abs(a - q) < 0.09) return [arr(origine[0] + d * Math.cos(q)), arr(origine[1] + d * Math.sin(q))];
    }
    return [arr(x), arr(y)];
  }

  const doigts = new Map();
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId); doigts.set(e.pointerId, [e.clientX, e.clientY]);
    if (doigts.size === 2) { annulerGeste(); geste = { type: 'pince' }; return; }
    if (doigts.size > 2) return;
    const [x, y] = versPlan(e);
    if (outil === 'main' || e.button === 1) { geste = { type: 'main' }; canvas.style.cursor = 'grabbing'; return; }
    if (e.button !== 0) return;
    const avant = JSON.stringify(plan);
    if (outil === 'select') {
      const tol = (e.pointerType === 'touch' ? 20 : 11) / echelle;
      const p = poignees(selection).find(q => Math.hypot(q.x - x, q.y - y) < tol);
      if (p) { geste = { type: 'poignee', p, avant }; return; }
      selection = viser(x, y);
      if (selection && selection.type !== 'obs' && selection.f !== active) { active = selection.f; dessinerFoules(); }
      geste = selection ? { type: 'glisser', x, y, avant, base: copie(objet(selection)) } : null;
      majSelection();
    } else if (outil === 'gomme') { geste = { type: 'gomme', avant, relance: false, n: 0 }; gommer(x, y); }
    else if (outil === 'semer') { geste = { type: 'semer', x, y }; semer(); }
    else {
      const [a, b] = outil === 'mur' ? accrocher(x, y) : [arr(x), arr(y)];
      geste = { type: 'tracer', zone: outil === 'dep' || outil === 'arr', x0: a, y0: b, x, y, avant };
    }
  });

  canvas.addEventListener('pointermove', e => {
    const [x, y] = versPlan(e);
    if (doigts.has(e.pointerId)) {
      const [ax, ay] = doigts.get(e.pointerId);
      if (geste?.type === 'pince' && doigts.size === 2) {
        const autre = [...doigts].find(([id]) => id !== e.pointerId)[1], b = canvas.getBoundingClientRect();
        const d0 = Math.hypot(ax - autre[0], ay - autre[1]), d1 = Math.hypot(e.clientX - autre[0], e.clientY - autre[1]);
        vueX += (e.clientX - ax) / 2; vueY += (e.clientY - ay) / 2;
        zoomer(d1 / Math.max(20, d0), (e.clientX + autre[0]) / 2 - b.left, (e.clientY + autre[1]) / 2 - b.top);
      } else if (geste?.type === 'main') { vueX += e.clientX - ax; vueY += e.clientY - ay; ajuste = false; sale = true; }
      doigts.set(e.pointerId, [e.clientX, e.clientY]);
    }
    if (!geste) {
      if (outil === 'gomme') survol = viser(x, y);
      else if (outil === 'select') canvas.style.cursor = poignees(selection).some(q => Math.hypot(q.x - x, q.y - y) < 11 / echelle) ? 'nwse-resize' : viser(x, y) ? 'move' : 'default';
      return;
    }
    geste.x2 = x; geste.y2 = y;
    if (geste.type === 'poignee') { const o = objet(selection); geste.p.tirer(...(o.t === 'mur' ? accrocher(x, y) : [x, y])); geste.bouge = true; sale = true; majSelection(); }
    else if (geste.type === 'glisser') {
      const dx = arr(x - geste.x), dy = arr(y - geste.y), o = objet(selection), b = geste.base;
      if (!geste.bouge && Math.hypot(dx, dy) * echelle < 4) return;
      if (b.pts) o.pts = b.pts.map(([p, q]) => [p + dx, q + dy]); else { o.x = b.x + dx; o.y = b.y + dy; }
      geste.bouge = true; sale = true;
    } else if (geste.type === 'gomme') gommer(x, y);
    else if (geste.type === 'semer') { geste.x = x; geste.y = y; }
    else if (geste.type === 'tracer') {
      geste.x = x; geste.y = y;
      const { x0, y0 } = geste;
      if (outil === 'mur') geste.apercu = { t: 'mur', pts: [[x0, y0], accrocher(x, y, [x0, y0])], e: 0.25 };
      else if (outil === 'poteau') geste.apercu = { t: 'poteau', x: x0, y: y0, r: Math.max(0.1, arr(Math.hypot(x - x0, y - y0))) };
      else {
        const X = borne(arr(x), 0, plan.w), Y = borne(arr(y), 0, plan.h);
        geste.apercu = { ...(geste.zone ? {} : { t: 'bloc' }), x: Math.min(x0, X), y: Math.min(y0, Y), w: Math.abs(X - x0), h: Math.abs(Y - y0) };
      }
    }
  });

  function finir(e) {
    doigts.delete(e.pointerId);
    const g = geste; if (!g) return;
    if (g.type === 'pince') { if (!doigts.size) geste = null; return; }
    geste = null;
    if (g.type === 'main') canvas.style.cursor = outil === 'main' ? 'grab' : 'default';
    if ((g.type === 'glisser' || g.type === 'poignee') && g.bouge) { memoriser(g.avant); appliquer(effetDe(selection)); }
    if (g.type === 'gomme' && g.n) { memoriser(g.avant); appliquer(g.relance ? 'relance' : 'geo'); dessinerFoules(); }
    if (g.type === 'tracer') {
      const a = g.apercu, f = plan.foules[active];
      const assez = a && (a.t === 'mur' ? Math.hypot(a.pts[1][0] - a.pts[0][0], a.pts[1][1] - a.pts[0][1]) > 0.3 : a.t === 'poteau' ? true : a.w > (g.zone ? 0.4 : 0.1) && a.h > (g.zone ? 0.4 : 0.1));
      if (assez) {
        modifier(() => { g.zone ? f[outil].push(a) : plan.obstacles.push(a); }, outil === 'dep' && f.nb > 0 ? 'relance' : 'geo');
        if (outil === 'dep' && !f.nb && !f.debit) majNote(`Donnez un effectif à « ${f.nom} » pour que du monde y apparaisse.`);
      } else if (outil === 'poteau') modifier(() => plan.obstacles.push({ t: 'poteau', x: g.x0, y: g.y0, r: 0.3 }), 'geo');
    }
  }
  canvas.addEventListener('pointerup', finir);
  canvas.addEventListener('pointercancel', e => { doigts.delete(e.pointerId); annulerGeste(); });
  function annulerGeste() {
    if (geste?.avant && (geste.bouge || geste.n)) { plan = JSON.parse(geste.avant); selection = null; demarrer(); dessinerFoules(); }
    geste = null;
  }

  function gommer(x, y) {
    const s = viser(x, y); if (!s) return;
    if (s.type === 'dep' && plan.foules[s.f].nb > 0) geste.relance = true;
    supprimer(s); geste.n++; survol = null; sale = true;
  }
  function semer() {
    if (geste?.type !== 'semer') return;
    if (!plan.foules[active].arr.length) return majNote(`« ${plan.foules[active].nom} » n’a pas d’arrivée : tracez-en une d’abord.`);
    if (sim.n >= S.MAX) return majNote(`Le plan est limité à ${nombre(S.MAX)} personnes à la fois.`);
    sim.semer(active, borne(geste.x, 0.3, plan.w - 0.3), borne(geste.y, 0.3, plan.h - 0.3), 4, 0.9); annonceFin = false;
    setTimeout(semer, 90);
  }

  canvas.addEventListener('wheel', e => {
    e.preventDefault(); const b = canvas.getBoundingClientRect();
    zoomer(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX - b.left, e.clientY - b.top);
  }, { passive: false });
  $('zoom-plus').onclick = () => zoomer(1.4);
  $('zoom-moins').onclick = () => zoomer(1 / 1.4);
  $('zoom-ajuster').onclick = ajuster;

  addEventListener('keydown', e => {
    if ($('dialogue').open || e.target.matches('input[type=text], textarea')) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') { e.preventDefault(); e.shiftKey ? voyager(futur, passe) : voyager(passe, futur); }
      else if (k === 'y') { e.preventDefault(); voyager(futur, passe); }
      return;
    }
    if (e.altKey) return;
    if (k === ' ' && !e.target.matches('button, input')) { e.preventDefault(); basculer(); }
    else if (k === 'delete' || k === 'backspace') { if (selection) { e.preventDefault(); effacerSelection(); } }
    else if (k === 'escape') { if (geste?.type === 'tracer') geste = null; else if (selection) { selection = null; majSelection(); } else prendre('select'); }
    else if (k === 'r') recommencer();
    else { const o = OUTILS.find(q => q[2].toLowerCase() === k); if (o) prendre(o[0]); }
  });

  /* ------------------------------- lecture ------------------------------- */

  function basculer(v = !lecture) { lecture = v; majLecture(); }
  function majLecture() {
    $('jouer').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${lecture ? '<path d="M8 5v14M16 5v14" stroke-width="4"/>' : '<path d="M7 4l13 8-13 8z" fill="currentColor"/>'}</svg>${lecture ? 'Pause' : 'Lancer'}`;
  }
  $('jouer').onclick = () => { if (!lecture && sim.fini) recommencer(); basculer(); };
  $('recommencer').onclick = () => { recommencer(); basculer(true); };

  const GROUPES = {
    vitesse: [[0.5, '×½'], [1, '×1'], [2, '×2'], [5, '×5']],
    vue: [['gens', 'Personnes'], ['densite', 'Densité'], ['traces', 'Traces'], ['directions', 'Directions']],
  };
  for (const [g, choix] of Object.entries(GROUPES)) for (const [v, nom] of choix)
    $(g).append(el('button', { id: `${g}-${v}`, role: 'radio', onclick: () => regler(g, v) }, nom));
  function regler(g, v) {
    if (g === 'vitesse') vitesse = v; else vue = v;
    for (const [q] of GROUPES[g]) $(`${g}-${q}`).setAttribute('aria-checked', q === v);
    $('legende').hidden = vue !== 'densite';
  }

  /* ----------------------------- foules et réglages ----------------------------- */

  function reglage(id, nom, min, max, pas, valeur, format, change, relache) {
    const sortie = el('output', {}, format(valeur)); let avant = null;
    return el('label', { className: 'reglage' }, nom, sortie, el('input', { id, type: 'range', min, max, step: pas, value: valeur,
      oninput: e => { avant = avant || JSON.stringify(plan); const v = +e.target.value; change(v); sortie.textContent = format(v); },
      onchange: () => { if (avant) memoriser(avant); avant = null; sauver(); if (relache) relache(); } }));
  }

  function dessinerFoules() {
    $('foules').replaceChildren(...plan.foules.map((f, i) => {
      const ouverte = i === active, bloc = el('div', { className: 'foule' + (ouverte ? ' active' : '') });
      const past = el('span', { className: 'pastille' }); past.style.background = pal.foules[f.c % 5];
      const nom = el('span', {}, f.nom);
      bloc.append(el('button', { id: 'foule-' + i, 'aria-expanded': ouverte, onclick: () => { active = i; dessinerFoules(); majNote(); $('foule-' + i).focus(); } }, past, nom, el('span', { className: 'compte', id: 'compte-' + i })));
      if (ouverte) {
        let avant = null;
        bloc.append(el('div', { className: 'corps' },
          el('input', { id: 'f-nom', type: 'text', value: f.nom, maxLength: 40, ariaLabel: 'Nom de la foule',
            oninput: e => { avant = avant || JSON.stringify(plan); f.nom = e.target.value; nom.textContent = f.nom; }, onchange: () => { if (avant) memoriser(avant); avant = null; sauver(); majNote(); } }),
          reglage('f-nb', 'Présents au départ', 0, 1200, 10, f.nb, v => nombre(v), v => { f.nb = v; }, recommencer),
          reglage('f-debit', 'Arrivent ensuite', 0, 240, 5, f.debit, v => v ? `${nombre(v)} par minute` : 'personne', v => { f.debit = v; }),
          reglage('f-v', 'Allure', 0.5, 3, 0.05, f.v, v => `${nombre(v, 2)} m/s, ${v < 0.9 ? 'lente' : v < 1.5 ? 'marche' : v < 2 ? 'pas pressé' : 'course'}`, v => { f.v = v; }),
          reglage('f-attente', 'Attendent avant de partir', 0, 60, 1, f.attente, v => `${v} s`, v => { f.attente = v; }, recommencer),
          el('div', { className: 'rangee' },
            el('button', { id: 'f-dep', onclick: () => prendre('dep') }, 'Tracer un départ'),
            el('button', { id: 'f-arr', onclick: () => prendre('arr') }, 'Tracer une arrivée'),
            el('button', { id: 'f-retirer', disabled: plan.foules.length < 2, onclick: () => {
              modifier(() => {
                plan.foules.splice(i, 1);
                for (const o of plan.obstacles) if (o.passe) { o.passe = o.passe.filter(q => q !== f.id); if (!o.passe.length) delete o.passe; }
                active = 0; selection = null;
              }, 'tout'); dessinerFoules(); majNote();
            } }, 'Retirer cette foule'))));
      }
      return bloc;
    }));
    $('ajouter-foule').disabled = plan.foules.length >= 5;
    majFoules();
  }
  function majFoules() {
    plan.foules.forEach((f, i) => { const c = $('compte-' + i); if (c) c.textContent = `${nombre(sim.arrives[i] || 0)} arrivés / ${nombre(sim.entres[i] || 0)}`; });
  }
  $('ajouter-foule').onclick = () => {
    const c = [0, 1, 2, 3, 4].find(q => !plan.foules.some(f => f.c === q)) ?? 0;
    modifier(() => {
      plan.foules.push({ id: 'f' + Date.now().toString(36), nom: 'Foule ' + (plan.foules.length + 1), c, nb: 40, debit: 0, v: 1.3, attente: 0, dep: [], arr: [] });
      active = plan.foules.length - 1;
    }, 'tout');
    dessinerFoules(); prendre('dep');
  };

  function dessinerReglages() {
    const taille = v => `${nombre(v)} m`, retaille = k => v => { plan[k] = v; sale = true; if (ajuste) ajuster(); };
    const o = plan.options;
    $('reglages').replaceChildren(
      reglage('o-presse', 'Empressement', 0, 1, 0.05, o.empressement, v => v < 0.25 ? 'calme' : v < 0.55 ? 'normal' : v < 0.8 ? 'pressé' : 'bousculade', v => { o.empressement = v; }),
      el('label', { className: 'coche' }, el('input', { id: 'o-bouchons', type: 'checkbox', checked: o.bouchons !== false,
        onchange: e => modifier(() => { o.bouchons = e.target.checked; }, 'geo') }), 'Chacun contourne les bouchons qu’il voit'),
      reglage('o-w', 'Largeur du plan', 8, 100, 1, plan.w, taille, retaille('w'), () => { appliquer('tout'); }),
      reglage('o-h', 'Hauteur du plan', 8, 80, 1, plan.h, taille, retaille('h'), () => { appliquer('tout'); }));
  }
  $('annuler').onclick = () => voyager(passe, futur);
  $('retablir-action').onclick = () => voyager(futur, passe);
  $('retablir').onclick = () => {
    memoriser(); plan = scenario.plan(); active = 0; selection = null; ajuste = true; precedent = null; demarrer();
    delete sauvegardes[scenario.id]; try { localStorage.setItem(CLE, JSON.stringify(sauvegardes)); } catch { /* idem */ }
    $('retablir').disabled = true; dessinerFoules(); dessinerReglages(); majSelection(); majNote();
  };

  /* -------------------------------- échange -------------------------------- */

  const dialogue = $('dialogue'), message = t => { $('dialogue-message').textContent = t; };
  $('ouvrir-fichier').onclick = () => { $('plan-json').value = JSON.stringify(plan); message(''); dialogue.showModal(); };
  $('fermer').onclick = () => dialogue.close();
  $('copier').onclick = async () => {
    try { await navigator.clipboard.writeText($('plan-json').value); message('Copié.'); }
    catch { $('plan-json').select(); message('Le texte est sélectionné : copiez-le avec Ctrl+C.'); }
  };
  $('charger').onclick = () => {
    let p; try { p = valider(JSON.parse($('plan-json').value)); }
    catch (e) { return message(e instanceof SyntaxError ? 'Ce texte n’est pas un plan complet : il manque un morceau ou une virgule.' : `Ce plan ne peut pas être chargé : ${e.message}.`); }
    memoriser(); plan = p; active = 0; selection = null; ajuste = true; precedent = null; demarrer(); sauver();
    dessinerFoules(); dessinerReglages(); majSelection(); dialogue.close();
  };

  /* ---------------------------- mesures et courbe ---------------------------- */

  function majMesures() {
    $('m-temps').textContent = duree(sim.t); $('m-presents').textContent = nombre(sim.n);
    $('m-arrives').textContent = nombre(sim.total); $('m-debit').textContent = nombre(sim.fini ? 0 : sim.debit);
    const d = sim.densMax; $('m-densite').textContent = nombre(d, 1);
    const e = $('m-etat'); e.textContent = d < 1.5 ? 'fluide' : d < 3 ? 'dense' : d < 4.5 ? 'très serré' : 'dangereux';
    e.className = d >= 4.5 ? 'alerte' : '';
    majFoules(); tracerCourbe();
    if (sim.fini && !annonceFin && sim.total) {
      annonceFin = true;
      const q = precedent && precedent.fin ? precedent.fin - sim.derniere : 0;
      majNote(`Tout le monde est arrivé en ${duree(sim.derniere)}${precedent?.fin ? Math.abs(q) < 1 ? ', comme à l’essai précédent' : `, soit ${nombre(Math.abs(q))} s de ${q > 0 ? 'moins' : 'plus'} qu’à l’essai précédent` : ''}.`);
      if (lecture) basculer(false);
    } else if (sim.sansIssue && outil === 'select') {
      alerte = true;
      const q = `${nombre(sim.sansIssue)} ${sim.sansIssue > 1 ? 'personnes n’ont' : 'personne n’a'} aucun chemin vers l’arrivée. Ouvrez un passage ou tracez une arrivée.`;
      if ($('note').textContent !== q) majNote(q);
    } else if (alerte) { alerte = false; majNote(); }
  }

  const graphe = $('graphe'); let curseur = null;
  graphe.addEventListener('pointermove', e => { curseur = e.clientX - graphe.getBoundingClientRect().left; tracerCourbe(); });
  graphe.addEventListener('pointerleave', () => { curseur = null; tracerCourbe(); });
  function tracerCourbe() {
    const L = graphe.clientWidth, H = 132, g = 40, b = 22, h = 14; if (!L) return;
    const avant = precedent ? precedent.histo : null, tmax = Math.max(30, sim.t, avant ? avant[avant.length - 1].t : 0);
    const haut = Math.max(10, sim.total, sim.entres.reduce((p, q) => p + q, 0), avant ? avant[avant.length - 1].arr : 0);
    const X = t => g + t / tmax * (L - g - 8), Y = v => H - b - v / haut * (H - b - h);
    const ligne = l => l.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.arr).toFixed(1)}`).join('');
    const pasT = [10, 15, 30, 60, 120, 300, 600, 1800].find(p => tmax / p <= 5) || 3600;
    const ordre = 10 ** Math.floor(Math.log10(haut / 2)), pasV = [1, 2, 5, 10].map(q => q * ordre).find(p => haut / p <= 4) || haut;
    const encre = getComputedStyle(graphe).color, doux = sombre() ? '#5d6f86' : '#a4b0be', filet = sombre() ? '#2a3646' : '#d8dee6';
    let s = '';
    for (let v = 0; v <= haut; v += pasV) s += `<path d="M${g} ${Y(v).toFixed(1)}H${L - 8}" stroke="${filet}" stroke-width="1"/><text x="${g - 7}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${nombre(v)}</text>`;
    for (let t = pasT; t <= tmax; t += pasT) if (X(t) < L - 16) s += `<text x="${X(t).toFixed(1)}" y="${H - 4}" text-anchor="middle">${duree(t)}</text>`;
    const mien = [...sim.histo, { t: sim.fini ? sim.derniere : sim.t, arr: sim.total }].filter(p => p.t <= (sim.fini ? sim.derniere : sim.t));
    if (avant) s += `<path d="${ligne(avant)}" fill="none" stroke="${doux}" stroke-width="2" stroke-linejoin="round"/>`;
    s += `<path d="${ligne(mien)}" fill="none" stroke="${encre}" stroke-width="2" stroke-linejoin="round"/>`;
    const f = mien[mien.length - 1];
    s += `<circle cx="${X(f.t).toFixed(1)}" cy="${Y(f.arr).toFixed(1)}" r="4" fill="${encre}"/>`;
    if (curseur !== null && curseur > g) {
      const t = Math.min(tmax, (curseur - g) / (L - g - 8) * tmax), lire = l => { let v = 0; for (const p of l) { if (p.t > t) break; v = p.arr; } return v; };
      const x = X(t), droite = x > L * 0.55;
      s += `<path d="M${x.toFixed(1)} ${h}V${H - b}" stroke="${doux}" stroke-width="1"/><text x="${(droite ? x - 7 : x + 7).toFixed(1)}" y="${h - 2}" text-anchor="${droite ? 'end' : 'start'}" style="font-weight:700;fill:${encre}">${duree(t)} : ${t <= sim.t ? nombre(lire(mien)) : '–'}${avant ? ` (avant ${nombre(lire(avant))})` : ''}</text>`;
    }
    graphe.setAttribute('viewBox', `0 0 ${L} ${H}`); graphe.innerHTML = s;
    graphe.setAttribute('aria-label', `${nombre(sim.total)} personnes arrivées après ${duree(sim.t)}`);
    $('cles').hidden = !avant; $('cle-avant').hidden = !avant;
  }

  /* -------------------------------- boucle -------------------------------- */

  let dernier = 0, retard = 0, prochaineMesure = 0;
  function image(maintenant) {
    const dt = Math.min(0.1, (maintenant - dernier) / 1000); dernier = maintenant;
    if (lecture) {
      retard += dt * vitesse;
      const debut = performance.now();
      while (retard >= S.DT) {
        sim.avancer(); retard -= S.DT;
        if (sim.pasFaits % 3 === 0) accumulerTraces();
        // Machine trop lente : on ralentit plutôt que de figer l'affichage
        if (performance.now() - debut > 22) { retard = Math.min(retard, S.DT * 0.99); break; }
      }
    }
    dessiner(lecture ? retard / S.DT : 1);
    if (maintenant > prochaineMesure) { prochaineMesure = maintenant + 200; majMesures(); }
    requestAnimationFrame(image);
  }

  function theme() {
    pal = R.PALETTES[sombre() ? 'sombre' : 'clair']; sale = true;
    $('legende').querySelector('i').style.background = `linear-gradient(90deg, ${[0.6, 1.5, 3, 4.5, 6].map(v => { const q = R.couleurChaleur(pal, v); return `rgb(${q[0]} ${q[1]} ${q[2]})`; }).join(',')})`;
    document.querySelectorAll('#scenarios canvas').forEach((c, i) => R.miniature(c, SCENARIOS[i].plan(), pal));
    if (plan) { viderTraces(); dessinerFoules(); }
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
  const surTheme = new MutationObserver(theme); surTheme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const surTaille = new ResizeObserver(() => { dimensionner(); tracerCourbe(); });

  SCENARIOS.forEach(s => $('scenarios').append(el('button', { 'data-id': s.id, onclick: () => { if (location.hash === '#' + s.id) choisir(s); else location.hash = s.id; } }, el('canvas', { ariaHidden: 'true' }), s.nom)));
  const parHash = () => SCENARIOS.find(s => '#' + s.id === location.hash) || SCENARIOS[0];
  addEventListener('hashchange', () => choisir(parHash()));

  regler('vue', 'gens'); choisir(parHash()); prendre('select'); majLecture(); theme();
  surTaille.observe(canvas);
  if (document.fonts) document.fonts.ready.then(() => { sale = true; });
  requestAnimationFrame(t => { dernier = t; image(t); });

  // Accès depuis la console, pratique pour expérimenter
  window.foule = { get plan() { return plan; }, get sim() { return sim; } };
})();
