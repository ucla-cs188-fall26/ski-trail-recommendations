/** Shapes returned by the FastAPI backend in backend/main.py (see README "Endpoints"). */

export interface Camera {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface ResortMeta {
  id: string;
  name: string;
  camera?: Camera;
  /** [[west, south], [east, north]] */
  bounds?: [[number, number], [number, number]];
  areas?: Area[];
}

export interface Area {
  id: string;
  name: string;
}

export type FeatureKind = 'runs' | 'lifts' | 'spots' | 'ski_area';

export interface FeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: { type: string; coordinates: unknown };
    properties: Record<string, unknown>;
  }>;
}

export interface SearchHit {
  id: string;
  name: string;
  kind: 'lift' | 'trail' | string;
  difficulty: string | null;
}

import type { RouteDifficulty, RoutePreferences } from '../../models/profile';

/** The router only knows three groups: OpenSkiMap advanced + expert are both "black". */
export type { RouteDifficulty };

export type FeatureEnd = 'top' | 'bottom';
export type Endpoint = { feature_id: string; end?: FeatureEnd } | { coordinate: [number, number] };

export interface RouteRequest {
  start: Endpoint;
  destination: Endpoint;
  allow: RouteDifficulty[];
  include_unknown?: boolean;
  /** 'nearest_allowed' for pins dropped by hand: moves to the nearest allowed run (≤ 200 m). */
  snap?: 'strict' | 'nearest_allowed';
  max_snap_m?: number;
  preferences?: RoutePreferences;
}

export interface Snap {
  coordinate: [number, number, number];
  distance_m: number;
  feature_id: string;
  name: string | null;
}

export interface RouteStep {
  order: number;
  kind: 'run' | 'lift' | 'traverse';
  feature_id: string | null;
  name: string | null;
  difficulty: string | null;
  difficulty_group: RouteDifficulty | 'unknown' | null;
  inferred: boolean;
  distance_m: number;
  vertical_m: number;
  start: number[];
  end: number[];
  coordinates: number[][];
}

export interface RouteResponse {
  /** not_allowed: a run picked by name is one the skier hasn't allowed. */
  status: 'ok' | 'unreachable' | 'snap_failed' | 'not_allowed';
  message: string;
  total_trail_distance_m: number;
  total_lift_distance_m: number;
  total_connector_distance_m: number;
  lifts_used: { id: string; name: string | null }[];
  geojson: FeatureCollection;
  steps?: RouteStep[];
  start_snap?: Snap | null;
  destination_snap?: Snap | null;
  /** For unreachable routes: the reachable point nearest the destination. */
  closest?: { name: string | null; distance_m: number } | null;
}

export type TerrainFilter = 'groomers' | 'moguls' | 'trees' | 'steeps' | 'park';

export interface RecommendRequest {
  allow: RouteDifficulty[];
  preferences: RoutePreferences;
  area?: string | null;
  terrain?: TerrainFilter | null;
  limit?: number;
}

export interface RecommendedRun {
  id: string;
  name: string;
  difficulty: string | null;
  difficulty_group: RouteDifficulty;
  inferred: boolean;
  area: string;
  served_by: string;
  tags: string[];
  description: string | null;
  metrics: { length_m: number; vertical_m: number; avg_grade: number; max_grade: number };
  score: number;
  reasons: string[];
}

export interface RecommendResponse {
  areas: Area[];
  runs: RecommendedRun[];
}

export type ApiErrorCode = 'network' | 'not_found' | 'bad_request' | 'server';
