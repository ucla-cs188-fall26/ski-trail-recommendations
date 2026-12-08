import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { FeaturePicker } from '../components/FeaturePicker';
import { SegmentedControl } from '../components/SegmentedControl';
import { TodayChips } from '../components/TodayChips';
import { TrailMap, type LngLat, type MapData, type PickedFeature, type Which } from '../components/TrailMap';
import { getMountain } from '../data/mountains';
import { useToday } from '../hooks/useToday';
import { blackIncludesDoubleBlackWarning, type RouteDifficulty } from '../models/profile';
import {
  api, type Endpoint, type FeatureEnd, type FeatureKind, type ResortMeta, type RouteResponse, type RouteStep,
  type SearchHit,
} from '../services/api';
import { NotFoundMountain } from './NotFoundMountain';
import { SignStrip, StepCard, VariantSwitcher, parseDirectionsVariant } from '../prototypes/DirectionsVariants';
import styles from '../layouts/Page.module.css';
import own from './MapRoute.module.css';

const KINDS: FeatureKind[] = ['runs', 'lifts', 'spots', 'ski_area'];
const DIFFICULTIES: { value: RouteDifficulty; label: string }[] = [
  { value: 'green', label: 'Green' },
  { value: 'blue', label: 'Blue' },
  { value: 'black', label: 'Black' },
];
const PIN_SNAP_M = 150;

/** A route end: a named lift/run end, or a pin dropped on the map. */
export type End =
  | { type: 'feature'; id: string; name: string; kind: 'lift' | 'trail'; end: FeatureEnd }
  | { type: 'pin'; at: LngLat; near?: string };

/** A trail starts at its top; a lift is boarded at its bottom. Meeting at a lift means its bottom. */
export const defaultEnd = (which: Which, kind: 'lift' | 'trail'): FeatureEnd =>
  kind === 'trail' && which === 'from' ? 'top' : 'bottom';

export function endLabel(e: End): string {
  if (e.type === 'pin') return e.near ? `Pin on ${e.near}` : 'Dropped pin';
  // Quote names that already say top/bottom: 'Top of "Top of the World"'.
  const name = /^(top|bottom)\b/i.test(e.name) ? `"${e.name}"` : e.name;
  return `${e.end === 'top' ? 'Top' : 'Bottom'} of ${name}`;
}

/** Map coordinate of a feature's top or bottom (the higher or lower end of its 3D line). */
export function featureEndCoord(data: MapData, id: string, end: FeatureEnd): LngLat | null {
  const f = [...data.runs.features, ...data.lifts.features].find((x) => x.properties.id === id);
  const c = f?.geometry.coordinates as number[][] | undefined;
  if (!c?.length) return null;
  const [a, b] = [c[0], c[c.length - 1]];
  const [top, bottom] = (a[2] ?? 0) >= (b[2] ?? 0) ? [a, b] : [b, a];
  const p = end === 'top' ? top : bottom;
  return [p[0], p[1]];
}

function featureById(data: MapData, id: string): PickedFeature | null {
  const run = data.runs.features.find((f) => f.properties.id === id);
  const lift = run ? undefined : data.lifts.features.find((f) => f.properties.id === id);
  const f = run ?? lift;
  if (!f) return null;
  const name = typeof f.properties.name === 'string' && f.properties.name ? f.properties.name : 'Unnamed run';
  const difficulty = typeof f.properties.difficulty === 'string' ? f.properties.difficulty : null;
  return { id, name, kind: run ? 'trail' : 'lift', difficulty };
}

const km = (m: number) => (m / 1000).toFixed(1);

export function summarizeRoute(r: RouteResponse, allow: RouteDifficulty[] = []): string {
  if (r.status === 'not_allowed') return `${r.message.replace(/^(Start|Destination): /, '')} Allow it below, or pick another run.`;
  if (r.status === 'unreachable') {
    const next = DIFFICULTIES.find((d) => !allow.includes(d.value));
    const stuck = r.closest ? ` The closest we can get is ${r.closest.name ?? 'an unnamed run'}, ${Math.round(r.closest.distance_m)} m away.` : '';
    return `No route between these points uses only the runs you allowed.${stuck}${next ? ` Try allowing ${next.label},` : ' Try'} or move a pin closer to a lift.`;
  }
  if (r.status === 'snap_failed') return `We couldn't place that on the trail map: ${r.message.replace(/^(start|destination): /, '')}.`;
  const lifts = r.lifts_used.map((l) => l.name || 'Unnamed lift').join(', ');
  return `${km(r.total_trail_distance_m)} km skiing · ${km(r.total_lift_distance_m)} km on lifts${lifts ? ` (${lifts})` : ''}`;
}

export function stepText(step: RouteStep): { title: string; meta: string } {
  const dist = step.distance_m >= 1000 ? `${km(step.distance_m)} km` : `${Math.round(step.distance_m)} m`;
  const vert = Math.abs(Math.round(step.vertical_m));
  if (step.kind === 'lift') return { title: `Ride ${step.name ?? 'the lift'}`, meta: `${dist} · up ${vert} m` };
  if (step.kind === 'traverse') {
    const pitch = { green: 'gentle', blue: 'moderate', black: 'steep' }[step.difficulty_group as string] ?? '';
    return { title: `Short traverse${pitch ? ` · ${pitch}` : ''}`, meta: `${dist}, across a gap in the trail map` };
  }
  const rating = DIFFICULTIES.find((d) => d.value === step.difficulty_group)?.label ?? 'Unrated';
  return {
    title: step.name ? `Ski ${step.name}` : 'Follow the connector run',
    meta: `${rating}${step.inferred ? ' (estimated)' : ''} · ${dist} · down ${vert} m`,
  };
}

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; resort: ResortMeta; data: MapData };

function EndField({ which, value, text, resortId, placing, onText, onSearchPick, onToggleEnd, onPlace, onClear }: {
  which: Which;
  value: End | null;
  text: string;
  resortId: string;
  placing: boolean;
  onText: (t: string) => void;
  onSearchPick: (hit: SearchHit | null) => void;
  onToggleEnd: (end: FeatureEnd) => void;
  onPlace: () => void;
  onClear: () => void;
}) {
  const label = which === 'from' ? 'From' : 'To';
  return (
    <div className={own.end}>
      <span className={`${own.pinBadge} ${which === 'from' ? own.pinA : own.pinB}`} aria-hidden="true">{which === 'from' ? 'A' : 'B'}</span>
      <div className={own.endBody}>
        <FeaturePicker resortId={resortId} label={label} value={text} placeholder="Search a lift or run"
          onChange={onText} onPick={onSearchPick} />
        <div className={own.endRow}>
          {value ? (
            <>
              <span className={own.chosen} data-testid={`${which}-label`}>{endLabel(value)}</span>
              {value.type === 'feature' && (
                <SegmentedControl label={`${label} end`} showLabel={false} value={value.end}
                  options={[{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }]}
                  onChange={onToggleEnd} />
              )}
              <button type="button" className={own.linkBtn} onClick={onClear} aria-label={`Clear ${label.toLowerCase()}`}>Clear</button>
            </>
          ) : (
            <button type="button" className={`${own.pinBtn} ${placing ? own.pinBtnOn : ''}`} aria-pressed={placing} onClick={onPlace}>
              {placing ? 'Tap the map…' : 'Drop a pin on the map'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function MapRoute() {
  const { mountainId = '' } = useParams();
  const [params] = useSearchParams();
  const mountain = getMountain(mountainId);
  const today = useToday(mountain?.id);

  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [ends, setEnds] = useState<Record<Which, End | null>>({ from: null, to: null });
  const [text, setText] = useState<Record<Which, string>>({ from: '', to: '' });
  const [pinMode, setPinMode] = useState<Which | null>(null);
  const [allow, setAllow] = useState<RouteDifficulty[]>(today.allow);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RouteResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusStep, setFocusStep] = useState<number | null>(null);
  const highlightId = params.get('run');
  // Parallel prototypes (Part A): only active with ?directions=card|signs; the default is the shipped list.
  const variantFlag = params.get('directions');
  const variant = parseDirectionsVariant(variantFlag);

  useEffect(() => {
    if (!mountain) return;
    let cancelled = false;
    setLoad({ state: 'loading' });
    (async () => {
      const meta = await api.getResort(mountain.id);
      if (!meta.ok) {
        if (!cancelled) {
          setLoad({ state: 'error', message: meta.error.code === 'not_found'
            ? `Trail data for ${mountain.name} is coming soon.` : meta.error.message });
        }
        return;
      }
      const collections = await Promise.all(KINDS.map((k) => api.getFeatures(mountain.id, k)));
      if (cancelled) return;
      const failed = collections.find((c) => !c.ok);
      if (failed && !failed.ok) { setLoad({ state: 'error', message: failed.error.message }); return; }
      const data = Object.fromEntries(KINDS.map((k, i) => [k, (collections[i] as { data: MapData[FeatureKind] }).data])) as MapData;
      setLoad({ state: 'ready', resort: meta.data, data });
    })();
    return () => { cancelled = true; };
  }, [mountain]);

  const data = load.state === 'ready' ? load.data : null;

  const setEnd = (which: Which, end: End | null) => {
    setEnds((e) => ({ ...e, [which]: end }));
    setText((t) => ({ ...t, [which]: end ? (end.type === 'feature' ? end.name : endLabel(end)) : '' }));
    setFocusStep(null);
    if (!end) setResult(null);
  };
  const featureEnd = (which: Which, f: Pick<PickedFeature, 'id' | 'name' | 'kind'>, end?: FeatureEnd): End =>
    ({ type: 'feature', id: f.id, name: f.name, kind: f.kind, end: end ?? defaultEnd(which, f.kind) });

  // Arriving from Recommended runs ("Route me there") or with today's meeting point.
  useEffect(() => {
    if (!data || !today.loaded) return;
    const toId = params.get('to');
    const preset = toId ? featureById(data, toId) : null;
    if (preset) {
      const end = params.get('toEnd') === 'top' ? 'top' : params.get('toEnd') === 'bottom' ? 'bottom' : undefined;
      setEnd('to', featureEnd('to', preset, end));
      return;
    }
    const mp = today.session?.meetingPoint;
    const meet = mp?.featureId ? featureById(data, mp.featureId) : null;
    if (meet) setEnds((e) => (e.to ? e : { ...e, to: featureEnd('to', meet) }));
    if (meet) setText((t) => (t.to ? t : { ...t, to: meet.name }));
  }, [data, today.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Route automatically whenever both ends, the allowed runs or today's mood change.
  const prefs = today.prefs;
  useEffect(() => {
    if (!mountain || !ends.from || !ends.to || !allow.length) { setResult(null); setError(null); return; }
    const endpoint = (e: End): Endpoint => (e.type === 'feature' ? { feature_id: e.id, end: e.end } : { coordinate: e.at });
    let cancelled = false;
    setBusy(true);
    setError(null);
    api.planRoute(mountain.id, {
      start: endpoint(ends.from), destination: endpoint(ends.to), allow, include_unknown: false,
      snap: 'nearest_allowed', max_snap_m: PIN_SNAP_M, preferences: prefs,
    }).then((r) => {
      if (cancelled) return;
      setBusy(false);
      if (!r.ok) { setError(r.error.message); setResult(null); return; }
      setResult(r.data);
    });
    return () => { cancelled = true; };
  }, [mountain, ends, allow, prefs]);

  const pins = useMemo(() => {
    const at = (which: Which): LngLat | null => {
      const e = ends[which];
      if (!e) return null;
      const snap = result?.status === 'ok' ? (which === 'from' ? result.start_snap : result.destination_snap) : null;
      if (e.type === 'pin') return snap ? [snap.coordinate[0], snap.coordinate[1]] : e.at;
      return data ? featureEndCoord(data, e.id, e.end) : null;
    };
    return { from: at('from'), to: at('to') };
  }, [ends, result, data]);

  if (!mountain) return <NotFoundMountain />;

  const onPlace = (which: Which, at: LngLat, feature?: PickedFeature) => {
    setPinMode(null);
    // Tapping a lift means its station; tapping a run (or anywhere) drops a pin at that exact spot.
    setEnd(which, feature?.kind === 'lift' ? featureEnd(which, feature) : { type: 'pin', at, near: feature?.name });
  };
  const swap = () => {
    setEnds((e) => ({ from: e.to, to: e.from }));
    setText((t) => ({ from: t.to, to: t.from }));
  };
  const clear = () => { setEnd('from', null); setEnd('to', null); setPinMode(null); };
  const toggle = (d: RouteDifficulty) =>
    setAllow((a) => DIFFICULTIES.map((x) => x.value).filter((v) => (v === d ? !a.includes(v) : a.includes(v))));

  const field = (which: Which) => (
    <EndField which={which} value={ends[which]} text={text[which]} resortId={mountain.id} placing={pinMode === which}
      onText={(t) => setText((x) => ({ ...x, [which]: t }))}
      onSearchPick={(hit) => {
        if (!hit) { setEnds((e) => ({ ...e, [which]: null })); return; }
        setEnd(which, featureEnd(which, { id: hit.id, name: hit.name, kind: hit.kind === 'lift' ? 'lift' : 'trail' }));
      }}
      onToggleEnd={(end) => setEnds((e) => {
        const cur = e[which];
        return cur?.type === 'feature' ? { ...e, [which]: { ...cur, end } } : e;
      })}
      onPlace={() => setPinMode((m) => (m === which ? null : which))}
      onClear={() => setEnd(which, null)} />
  );

  const steps = result?.status === 'ok' ? result.steps ?? [] : [];
  const traverses = steps.filter((s) => s.kind === 'traverse').length;
  const snapNote = (which: Which) => {
    const e = ends[which];
    const snap = result?.status === 'ok' ? (which === 'from' ? result.start_snap : result.destination_snap) : null;
    if (e?.type !== 'pin' || !snap || snap.distance_m < 15) return null;
    return `${which === 'from' ? 'A' : 'B'} moved ${Math.round(snap.distance_m)} m to ${snap.name ?? 'the nearest run'} you allow.`;
  };

  return (
    <div className={own.layout}>
      <div className={own.mapArea}>
        {load.state === 'loading' && <p role="status" className={own.centered}>Loading trail map…</p>}
        {load.state === 'error' && (
          <div className={own.centered}>
            <p role="alert" className={own.error}>{load.message}</p>
            <Link to={`/m/${mountain.id}`} className={styles.cta}>Back to {mountain.name}</Link>
          </div>
        )}
        {load.state === 'ready' && (
          <TrailMap resort={load.resort} data={load.data} pinMode={pinMode} pins={pins} highlightId={highlightId}
            route={result?.status === 'ok' ? { geojson: result.geojson, steps } : null}
            focusStep={focusStep} onPlace={onPlace} onFocusStep={setFocusStep} />
        )}
      </div>
      <aside className={own.panel} aria-label="Directions">
        <div className={own.panelHead}>
          <h1>Directions</h1>
          <span className={own.mountain}>{mountain.name}</span>
        </div>
        {variantFlag !== null && <VariantSwitcher active={variant} />}
        <TodayChips session={today.session} baseline={today.profile.challengeAppetite} onChange={(p) => void today.update(p)} />
        {field('from')}
        <div className={own.between}>
          <button type="button" className={own.linkBtn} onClick={swap} disabled={!ends.from && !ends.to}>⇅ Swap</button>
          <button type="button" className={own.linkBtn} onClick={clear} disabled={!ends.from && !ends.to}>Clear both</button>
        </div>
        {field('to')}
        <fieldset className={own.allow}>
          <legend>Runs you'll ski</legend>
          <div className={own.checks}>
            {DIFFICULTIES.map((d) => (
              <label key={d.value} className={own[d.value]}>
                <input type="checkbox" checked={allow.includes(d.value)} onChange={() => toggle(d.value)} /> {d.label}
              </label>
            ))}
          </div>
          <p className={own.warn}>From your profile. Changes here apply to this route only.</p>
          {allow.includes('black') && blackIncludesDoubleBlackWarning(today.profile.terrainComfort) && (
            <p className={own.warn}>Heads up: our trail data doesn't separate double blacks yet, so Black can include them.</p>
          )}
        </fieldset>

        {!ends.from || !ends.to ? (
          <p className={own.hint}>Pick a start (A) and an end (B): search, tap a run on the map, or drop a pin.</p>
        ) : !allow.length ? (
          <p className={own.hint}>Allow at least one run rating to get a route.</p>
        ) : busy ? (
          <p role="status" className={own.hint}>Finding a route that fits…</p>
        ) : null}
        {error && <p role="alert" className={own.error}>{error}</p>}
        {result && !busy && ends.from && ends.to && (
          <section aria-label="Route" className={own.route}>
            <p role="status" className={result.status === 'ok' ? own.summary : own.error}>{summarizeRoute(result, allow)}</p>
            {[snapNote('from'), snapNote('to')].filter(Boolean).map((n) => <p key={n} className={own.warn}>{n}</p>)}
            {traverses > 0 && (
              <p className={own.warn}>Includes {traverses} short traverse{traverses > 1 ? 's' : ''} where the trail map has gaps (dotted on the map).</p>
            )}
            {steps.length > 0 && variant === 'card' && (
              <StepCard steps={steps} current={focusStep} onGo={setFocusStep}
                startLabel={endLabel(ends.from)} endLabel={endLabel(ends.to)} />
            )}
            {steps.length > 0 && variant === 'signs' && (
              <SignStrip steps={steps} current={focusStep} onGo={setFocusStep} />
            )}
            {steps.length > 0 && variant === 'list' && (
              <ol className={own.steps} aria-label="Step by step">
                <li className={own.stepEdge}><span className={`${own.stepIcon} ${own.pinA}`}>A</span>{endLabel(ends.from)}</li>
                {steps.map((s) => {
                  const t = stepText(s);
                  return (
                    <li key={s.order}>
                      <button type="button" className={`${own.step} ${focusStep === s.order ? own.stepOn : ''}`} onClick={() => setFocusStep(s.order)}>
                        <span className={`${own.stepIcon} ${own[s.kind === 'run' ? s.difficulty_group ?? 'unknown' : s.kind]}`}>{s.order + 1}</span>
                        <span className={own.stepText}><strong>{t.title}</strong><span>{t.meta}</span></span>
                      </button>
                    </li>
                  );
                })}
                <li className={own.stepEdge}><span className={`${own.stepIcon} ${own.pinB}`}>B</span>Arrive: {endLabel(ends.to)}</li>
              </ol>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}
