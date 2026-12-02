import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppRoutes } from '../App';
import { renderWithProviders, makeServices, seedUser, ONBOARDED } from '../test/utils';
import { OK_ROUTE, stubBackend } from '../test/fakeBackend';
import { localDateKey } from '../models/profile';
import type { ProfilePatch } from '../services/profile/types';
import { featureEndCoord, stepText, summarizeRoute } from './MapRoute';

// MapLibre needs WebGL, which jsdom lacks. The mock exposes what the page passes in
// and lets tests "tap" the map.
vi.mock('../components/TrailMap', () => ({
  TrailMap: ({ route, pins, pinMode, highlightId, onPlace }: {
    route: unknown; pins: Record<string, unknown>; pinMode: string | null; highlightId: string | null;
    onPlace: (w: string, at: [number, number], f?: object) => void;
  }) => (
    <div data-testid="trail-map" data-has-route={String(!!route)} data-pin-mode={pinMode ?? ''}
      data-highlight={highlightId ?? ''} data-pins={JSON.stringify(pins)}>
      <button type="button" onClick={() => onPlace(pinMode ?? 'from', [-119.001, 37.601])}>map: tap empty spot</button>
      <button type="button" onClick={() => onPlace('to', [-119.04, 37.635], { id: 'lift-23', name: 'Chair 23', kind: 'lift', difficulty: null })}>
        map: end at the lift
      </button>
    </div>
  ),
}));

const COMFORT_BLUE: ProfilePatch = {
  terrainComfort: { green: 'comfortable', blue: 'cautious', black: 'avoid', doubleBlack: 'avoid' },
};

async function openMap(patch: ProfilePatch = {}, route = '/m/mammoth/map') {
  const services = makeServices();
  const { userId } = await seedUser(services, { profile: { ...ONBOARDED, ...patch } });
  renderWithProviders(<AppRoutes />, { route, services });
  return { services, userId };
}

async function pick(label: RegExp, query: string, option: RegExp) {
  await userEvent.type(screen.getByLabelText(label), query);
  await userEvent.click(await screen.findByRole('button', { name: option }));
}

const routeBodies = (mock: ReturnType<typeof stubBackend>) =>
  mock.mock.calls.filter(([url]) => String(url).endsWith('/routes')).map(([, init]) => JSON.parse(String(init!.body)));
const lastRoute = (mock: ReturnType<typeof stubBackend>) => routeBodies(mock).at(-1);

describe('Map & route page', () => {
  it('explains how to start the backend when it is not running', async () => {
    await openMap();
    expect(await screen.findByRole('alert')).toHaveTextContent(/can.t reach the trail server/i);
  });

  it('pre-selects allowed runs from the profile', async () => {
    stubBackend();
    await openMap(COMFORT_BLUE);
    await screen.findByTestId('trail-map');
    expect(screen.getByRole('checkbox', { name: 'Green' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Blue' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Black' })).not.toBeChecked();
  });

  it('says which end of a picked run or lift it means, and routes automatically', async () => {
    const mock = stubBackend();
    await openMap(COMFORT_BLUE);
    await screen.findByTestId('trail-map');
    await pick(/^from$/i, 'chair', /chair 23/i);
    expect(screen.getByTestId('from-label')).toHaveTextContent('Bottom of Chair 23');
    await pick(/^to$/i, 'broad', /broadway/i);
    expect(screen.getByTestId('to-label')).toHaveTextContent('Bottom of Broadway');
    expect(await screen.findByText(/1\.2 km skiing · 0\.8 km on lifts \(chair 23\)/i)).toBeInTheDocument();
    expect(screen.getByTestId('trail-map')).toHaveAttribute('data-has-route', 'true');
    expect(lastRoute(mock)).toMatchObject({
      start: { feature_id: 'lift-23', end: 'bottom' }, destination: { feature_id: 'run-broadway', end: 'bottom' },
      allow: ['green', 'blue'], snap: 'nearest_allowed', preferences: { challenge: 3 },
    });
    // Both ends show as pins before and after routing (Broadway's bottom is its lower end).
    const pins = JSON.parse(screen.getByTestId('trail-map').dataset.pins!);
    expect(pins.to).toEqual([-119.03, 37.65]);
  });

  it('switches between the top and bottom of a run', async () => {
    const mock = stubBackend();
    await openMap();
    await screen.findByTestId('trail-map');
    await pick(/^from$/i, 'chair', /chair 23/i);
    await pick(/^to$/i, 'broad', /broadway/i);
    const to = screen.getByRole('radiogroup', { name: /to end/i });
    await userEvent.click(within(to).getByRole('radio', { name: 'Top' }));
    expect(screen.getByTestId('to-label')).toHaveTextContent('Top of Broadway');
    await waitFor(() => expect(lastRoute(mock).destination).toEqual({ feature_id: 'run-broadway', end: 'top' }));
  });

  it('drops a pin where the map is tapped and says where it snapped', async () => {
    const mock = stubBackend();
    await openMap();
    await screen.findByTestId('trail-map');
    await userEvent.click(screen.getAllByRole('button', { name: /drop a pin on the map/i })[0]);
    expect(screen.getByTestId('trail-map')).toHaveAttribute('data-pin-mode', 'from');
    await userEvent.click(screen.getByRole('button', { name: /map: tap empty spot/i }));
    expect(screen.getByTestId('from-label')).toHaveTextContent('Dropped pin');
    expect(screen.getByTestId('trail-map')).toHaveAttribute('data-pin-mode', '');
    await userEvent.click(screen.getByRole('button', { name: /map: end at the lift/i }));
    expect(screen.getByTestId('to-label')).toHaveTextContent('Bottom of Chair 23');
    expect(await screen.findByText(/a moved 42 m to broadway/i)).toBeInTheDocument();
    expect(lastRoute(mock)).toMatchObject({ start: { coordinate: [-119.001, 37.601] }, destination: { feature_id: 'lift-23', end: 'bottom' } });
  });

  it('lists the route step by step, flagging traverses', async () => {
    stubBackend();
    await openMap();
    await screen.findByTestId('trail-map');
    await pick(/^from$/i, 'chair', /chair 23/i);
    await pick(/^to$/i, 'broad', /broadway/i);
    const steps = await screen.findByRole('list', { name: /step by step/i });
    const items = within(steps).getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toMatch(/bottom of chair 23/i);
    expect(items[1]).toMatch(/ride chair 23.*800 m · up 340 m/i);
    expect(items[2]).toMatch(/ski broadway.*blue · 1\.2 km · down 300 m/i);
    expect(items[3]).toMatch(/short traverse/i);
    expect(items[4]).toMatch(/arrive: bottom of broadway/i);
    expect(screen.getByText(/includes 1 short traverse/i)).toBeInTheDocument();
  });

  it('swaps and clears the ends', async () => {
    stubBackend();
    await openMap();
    await screen.findByTestId('trail-map');
    await pick(/^from$/i, 'chair', /chair 23/i);
    await pick(/^to$/i, 'broad', /broadway/i);
    await userEvent.click(screen.getByRole('button', { name: /swap/i }));
    expect(screen.getByLabelText(/^from$/i)).toHaveValue('Broadway');
    expect(screen.getByLabelText(/^to$/i)).toHaveValue('Chair 23');
    await userEvent.click(screen.getByRole('button', { name: /clear both/i }));
    expect(screen.getByLabelText(/^from$/i)).toHaveValue('');
    expect(screen.getByTestId('trail-map')).toHaveAttribute('data-has-route', 'false');
  });

  it('explains an unreachable route and what to try', async () => {
    stubBackend({ status: 'unreachable', message: 'x', total_trail_distance_m: 0, total_lift_distance_m: 0,
      total_connector_distance_m: 0, lifts_used: [], steps: [], geojson: { type: 'FeatureCollection', features: [] },
      closest: { name: 'Huevos Grande', distance_m: 1163.4 } });
    await openMap(COMFORT_BLUE);
    await screen.findByTestId('trail-map');
    await pick(/^from$/i, 'chair', /chair 23/i);
    await pick(/^to$/i, 'broad', /broadway/i);
    expect(await screen.findByText(/only the runs you allowed\. the closest we can get is huevos grande, 1163 m away\. try allowing black/i)).toBeInTheDocument();
    expect(screen.getByTestId('trail-map')).toHaveAttribute('data-has-route', 'false');
  });

  it('arrives from Recommended runs with the run as destination, or highlighted', async () => {
    const mock = stubBackend();
    await openMap({}, '/m/mammoth/map?to=run-broadway&toEnd=top');
    await waitFor(() => expect(screen.getByTestId('to-label')).toHaveTextContent('Top of Broadway'));
    await pick(/^from$/i, 'chair', /chair 23/i);
    await waitFor(() => expect(lastRoute(mock)?.destination).toEqual({ feature_id: 'run-broadway', end: 'top' }));
  });

  it('highlights a run passed in the URL', async () => {
    stubBackend();
    await openMap({}, '/m/mammoth/map?run=run-broadway');
    expect(await screen.findByTestId('trail-map')).toHaveAttribute('data-highlight', 'run-broadway');
  });

  it('uses today\'s picked meeting point as the destination', async () => {
    stubBackend();
    const services = makeServices();
    const { userId } = await seedUser(services, { profile: ONBOARDED });
    await services.profiles.saveDaySession({
      userId, mountainId: 'mammoth', date: localDateKey(new Date()), challengeToday: 3, energy: 'ok', wantToday: [],
      meetingPoint: { name: 'Broadway', featureId: 'run-broadway' },
    });
    renderWithProviders(<AppRoutes />, { route: '/m/mammoth/map', services });
    await waitFor(() => expect(screen.getByLabelText(/^to$/i)).toHaveValue('Broadway'));
  });
});

describe('map helpers', () => {
  it('explains a run the skier has not allowed', () => {
    const r = { status: 'not_allowed', message: 'Start: Top of the World is a black run, which you haven\'t allowed.' };
    expect(summarizeRoute(r as Parameters<typeof summarizeRoute>[0]))
      .toBe("Top of the World is a black run, which you haven't allowed. Allow it below, or pick another run.");
  });

  it('finds a feature\'s top and bottom from elevation, whatever the drawing order', () => {
    const data = {
      runs: { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, properties: { id: 'r' },
        geometry: { type: 'LineString', coordinates: [[1, 1, 100], [2, 2, 300]] } }] },
      lifts: { type: 'FeatureCollection' as const, features: [] },
      spots: { type: 'FeatureCollection' as const, features: [] },
      ski_area: { type: 'FeatureCollection' as const, features: [] },
    };
    expect(featureEndCoord(data, 'r', 'top')).toEqual([2, 2]);
    expect(featureEndCoord(data, 'r', 'bottom')).toEqual([1, 1]);
    expect(featureEndCoord(data, 'nope', 'top')).toBeNull();
  });

  it('describes steps in plain language', () => {
    const [lift, run] = OK_ROUTE.steps as Parameters<typeof stepText>[0][];
    expect(stepText(lift)).toEqual({ title: 'Ride Chair 23', meta: '800 m · up 340 m' });
    expect(stepText({ ...run, inferred: true })).toEqual({ title: 'Ski Broadway', meta: 'Blue (estimated) · 1.2 km · down 300 m' });
  });
});

describe('live resort data', () => {
  it('saves a meeting point picked from the trail search with its feature id', async () => {
    stubBackend();
    const services = makeServices();
    const { userId } = await seedUser(services, { profile: ONBOARDED });
    renderWithProviders(<AppRoutes />, { route: '/m/mammoth', services });
    await userEvent.click(await screen.findByRole('button', { name: /meeting point & more/i }));
    const d = await screen.findByRole('dialog', { name: /today.s session/i });
    await userEvent.type(within(d).getByLabelText(/meeting point/i), 'chair');
    await userEvent.click(await within(d).findByRole('button', { name: /chair 23/i }));
    await userEvent.click(within(d).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await services.profiles.getDaySession(userId, 'mammoth', localDateKey(new Date())))!.meetingPoint)
      .toEqual({ name: 'Chair 23', featureId: 'lift-23' });
  });
});
