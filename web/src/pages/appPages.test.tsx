import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppRoutes } from '../App';
import { renderWithProviders, makeServices, seedUser, ONBOARDED, type Services } from '../test/utils';
import { stubBackend } from '../test/fakeBackend';
import { localDateKey } from '../models/profile';
import type { ProfilePatch } from '../services/profile/types';

const loc = () => screen.getByTestId('location').textContent;
const waitForPath = (p: string) => waitFor(() => expect(loc()).toBe(p));
const today = () => localDateKey(new Date());

async function open(route: string, patch: ProfilePatch = {}, services: Services = makeServices()) {
  const { userId } = await seedUser(services, { profile: { ...ONBOARDED, ...patch } });
  const utils = renderWithProviders(<AppRoutes />, { route, services });
  return { ...utils, services, userId, stored: () => services.profiles.getProfile(userId) };
}

describe('tab bar', () => {
  it('shows Mountains, Runs, Map, Safety and Profile tabs and marks the current one', async () => {
    await open('/');
    const nav = await screen.findByRole('navigation', { name: /main/i });
    for (const name of [/mountains/i, /runs/i, /map/i, /safety/i, /profile/i]) expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /mountains/i })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(within(nav).getByRole('link', { name: /profile/i }));
    await waitForPath('/profile');
    expect(within(nav).getByRole('link', { name: /profile/i })).toHaveAttribute('aria-current', 'page');
  });

  it('points the Map tab at the most recent mountain, or Find my mountain when there is none', async () => {
    const { unmount } = await open('/', { recentMountainIds: ['mammoth'] });
    const nav = await screen.findByRole('navigation', { name: /main/i });
    expect(within(nav).getByRole('link', { name: /map/i })).toHaveAttribute('href', '/m/mammoth/map');
    expect(within(nav).getByRole('link', { name: /runs/i })).toHaveAttribute('href', '/m/mammoth');
    unmount();
    localStorage.clear();
    await open('/');
    const nav2 = await screen.findByRole('navigation', { name: /main/i });
    expect(within(nav2).getByRole('link', { name: /map/i })).toHaveAttribute('href', '/');
  });
});

describe('Find my mountain', () => {
  it('greets the user and lists mountains', async () => {
    await open('/');
    expect(await screen.findByRole('heading', { name: /find my mountain/i })).toBeInTheDocument();
    expect(screen.getByText(/hi, alex/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /mammoth mountain/i })).toBeInTheDocument();
  });

  it('shows the home mountain under "Your mountains"', async () => {
    await open('/', { homeMountainId: 'mammoth' });
    const mine = await screen.findByRole('region', { name: /your mountains/i });
    expect(within(mine).getByRole('button', { name: /mammoth mountain/i })).toBeInTheDocument();
  });

  it('has no "Your mountains" section for a user without home or recent mountains', async () => {
    await open('/');
    await screen.findByRole('heading', { name: /find my mountain/i });
    expect(screen.queryByRole('region', { name: /your mountains/i })).not.toBeInTheDocument();
  });

  it('filters by search and shows an empty state', async () => {
    await open('/');
    const search = await screen.findByLabelText(/search mountains/i);
    await userEvent.type(search, 'vail');
    const results = screen.getByRole('region', { name: /all mountains/i });
    expect(within(results).getAllByRole('button')).toHaveLength(1);
    await userEvent.clear(search);
    await userEvent.type(search, 'zzzz');
    expect(screen.getByText(/no mountains match/i)).toBeInTheDocument();
  });

  it('opens a mountain with trail data and records it as recent (deduped, newest first)', async () => {
    const { stored } = await open('/', { recentMountainIds: ['vail', 'mammoth'] });
    const all = await screen.findByRole('region', { name: /all mountains/i });
    await userEvent.click(within(all).getByRole('button', { name: /mammoth mountain/i }));
    await waitForPath('/m/mammoth');
    expect((await stored())!.recentMountainIds).toEqual(['mammoth', 'vail']);
  });

  it('marks mountains without trail data as coming soon and does not open them', async () => {
    await open('/');
    const btn = await screen.findByRole('button', { name: /vail/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleName(/coming soon/i);
  });
});

describe('Recommended runs (mountain page)', () => {
  const lastBody = (mock: ReturnType<typeof stubBackend>) => {
    const calls = mock.mock.calls.filter(([url]) => String(url).endsWith('/recommendations'));
    return JSON.parse(String(calls[calls.length - 1][1]!.body));
  };

  it('lists runs that fit, with reasons and fit labels, and no pop-up', async () => {
    stubBackend();
    await open('/m/mammoth', { terrainComfort: { green: 'comfortable', blue: 'cautious', black: 'avoid', doubleBlack: 'avoid' } });
    const runs = await screen.findByRole('list', { name: /runs/i });
    expect(within(runs).getByRole('heading', { name: 'Broadway' })).toBeInTheDocument();
    expect(within(runs).getByText(/great fit/i)).toBeInTheDocument();
    expect(within(runs).getByText(/you love blues/i)).toBeInTheDocument();
    expect(within(runs).getByText(/main lodge · via broadway express/i)).toBeInTheDocument();
    expect(within(runs).getByText('Wide, regularly groomed cruiser.')).toBeInTheDocument();
    expect(within(within(runs).getAllByRole('list', { name: /terrain/i })[0]).getAllByRole('listitem').map((li) => li.textContent))
      .toEqual(['Groomed', 'Open bowl']);
    expect(screen.getByText(/only green, blue runs/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends the profile\'s allowed ratings and preferences', async () => {
    const mock = stubBackend();
    await open('/m/mammoth', {
      terrainComfort: { green: 'comfortable', blue: 'cautious', black: 'avoid', doubleBlack: 'avoid' },
      terrainEnjoy: { green: 'meh', blue: 'love', black: 'like', doubleBlack: 'like' },
      fallConcern: 'high', challengeAppetite: 2,
    });
    await screen.findByRole('list', { name: /runs/i });
    expect(lastBody(mock)).toMatchObject({
      allow: ['green', 'blue'],
      preferences: { enjoy: { green: 'meh', blue: 'love', black: 'like' }, challenge: 2, fall_concern: 'high' },
    });
  });

  it('filters by area', async () => {
    const mock = stubBackend();
    await open('/m/mammoth');
    await screen.findByRole('list', { name: /runs/i });
    await userEvent.click(within(screen.getByRole('group', { name: /area/i })).getByRole('button', { name: /canyon lodge/i }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Broadway' })).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Holiday' })).toBeInTheDocument();
    expect(lastBody(mock).area).toBe('canyon');
  });

  it('one tap sets today\'s mood and re-ranks', async () => {
    const mock = stubBackend();
    const { services, userId } = await open('/m/mammoth');
    await screen.findByRole('list', { name: /runs/i });
    await userEvent.click(screen.getByRole('radio', { name: /push me/i }));
    await userEvent.click(screen.getByRole('switch', { name: /tired legs/i }));
    await waitFor(async () => expect(await services.profiles.getDaySession(userId, 'mammoth', today()))
      .toMatchObject({ challengeToday: 5, energy: 'tired' }));
    // Tired takes one step off today's challenge.
    await waitFor(() => expect(lastBody(mock).preferences).toMatchObject({ challenge: 4, energy: 'tired' }));
  });

  it('saves a meeting point from "Meeting point & more", ignoring blanks', async () => {
    stubBackend();
    const { services, userId } = await open('/m/mammoth');
    await userEvent.click(await screen.findByRole('button', { name: /meeting point & more/i }));
    let d = await screen.findByRole('dialog', { name: /today.s session/i });
    await userEvent.type(within(d).getByLabelText(/meeting point/i), '   ');
    await userEvent.click(within(d).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await services.profiles.getDaySession(userId, 'mammoth', today()))!.meetingPoint).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: /meeting point & more/i }));
    d = await screen.findByRole('dialog', { name: /today.s session/i });
    await userEvent.type(within(d).getByLabelText(/meeting point/i), 'Main Lodge at noon');
    await userEvent.click(within(d).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText(/meeting at main lodge at noon/i)).toBeInTheDocument();
  });

  it('links each run to the map, highlighted or as a destination', async () => {
    stubBackend();
    await open('/m/mammoth');
    const card = (await screen.findByRole('heading', { name: 'Broadway' })).closest('li')!;
    expect(within(card).getByRole('link', { name: /show on map/i })).toHaveAttribute('href', '/m/mammoth/map?run=run-broadway');
    expect(within(card).getByRole('link', { name: /route me there/i })).toHaveAttribute('href', '/m/mammoth/map?to=run-broadway&toEnd=top');
    await userEvent.click(screen.getByRole('link', { name: /plan a route/i }));
    await waitForPath('/m/mammoth/map');
  });

  it('explains when the trail server is not running', async () => {
    await open('/m/mammoth');
    expect(await screen.findByRole('alert')).toHaveTextContent(/can.t reach the trail server/i);
  });

  it('handles an unknown mountain id', async () => {
    await open('/m/atlantis');
    expect(await screen.findByText(/couldn.t find that mountain/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: /find my mountain/i }));
    await waitForPath('/');
  });

  it('shows "coming soon" for a mountain without trail data', async () => {
    await open('/m/vail');
    expect(await screen.findByText(/trail data .*coming soon/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('the map page handles an unknown mountain too', async () => {
    await open('/m/atlantis/map');
    expect(await screen.findByText(/couldn.t find that mountain/i)).toBeInTheDocument();
  });
});

describe('Mountain safety', () => {
  it('is reachable from the Safety tab', async () => {
    await open('/');
    const nav = await screen.findByRole('navigation', { name: /main/i });
    await userEvent.click(within(nav).getByRole('link', { name: /safety/i }));
    await waitForPath('/safety');
    expect(await screen.findByRole('heading', { name: /mountain safety/i })).toBeInTheDocument();
  });

  it('shows a tap-to-call Mammoth ski patrol number', async () => {
    await open('/safety');
    const call = await screen.findByRole('link', { name: /call \(760\) 934-0611/i });
    expect(call).toHaveAttribute('href', 'tel:+17609340611');
  });

  it('labels Seaker Sun Co. as a community partner with its link and discount code', async () => {
    await open('/safety');
    const partner = await screen.findByRole('complementary', { name: /seaker sun co/i });
    expect(within(partner).getByText(/community partner/i)).toBeInTheDocument();
    expect(within(partner).getByText('TRAILWISE')).toBeInTheDocument();
    expect(within(partner).getByText(/10% off at checkout/i)).toBeInTheDocument();
    const shop = within(partner).getByRole('link', { name: /seakersunco\.com/i });
    expect(shop).toHaveAttribute('href', 'https://www.seakersunco.com');
    expect(shop).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });
});

describe('Profile', () => {
  it('shows the skier card with the user\'s answers', async () => {
    await open('/profile');
    expect(await screen.findByRole('heading', { name: /your profile/i })).toBeInTheDocument();
    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(screen.getByText('alex@example.com')).toBeInTheDocument();
  });

  it('edits a section in a dialog and saves it', async () => {
    const { stored } = await open('/profile');
    await userEvent.click(await screen.findByRole('button', { name: /edit trails and terrain/i }));
    const d = await screen.findByRole('dialog', { name: /what.s fun for you/i });
    await userEvent.click(within(d).getByRole('button', { name: /groomers/i }));
    await userEvent.click(within(d).getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await stored())!.terrainLikes).toEqual(['groomers']);
    expect(screen.getByText('Groomers')).toBeInTheDocument();
  });

  it('Cancel discards edits', async () => {
    const { stored } = await open('/profile');
    await userEvent.click(await screen.findByRole('button', { name: /edit about you/i }));
    const d = await screen.findByRole('dialog', { name: /about you/i });
    await userEvent.clear(within(d).getByLabelText('Your name'));
    await userEvent.type(within(d).getByLabelText('Your name'), 'Zed');
    await userEvent.click(within(d).getByRole('button', { name: /cancel/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect((await stored())!.displayName).toBe('Alex');
    expect(screen.getByText('Alex')).toBeInTheDocument();
  });

  it('validates edits the same way as onboarding', async () => {
    const { stored } = await open('/profile');
    await userEvent.click(await screen.findByRole('button', { name: /edit about you/i }));
    const d = await screen.findByRole('dialog', { name: /about you/i });
    await userEvent.clear(within(d).getByLabelText('Your name'));
    await userEvent.click(within(d).getByRole('button', { name: /^save$/i }));
    expect(within(d).getByLabelText('Your name')).toHaveAccessibleDescription(/enter your name/i);
    expect((await stored())!.displayName).toBe('Alex');
  });

  it('toggles showing skill level on reviews', async () => {
    const { stored } = await open('/profile');
    const sw = await screen.findByRole('switch', { name: /show my skill level on reviews/i });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
    expect((await stored())!.showSkillOnReviews).toBe(false);
  });

  it('sets the home mountain', async () => {
    const { stored } = await open('/profile');
    await userEvent.selectOptions(await screen.findByLabelText(/home mountain/i), 'mammoth');
    await waitFor(async () => expect((await stored())!.homeMountainId).toBe('mammoth'));
    await userEvent.selectOptions(screen.getByLabelText(/home mountain/i), '');
    await waitFor(async () => expect((await stored())!.homeMountainId).toBeNull());
  });

  it('signs out and returns to Welcome', async () => {
    const { services } = await open('/profile');
    await userEvent.click(await screen.findByRole('button', { name: /sign out/i }));
    await waitForPath('/welcome');
    expect(await services.auth.getSession()).toBeNull();
  });
});
