import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapLibreMap, Marker, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { FeatureCollection, FeatureKind, ResortMeta, RouteStep } from '../services/api';
import { hitLabel } from './FeaturePicker';
import styles from './TrailMap.module.css';

/** A lift or trail the user clicked, in the same shape the search returns. */
export interface PickedFeature {
  id: string;
  name: string;
  kind: 'lift' | 'trail';
  difficulty: string | null;
}

export type MapData = Record<FeatureKind, FeatureCollection>;
export type Which = 'from' | 'to';
export type LngLat = [number, number];

export interface MapRoute {
  geojson: FeatureCollection;
  steps: RouteStep[];
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const FALLBACK_CAMERA = { center: [-119.025, 37.639] as LngLat, zoom: 13.1, bearing: 210, pitch: 55 };
const DEM = {
  type: 'raster-dem' as const, tileSize: 256, encoding: 'terrarium' as const, maxzoom: 15,
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  attribution: 'Elevation: Mapzen Terrain Tiles; USGS 3DEP, SRTM, GMTED2010; NOAA ETOPO1',
};
export const PISTE = { green: '#178342', blue: '#2169c4', black: '#202725', unknown: '#858b88', lift: '#7c3aed' };
const DIFFICULTY_COLOR = ['match', ['get', 'difficulty'],
  ['easy', 'novice'], PISTE.green, 'intermediate', PISTE.blue, ['advanced', 'expert'], PISTE.black, PISTE.unknown];

/** Layer styling ported from maplibre/map.js, plus the route, highlight and arrow layers. */
function buildStyle(data: MapData): StyleSpecification {
  return {
    version: 8,
    sources: {
      topo: {
        type: 'raster', tileSize: 256, maxzoom: 16,
        tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'USGS The National Map',
      },
      terrain: { ...DEM },
      shading: { ...DEM },
      ...Object.fromEntries((Object.keys(data) as FeatureKind[]).map((kind) => [kind, {
        type: 'geojson', data: data[kind] as GeoJSON.FeatureCollection, tolerance: 0,
        attribution: kind === 'runs' ? 'Trails: OpenSkiData / © OpenStreetMap contributors' : '',
      }])),
      route: { type: 'geojson', data: EMPTY as GeoJSON.FeatureCollection },
      steps: { type: 'geojson', data: EMPTY as GeoJSON.FeatureCollection },
      highlight: { type: 'geojson', data: EMPTY as GeoJSON.FeatureCollection },
    },
    terrain: { source: 'terrain', exaggeration: 1.15 },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#e9eee7' } },
      { id: 'topo', type: 'raster', source: 'topo', paint: { 'raster-opacity': 0.78, 'raster-saturation': -0.65 } },
      { id: 'hillshade', type: 'hillshade', source: 'shading',
        paint: { 'hillshade-exaggeration': 0.25, 'hillshade-shadow-color': '#52634d' } },
      { id: 'boundary', type: 'line', source: 'ski_area',
        paint: { 'line-color': '#806391', 'line-width': 1.5, 'line-dasharray': [4, 3], 'line-opacity': 0.8 } },
      { id: 'runs-halo', type: 'line', source: 'runs', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 4.5, 'line-opacity': 0.7 } },
      { id: 'runs', type: 'line', source: 'runs', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': DIFFICULTY_COLOR as never,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.3, 14, 2.6, 18, 5],
        } },
      { id: 'lifts', type: 'line', source: 'lifts', layout: { 'line-cap': 'round', 'line-join': 'round' },
        filter: ['==', ['get', 'status'], 'operating'],
        paint: { 'line-color': '#de3535', 'line-width': 2.5, 'line-dasharray': [3, 1.5] } },
      { id: 'highlight-glow', type: 'line', source: 'highlight', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffd60a', 'line-width': 14, 'line-opacity': 0.75, 'line-blur': 2 } },
      { id: 'highlight', type: 'line', source: 'highlight', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': DIFFICULTY_COLOR as never, 'line-width': 5 } },
      // Dim the rest of the mountain while a route is shown, so the route reads first.
      { id: 'route-dim', type: 'background', layout: { visibility: 'none' },
        paint: { 'background-color': '#ffffff', 'background-opacity': 0.35 } },
      // Bright glow + white casing make the route stand out whatever the run colours are.
      { id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffb703', 'line-width': 20, 'line-opacity': 0.85, 'line-blur': 3 } },
      { id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 12 } },
      { id: 'route-link', type: 'line', source: 'route', filter: ['!', ['in', ['get', 'kind'], ['literal', ['trail', 'lift']]]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#475569', 'line-width': 4, 'line-dasharray': [0.6, 1.6] } },
      { id: 'route-lift', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'lift'],
        paint: { 'line-color': PISTE.lift, 'line-width': 6, 'line-dasharray': [2, 1] } },
      { id: 'route-run', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'trail'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['match', ['get', 'difficulty_group'],
            'green', PISTE.green, 'blue', PISTE.blue, 'black', PISTE.black, PISTE.unknown],
          'line-width': 7,
        } },
      { id: 'route-arrows', type: 'symbol', source: 'steps',
        layout: {
          'symbol-placement': 'line', 'symbol-spacing': 70, 'icon-image': 'route-arrow', 'icon-size': 0.55,
          'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map',
        } },
    ],
  };
}

/** A white chevron pointing along the line (MapLibre rotates it to the line's direction). */
function arrowImage(): ImageData | null {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const chevron = () => { ctx.beginPath(); ctx.moveTo(10, 7); ctx.lineTo(22, 16); ctx.lineTo(10, 25); ctx.stroke(); };
  ctx.strokeStyle = 'rgba(11, 37, 69, 0.9)';
  ctx.lineWidth = 8;
  chevron();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  chevron();
  return ctx.getImageData(0, 0, size, size);
}

/** Fit to bounds with a gentler tilt, so ridges don't hide the route in 3D. */
function fitFlatter(map: MapLibreMap, bounds: [[number, number], [number, number]], maxZoom: number, padding = 70) {
  if (map.getPitch() > 40) map.jumpTo({ pitch: 40 });
  map.fitBounds(bounds, { padding, maxZoom });
}

function boundsOf(points: number[][]): [[number, number], [number, number]] | null {
  if (!points.length) return null;
  const lngs = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
}

function stepsCollection(steps: RouteStep[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: steps.filter((s) => s.coordinates.length > 1).map((s) => ({
      type: 'Feature', properties: { order: s.order, kind: s.kind },
      geometry: { type: 'LineString', coordinates: s.coordinates.map((c) => [c[0], c[1]]) },
    })),
  };
}

function pinElement(which: Which): HTMLElement {
  const el = document.createElement('div');
  el.className = `${styles.pin} ${which === 'from' ? styles.pinFrom : styles.pinTo}`;
  const letter = document.createElement('span');
  letter.textContent = which === 'from' ? 'A' : 'B';
  el.append(letter);
  el.setAttribute('aria-label', which === 'from' ? 'Start pin' : 'End pin');
  return el;
}

function stepElement(step: RouteStep, onClick: () => void): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `${styles.stepMarker} ${styles[`step_${step.kind === 'run' ? step.difficulty_group ?? 'unknown' : step.kind}`] ?? ''}`;
  const n = document.createElement('span');
  n.className = styles.stepNumber;
  n.textContent = String(step.order + 1);
  el.append(n);
  if (step.name) {
    const label = document.createElement('span');
    label.className = styles.stepLabel;
    label.textContent = step.name;
    el.append(label);
  }
  el.setAttribute('aria-label', `Step ${step.order + 1}: ${step.name ?? step.kind}`);
  el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return el;
}

export function TrailMap({ resort, data, route, pins, pinMode, highlightId, focusStep, onPlace, onFocusStep }: {
  resort: ResortMeta;
  data: MapData;
  route: MapRoute | null;
  pins?: Partial<Record<Which, LngLat | null>>;
  /** When set, the next tap on the map places this pin. */
  pinMode?: Which | null;
  /** A run to highlight (e.g. from Recommended runs). */
  highlightId?: string | null;
  /** Index of a route step to zoom to. */
  focusStep?: number | null;
  /** A pin was placed or dragged. `feature` is set when the tap was on a lift or run. */
  onPlace?: (which: Which, at: LngLat, feature?: PickedFeature) => void;
  onFocusStep?: (order: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  // The library's default export, kept for creating markers after load.
  const libRef = useRef<{ Marker: typeof Marker } | null>(null);
  const pinMarkers = useRef<Partial<Record<Which, Marker>>>({});
  const stepMarkers = useRef<Marker[]>([]);
  const cb = useRef({ onPlace, onFocusStep, pinMode });
  cb.current = { onPlace, onFocusStep, pinMode };
  const [status, setStatus] = useState<string>('Loading map…');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | null = null;
    (async () => {
      const maplibregl = (await import('maplibre-gl')).default;
      if (cancelled || !container.current) return;
      libRef.current = maplibregl;
      const camera = resort.camera ?? FALLBACK_CAMERA;
      try {
        map = new maplibregl.Map({
          container: container.current, style: buildStyle(data), ...camera,
          minZoom: 11, maxZoom: 18, maxPitch: 70, maxBounds: resort.bounds, renderWorldCopies: false,
          attributionControl: { compact: true },
        });
      } catch {
        setStatus('This device or browser cannot show the 3D map (WebGL is unavailable). Directions still work.');
        return;
      }
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
      const arrow = arrowImage();
      if (arrow) map.addImage('route-arrow', arrow);
      let terrainFailed = false;
      map.on('error', (event: { sourceId?: string }) => {
        if (!map || terrainFailed || !['terrain', 'shading'].includes(event.sourceId ?? '')) return;
        terrainFailed = true;
        map.setTerrain(null);
        if (map.getLayer('hillshade')) map.removeLayer('hillshade');
        map.jumpTo({ pitch: 0 });
        setStatus('Elevation tiles could not load, so the map is flat.');
      });
      map.on('load', () => { if (!cancelled) { setReady(true); setStatus(''); } });
      for (const layer of ['runs', 'lifts']) {
        map.on('mouseenter', layer, () => { map!.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', layer, () => { map!.getCanvas().style.cursor = cb.current.pinMode ? 'crosshair' : ''; });
      }
      map.on('click', (event) => {
        const at: LngLat = [event.lngLat.lng, event.lngLat.lat];
        const hit = map!.queryRenderedFeatures(event.point, { layers: ['lifts', 'runs'] })[0];
        const props = (hit?.properties ?? {}) as Record<string, unknown>;
        const picked: PickedFeature | undefined = hit && typeof props.id === 'string' ? {
          id: props.id,
          name: typeof props.name === 'string' && props.name ? props.name : 'Unnamed run',
          kind: hit.layer.id === 'lifts' ? 'lift' : 'trail',
          difficulty: typeof props.difficulty === 'string' ? props.difficulty : null,
        } : undefined;
        const { pinMode: mode, onPlace: place } = cb.current;
        if (mode && place) { place(mode, at, picked); return; }
        const content = document.createElement('div');
        const title = document.createElement('p');
        title.className = styles.popupTitle;
        title.textContent = picked ? picked.name : 'This spot';
        const detail = document.createElement('p');
        detail.className = styles.popupDetail;
        detail.textContent = picked ? hitLabel(picked) : 'The pin moves to the nearest run you allow.';
        const actions = document.createElement('div');
        actions.className = styles.popupActions;
        const popup = new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(event.lngLat);
        for (const [which, label] of [['from', 'Start here (A)'], ['to', 'End here (B)']] as const) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.addEventListener('click', () => { cb.current.onPlace?.(which, at, picked); popup.remove(); });
          actions.append(button);
        }
        content.append(title, detail, ...(cb.current.onPlace ? [actions] : []));
        popup.setDOMContent(content).addTo(map!);
      });
    })().catch(() => setStatus('The map could not load. Check your connection and reload.'));
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      pinMarkers.current = {};
      stepMarkers.current = [];
      setReady(false);
    };
  }, [resort, data]);

  // Crosshair while placing a pin.
  useEffect(() => {
    const map = mapRef.current;
    if (map && ready) map.getCanvas().style.cursor = pinMode ? 'crosshair' : '';
  }, [pinMode, ready]);

  // Route, arrows and numbered step markers.
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!map || !ready || !lib) return;
    (map.getSource('route') as GeoJSONSource | undefined)?.setData((route?.geojson ?? EMPTY) as GeoJSON.FeatureCollection);
    (map.getSource('steps') as GeoJSONSource | undefined)?.setData(stepsCollection(route?.steps ?? []));
    map.setLayoutProperty('route-dim', 'visibility', route ? 'visible' : 'none');
    stepMarkers.current.forEach((m) => m.remove());
    stepMarkers.current = (route?.steps ?? []).filter((s) => s.kind !== 'traverse').map((step) =>
      new lib.Marker({ element: stepElement(step, () => cb.current.onFocusStep?.(step.order)), anchor: 'left', offset: [6, 0] })
        .setLngLat([step.start[0], step.start[1]]).addTo(map));
    const bounds = boundsOf(route?.steps.flatMap((s) => s.coordinates) ?? []);
    if (bounds) fitFlatter(map, bounds, 16);
  }, [route, ready]);

  // Start/end pins (draggable).
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!map || !ready || !lib) return;
    for (const which of ['from', 'to'] as const) {
      const at = pins?.[which];
      const existing = pinMarkers.current[which];
      if (!at) { existing?.remove(); delete pinMarkers.current[which]; continue; }
      if (existing) { existing.setLngLat(at); continue; }
      const marker = new lib.Marker({ element: pinElement(which), draggable: true, anchor: 'bottom' })
        .setLngLat(at).addTo(map);
      marker.on('dragend', () => {
        const p = marker.getLngLat();
        cb.current.onPlace?.(which, [p.lng, p.lat]);
      });
      pinMarkers.current[which] = marker;
    }
    // With pins but no route yet, show both pins.
    if (!route && pins?.from && pins?.to) {
      const b = boundsOf([pins.from, pins.to]);
      if (b) map.fitBounds(b, { padding: 90, maxZoom: 15.5 });
    }
  }, [pins?.from, pins?.to, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlighted run.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const feature = highlightId ? data.runs.features.find((f) => f.properties.id === highlightId) : undefined;
    (map.getSource('highlight') as GeoJSONSource | undefined)?.setData(
      (feature ? { type: 'FeatureCollection', features: [feature] } : EMPTY) as GeoJSON.FeatureCollection);
    const b = feature && boundsOf(feature.geometry.coordinates as number[][]);
    if (b) fitFlatter(map, b, 16, 100);
  }, [highlightId, data, ready]);

  // Zoom to a step.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || focusStep == null || !route) return;
    const step = route.steps[focusStep];
    const b = step && boundsOf(step.coordinates);
    if (b) fitFlatter(map, b, 16.5, 100);
  }, [focusStep, route, ready]);

  const rotate = (degrees: number) => {
    const map = mapRef.current;
    if (map) map.easeTo({ bearing: map.getBearing() + degrees, duration: 500 });
  };
  const wholeMountain = () => {
    const camera = resort.camera ?? FALLBACK_CAMERA;
    mapRef.current?.flyTo({ ...camera, duration: 900 });
  };
  const fitRoute = () => {
    const b = boundsOf(route?.steps.flatMap((s) => s.coordinates) ?? []);
    if (b && mapRef.current) fitFlatter(mapRef.current, b, 16);
  };

  return (
    <div className={styles.wrap}>
      <div ref={container} className={`${styles.map} ${pinMode ? styles.placing : ''}`} role="region" aria-label="Trail map" />
      <div className={styles.viewButtons}>
        <button type="button" onClick={wholeMountain} disabled={!ready} title="Back to the starting view of the whole mountain">Reset view</button>
        <button type="button" onClick={() => rotate(-45)} disabled={!ready} aria-label="Rotate left" title="Rotate left (or right-drag the map)">⟲</button>
        <button type="button" onClick={() => rotate(45)} disabled={!ready} aria-label="Rotate right" title="Rotate right (or right-drag the map)">⟳</button>
        {route && <button type="button" onClick={fitRoute} disabled={!ready}>Fit route</button>}
      </div>
      <div className={styles.legend} aria-hidden="true">
        <span><i style={{ background: PISTE.green }} />Green</span>
        <span><i style={{ background: PISTE.blue }} />Blue</span>
        <span><i style={{ background: PISTE.black }} />Black</span>
        <span><i className={styles.liftSwatch} />Lift on route</span>
      </div>
      {pinMode && <p className={styles.banner} role="status">Tap the map to place {pinMode === 'from' ? 'your start (A)' : 'your end (B)'}</p>}
      {status && <p className={styles.status} role="status">{status}</p>}
    </div>
  );
}
