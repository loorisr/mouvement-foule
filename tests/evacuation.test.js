// Lancer avec : node --test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Simulation = require('../js/simulation.js');
const Scenarios = require('../js/scenarios.js');

const jusqua = (sim, t) => { while (sim.t < t && !sim.fini) sim.avancer(); return sim; };

for (const [id, limite] of [['stade', 150], ['salles', 260], ['concert', 150]]) {
  test(`${id} : l’évacuation se termine`, () => {
    const sim = jusqua(new Simulation(Scenarios.find(s => s.id === id).plan()), limite);
    assert.ok(sim.fini, `${sim.n} personnes encore présentes après ${limite} s`);
    assert.equal(sim.total, sim.entres.reduce((a, b) => a + b, 0));
  });
}
