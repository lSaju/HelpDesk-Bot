// Genera los datos SINTÉTICOS de Brisa Homes (empresa ficticia): data/sample/*.csv y src/SampleData.gs.
// Determinista (semilla fija): siempre produce los mismos números.
// Uso: node tools/generate-sample-data.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// PRNG con semilla (mulberry32): datos reproducibles sin dependencias
let seed = 20261210;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const poisson = l => { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };

// Oficinas y agentes inventados
const OFFICES = [
  { id: 'CEN', name: 'Centro' },
  { id: 'RIB', name: 'Ribera' },
  { id: 'ALA', name: 'Alameda' },
];
const AGENTS = [
  ['A01', 'Lucía Navarro', 'CEN', 1.25], ['A02', 'Hugo Serrano', 'CEN', 1.0], ['A03', 'Irene Campos', 'CEN', 0.9], ['A04', 'Diego Molina', 'CEN', 0.7],
  ['A05', 'Noa Ferrer', 'RIB', 1.15], ['A06', 'Bruno Lozano', 'RIB', 0.95], ['A07', 'Elsa Ramos', 'RIB', 0.85], ['A08', 'Iker Vega', 'RIB', 0.75],
  ['A09', 'Sofía Prieto', 'ALA', 1.1], ['A10', 'Mateo Cano', 'ALA', 0.9], ['A11', 'Vera Gil', 'ALA', 0.8], ['A12', 'Álvaro Rey', 'ALA', 0.65],
].map(([id, name, office, skill]) => ({ id, name, office, skill }));

// Estacionalidad inventada (enero..diciembre): agosto flojo, primavera y otoño fuertes
const SEASON = [0.85, 0.95, 1.1, 1.1, 1.15, 1.05, 0.9, 0.55, 1.05, 1.15, 1.05, 0.8];

const rows = [];
const start = new Date(Date.UTC(2025, 0, 1)), end = new Date(Date.UTC(2026, 11, 31));
for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
  const dow = d.getUTCDay();
  if (dow === 0) continue;                                     // domingos: sin actividad
  const sat = dow === 6 ? 0.35 : 1, s = SEASON[d.getUTCMonth()] * sat * (d.getUTCFullYear() === 2026 ? 1.08 : 1);
  const date = d.toISOString().slice(0, 10);
  AGENTS.forEach(a => {
    const k = a.skill * s;
    const leads = poisson(2.2 * k), visits = poisson(1.1 * k), valuations = poisson(0.3 * k);
    const listings = Math.min(valuations + poisson(0.05), poisson(0.16 * k));
    const offers = poisson(0.12 * k), closings = rnd() < 0.045 * k ? 1 : 0;
    const fees = closings ? Math.round((5200 + rnd() * 9800 * a.skill) / 50) * 50 : 0;
    if (leads + visits + valuations + listings + offers + closings === 0) return;
    rows.push([date, a.id, leads, visits, valuations, listings, offers, closings, fees]);
  });
}

const csv = (head, data) => [head.join(',')].concat(data.map(r => r.map(v => (/[",]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(','))).join('\n') + '\n';
writeFileSync(join(root, 'data/sample/offices.csv'), csv(['office_id', 'office_name'], OFFICES.map(o => [o.id, o.name])));
writeFileSync(join(root, 'data/sample/agents.csv'), csv(['agent_id', 'agent_name', 'office_id'], AGENTS.map(a => [a.id, a.name, a.office])));
writeFileSync(join(root, 'data/sample/activity.csv'), csv(['date', 'agent_id', 'leads', 'visits', 'valuations', 'listings', 'offers', 'closings', 'fees_eur'], rows));

const gs = `/**
 * DATOS SINTÉTICOS de Brisa Homes (empresa ficticia). Generado por tools/generate-sample-data.mjs: no editar a mano.
 * Se usan cuando CONFIG.DATA_SOURCE = 'sample' (demo sin hoja de cálculo). Las mismas tablas están en data/sample/*.csv.
 * Actividad: [fecha, agente, leads, visitas, valoraciones, captaciones, ofertas, cierres, honorarios €]
 */
var SAMPLE_DATA = {
  offices: ${JSON.stringify(OFFICES.map(o => [o.id, o.name]))},
  agents: ${JSON.stringify(AGENTS.map(a => [a.id, a.name, a.office]))},
  activity: [
${rows.map(r => '    ' + JSON.stringify(r)).join(',\n')}
  ],
};
`;
writeFileSync(join(root, 'src/SampleData.gs'), gs);
console.log(`OK: ${OFFICES.length} oficinas, ${AGENTS.length} agentes, ${rows.length} filas de actividad`);
