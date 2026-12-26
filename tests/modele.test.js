// Lancer avec : node --test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Simulation = require('../js/simulation.js');

const jusqua = (sim, t) => { while (sim.t < t && !sim.fini) sim.avancer(); return sim; };
const couloir = (obstacles, foules, options) => ({ w: 20, h: 14, sol: [], obstacles, options: { bouchons: false, empressement: 0.3, ...options },
  foules: foules || [{ id: 'a', nom: 'A', c: 0, nb: 80, debit: 0, v: 1.3, attente: 0, dep: [{ x: 1, y: 1, w: 8, h: 12 }], arr: [{ x: 18.5, y: 0, w: 1.5, h: 14 }] }] });
const cloison = largeur => [{ t: 'mur', pts: [[12, 0], [12, 7 - largeur / 2 - 0.1]], e: 0.2 }, { t: 'mur', pts: [[12, 7 + largeur / 2 + 0.1], [12, 14]], e: 0.2 }];

test('le débit d’une porte de 1 m est du bon ordre de grandeur', () => {
  // Mesures en laboratoire : environ 1 à 2 personnes par mètre et par seconde
  const sim = jusqua(new Simulation(couloir(cloison(1))), 200);
  const instants = sim.histo.filter(p => p.arr >= 15 && p.arr <= 65), a = instants[0], b = instants.at(-1);
  const debit = (b.arr - a.arr) / (b.t - a.t);
  assert.ok(debit > 0.9 && debit < 2.1, `débit mesuré : ${debit.toFixed(2)}`);
});

test('un même plan redonne exactement le même résultat', () => {
  const mesure = () => { const s = jusqua(new Simulation(couloir(cloison(1.5))), 15); return [s.total, s.x[0], s.y[0]]; };
  assert.deepEqual(mesure(), mesure());
});

test('un obstacle sélectif n’arrête que les foules concernées', () => {
  const foule = (id, y) => ({ id, nom: id, c: 0, nb: 10, debit: 0, v: 1.3, attente: 0, dep: [{ x: 1, y, w: 4, h: 4 }], arr: [{ x: 18, y: 0, w: 2, h: 14 }] });
  const sim = jusqua(new Simulation(couloir([{ t: 'bloc', x: 10, y: 0, w: 0.3, h: 14, passe: ['a'] }], [foule('a', 1), foule('b', 9)])), 40);
  assert.deepEqual(sim.arrives, [10, 0]);
  assert.equal(sim.sansIssue, 10);
});

test('ouvrir un mur en cours de route libère les gens', () => {
  const plan = couloir([{ t: 'mur', pts: [[12, 0], [12, 14]], e: 0.2 }]);
  const sim = jusqua(new Simulation(plan), 5);
  assert.equal(sim.sansIssue, 80);
  plan.obstacles = cloison(2); sim.geometrie(); jusqua(sim, 120);
  assert.equal(sim.total, 80);
});
