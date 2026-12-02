import { vi } from 'vitest';

const fc = (features: unknown[] = []) => ({ type: 'FeatureCollection', features });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const HITS = [
  { id: 'lift-23', name: 'Chair 23', kind: 'lift', difficulty: null },
  { id: 'run-broadway', name: 'Broadway', kind: 'trail', difficulty: 'intermediate' },
];

const line = (coordinates: number[][], properties: Record<string, unknown>) =>
  ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties });

/** Map features with 3D coordinates; Broadway is drawn bottom-first to check top/bottom detection. */
export const FEATURES: Record<string, unknown[]> = {
  runs: [line([[-119.03, 37.65, 2700], [-119.02, 37.64, 3000]], { id: 'run-broadway', name: 'Broadway', difficulty: 'intermediate' })],
  lifts: [line([[-119.04, 37.64, 2960], [-119.04, 37.63, 3300]], { id: 'lift-23', name: 'Chair 23', status: 'operating' })],
};

const step = (order: number, kind: string, name: string | null, group: string | null, distance: number, vertical: number) => ({
  order, kind, feature_id: name && `id-${order}`, name, difficulty: null, difficulty_group: group, inferred: false,
  distance_m: distance, vertical_m: vertical, start: [-119, 37.6, 3000], end: [-119.01, 37.61, 2900],
  coordinates: [[-119, 37.6, 3000], [-119.01, 37.61, 2900]],
});

export const OK_ROUTE = {
  status: 'ok', message: 'Route found', total_trail_distance_m: 1234, total_lift_distance_m: 800,
  total_connector_distance_m: 60, lifts_used: [{ id: 'lift-23', name: 'Chair 23' }],
  geojson: fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[-119, 37.6], [-119.01, 37.61]] }, properties: {} }]),
  steps: [
    step(0, 'lift', 'Chair 23', null, 800, -340),
    step(1, 'run', 'Broadway', 'blue', 1234, 300),
    step(2, 'traverse', null, null, 60, 2),
  ],
  start_snap: { coordinate: [-119.001, 37.601, 3000], distance_m: 42, feature_id: 'run-broadway', name: 'Broadway' },
  destination_snap: { coordinate: [-119.01, 37.61, 2900], distance_m: 0, feature_id: 'lift-23', name: 'Chair 23' },
};

export const AREAS = [{ id: 'main', name: 'Main Lodge' }, { id: 'canyon', name: 'Canyon Lodge' }];

export const RECS = {
  areas: AREAS,
  runs: [
    { id: 'run-broadway', name: 'Broadway', difficulty: 'intermediate', difficulty_group: 'blue', inferred: false,
      area: 'main', served_by: 'Broadway Express', tags: ['groomers', 'bowl'], description: 'Wide, regularly groomed cruiser.',
      metrics: { length_m: 1450, vertical_m: 290, avg_grade: 20, max_grade: 27 }, score: 100,
      reasons: ['You love blues', "Fits today's challenge (max 27% grade)"] },
    { id: 'run-holiday', name: 'Holiday', difficulty: 'easy', difficulty_group: 'green', inferred: false,
      area: 'canyon', served_by: 'Canyon Express', tags: [], description: null,
      metrics: { length_m: 800, vertical_m: 90, avg_grade: 11, max_grade: 13 }, score: 50,
      reasons: ['You find greens less fun'] },
  ],
};

/** Stub fetch with a tiny Mammoth-only backend. Returns the mock so tests can inspect calls. */
export function stubBackend(route: unknown = OK_ROUTE) {
  const mock = vi.fn(async (url: string, _init?: RequestInit) => {
    const path = url.split('?')[0];
    if (path === '/v1/resorts') return json([{ id: 'mammoth', name: 'Mammoth Mountain' }]);
    if (path === '/v1/resorts/mammoth') return json({ id: 'mammoth', name: 'Mammoth Mountain' });
    if (path.startsWith('/v1/resorts/mammoth/features/')) return json(fc(FEATURES[path.split('/').pop()!] ?? []));
    if (path === '/v1/resorts/mammoth/search') {
      const q = new URL(url, 'http://x').searchParams.get('q')!.toLowerCase();
      return json(HITS.filter((h) => h.name.toLowerCase().includes(q)));
    }
    if (path === '/v1/resorts/mammoth/routes') return json(route);
    if (path === '/v1/resorts/mammoth/recommendations') {
      const body = JSON.parse(String(_init?.body ?? '{}')) as { area?: string | null };
      return json({ ...RECS, runs: RECS.runs.filter((r) => !body.area || r.area === body.area) });
    }
    return json({ detail: 'Not Found' }, 404);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
