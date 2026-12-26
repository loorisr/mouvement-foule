// Lancer avec : node --test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Simulation = require('../js/simulation.js');
const Scenarios = require('../js/scenarios.js');

const jusqua = (sim, t) => { while (sim.t < t && !sim.fini) sim.avancer(); return sim; };

for (const s of Scenarios) {
  test(`${s.nom} : tout le monde tient au départ, a un chemin et reste hors des murs`, () => {
    const sim = new Simulation(s.plan());
    assert.deepEqual(sim.demande.filter(d => d > 0), [], 'des personnes n’ont pas pu être placées');
    jusqua(sim, 25);
    assert.equal(sim.sansIssue, 0);
    for (let k = 0; k < sim.n; k++) for (const p of sim.murs)
      if (!p.bloque || p.bloque[sim.f[k]]) assert.ok(Simulation.distance(p, sim.x[k], sim.y[k]) > 0.1, 'quelqu’un est dans un mur');
  });
}
