import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppRoutes } from '../App';
import { renderWithProviders, makeServices, seedUser, ONBOARDED, type Services } from '../test/utils';
import { DEMO_PROFILE, computeAbilityScore } from '../models/profile';
import type { ProfilePatch } from '../services/profile/types';

const dialog = (name: RegExp | string) => screen.findByRole('dialog', { name });
const click = (name: RegExp | string) => userEvent.click(screen.getByRole('button', { name }));
const next = () => click(/^next$/i);
const radioIn = (group: RegExp | string, option: RegExp | string) =>
  within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name: option });

async function start(patch?: ProfilePatch, services: Services = makeServices()) {
  const { userId } = await seedUser(services, { profile: patch });
  const utils = renderWithProviders(<AppRoutes />, { route: '/onboarding', services });
  const stored = () => services.profiles.getProfile(userId);
  return { ...utils, services, userId, stored };
}

async function doStep1(name = 'Alex', sport: RegExp = /^ski$/i) {
  await dialog('About you');
  await userEvent.type(screen.getByLabelText('Your name'), name);
  await userEvent.click(radioIn(/ski or snowboard/i, sport));
  await next();
}

async function doStep2(level: RegExp = /most blues/i, clarifier?: RegExp) {
  await dialog(/how do you ski/i);
  await userEvent.click(screen.getByRole('radio', { name: level }));
  if (clarifier) await userEvent.click(radioIn(/steep, icy blue/i, clarifier));
  await next();
}

const FIT = /what.s fun for you/i;

const AFTER_STEP_2: ProfilePatch = {
  displayName: 'Alex', sport: 'ski', abilityLevel: 3, abilityScore: 5, onboardingStep: 2,
};

describe('onboarding: step 1 (About you)', () => {
  it('opens as a modal card showing step 1 of 3', async () => {
    await start();
    await dialog('About you');
    expect(screen.getByRole('progressbar')).toHaveAccessibleName(/step 1 of 3/i);
  });

  it('is required: no Skip, and Next validates name and sport', async () => {
    await start();
    await dialog('About you');
    expect(screen.queryByRole('button', { name: /skip/i })).not.toBeInTheDocument();
    await next();
    expect(screen.getByLabelText('Your name')).toHaveAccessibleDescription(/enter your name/i);
    expect(screen.getByText(/choose ski, snowboard or both/i)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'About you' })).toBeInTheDocument();
  });

  it('rejects a whitespace-only name and an over-long one', async () => {
    await start();
    await dialog('About you');
    await userEvent.type(screen.getByLabelText('Your name'), '   ');
    await userEvent.click(radioIn(/ski or snowboard/i, /^ski$/i));
    await next();
    expect(screen.getByLabelText('Your name')).toHaveAccessibleDescription(/enter your name/i);
    await userEvent.clear(screen.getByLabelText('Your name'));
    await userEvent.type(screen.getByLabelText('Your name'), 'x'.repeat(61));
    await next();
    expect(screen.getByLabelText('Your name')).toHaveAccessibleDescription(/60 characters/i);
  });

  it('saves the answers and moves to the ability step', async () => {
    const { stored } = await start();
    await doStep1('  Alex  ');
    await dialog(/how do you ski/i);
    const p = await stored();
    expect(p).toMatchObject({ displayName: 'Alex', sport: 'ski', onboardingStep: 1 });
  });

  it('asks snowboarders about flat cat-tracks, but not skiers', async () => {
    const { stored } = await start();
    await dialog('About you');
    expect(screen.queryByRole('radiogroup', { name: /flat cat-tracks/i })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Your name'), 'Sam');
    await userEvent.click(radioIn(/ski or snowboard/i, /snowboard/i));
    await userEvent.click(radioIn(/flat cat-tracks/i, /a bit/i));
    await next();
    await dialog(/how do you ski/i);
    expect((await stored())!.flatsBother).toBe('a_bit');
  });

  it('clears the flats answer if the user switches back to skiing', async () => {
    const { stored } = await start();
    await dialog('About you');
    await userEvent.type(screen.getByLabelText('Your name'), 'Sam');
    await userEvent.click(radioIn(/ski or snowboard/i, /snowboard/i));
    await userEvent.click(radioIn(/flat cat-tracks/i, /^yes$/i));
    await userEvent.click(radioIn(/ski or snowboard/i, /^ski$/i));
    await next();
    await dialog(/how do you ski/i);
    expect((await stored())!.flatsBother).toBeNull();
  });

  it('ignores Escape on required steps', async () => {
    await start();
    await dialog('About you');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'About you' })).toBeInTheDocument();
  });
});

describe('onboarding: step 2 (ability + clarifier)', () => {
  it('describes behaviors instead of labels and is required', async () => {
    await start();
    await doStep1();
    await dialog(/how do you ski/i);
    expect(screen.getAllByRole('radio').length).toBeGreaterThanOrEqual(5);
    expect(screen.queryByText(/^intermediate$/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /skip/i })).not.toBeInTheDocument();
    await next();
    expect(screen.getByText(/pick the one that sounds most like you/i)).toBeInTheDocument();
  });

  it('asks the clarifier for middle levels and uses it to refine the score', async () => {
    const { stored } = await start();
    await doStep1();
    await doStep2(/most blues/i, /carve/i);
    await dialog(FIT);
    const p = await stored();
    expect(p!.abilityLevel).toBe(3);
    expect(p!.abilityClarifier).toBe('carve');
    expect(p!.abilityScore).toBe(computeAbilityScore({ abilityLevel: 3, clarifier: 'carve' }));
  });

  it('does not ask the clarifier for first-timers or experts', async () => {
    await start();
    await doStep1();
    await dialog(/how do you ski/i);
    await userEvent.click(screen.getByRole('radio', { name: /first day/i }));
    expect(screen.queryByRole('radiogroup', { name: /steep, icy blue/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /steeps, chutes/i }));
    expect(screen.queryByRole('radiogroup', { name: /steep, icy blue/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /linking turns/i }));
    expect(screen.getByRole('radiogroup', { name: /steep, icy blue/i })).toBeInTheDocument();
  });

  it('lets the clarifier be left unanswered', async () => {
    const { stored } = await start();
    await doStep1();
    await doStep2(/confident on blacks/i);
    await dialog(FIT);
    expect((await stored())!.abilityClarifier).toBeNull();
  });
});

describe('onboarding: step 3 (can ski vs enjoy)', () => {
  it('prefills "can ski" from the ability answer', async () => {
    await start();
    await doStep1();
    await doStep2(/first day/i);
    await dialog(FIT);
    expect(radioIn(/blue: can ski it/i, /^no$/i)).toHaveAttribute('aria-checked', 'true');
    expect(radioIn(/green: can ski it/i, /carefully/i)).toHaveAttribute('aria-checked', 'true');
  });

  it('re-derives when the user goes back and changes their ability', async () => {
    await start();
    await doStep1();
    await doStep2(/first day/i);
    await dialog(FIT);
    await click(/^back$/i);
    await doStep2(/confident on blacks/i);
    await dialog(FIT);
    expect(radioIn(/blue: can ski it/i, /^yes$/i)).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps enjoyment separate from ability, so easy-but-boring greens stay allowed', async () => {
    const { stored } = await start(AFTER_STEP_2);
    await dialog(FIT);
    await userEvent.click(radioIn(/green: enjoy it/i, /meh/i));
    await userEvent.click(radioIn(/blue: enjoy it/i, /love/i));
    await click(/hit the slopes/i);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
    const p = await stored();
    expect(p!.terrainEnjoy).toMatchObject({ green: 'meh', blue: 'love' });
    expect(p!.terrainComfort.green).not.toBe('avoid');
  });

  it('hides "enjoy it" for ratings the skier can\'t ski, and warns when everything is avoided', async () => {
    await start(AFTER_STEP_2);
    await dialog(FIT);
    await userEvent.click(radioIn(/^black: can ski it/i, /^no$/i));
    expect(screen.queryByRole('radiogroup', { name: /^black: enjoy it/i })).not.toBeInTheDocument();
    for (const r of [/^green: can ski it/i, /^blue: can ski it/i, /^black: can ski it/i, /double black: can ski it/i]) {
      await userEvent.click(radioIn(r, /^no$/i));
    }
    expect(screen.getByRole('status')).toHaveTextContent(/won.t be able to suggest any runs/i);
  });

  it('saves terrain likes and avoids and fall concern', async () => {
    const { stored } = await start(AFTER_STEP_2);
    await dialog(FIT);
    expect(screen.queryByRole('button', { name: /powder/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /trees/i }));
    await userEvent.click(screen.getByRole('button', { name: /moguls/i }));
    await userEvent.click(screen.getByRole('button', { name: /moguls/i }));
    await userEvent.click(radioIn(/falls worry you/i, /a lot/i));
    await click(/hit the slopes/i);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
    expect(await stored()).toMatchObject({ terrainLikes: ['trees'], terrainAvoids: ['moguls'], fallConcern: 'high', onboardingComplete: true });
  });

  it('Skip finishes onboarding without saving this step', async () => {
    const { stored } = await start(AFTER_STEP_2);
    await dialog(FIT);
    await userEvent.click(screen.getByRole('button', { name: /trees/i }));
    await click(/skip/i);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
    const p = await stored();
    expect(p!.terrainLikes).toEqual([]);
    expect(p!.onboardingComplete).toBe(true);
  });
});

describe('onboarding: navigation, resume and demo', () => {
  it('takes three screens from sign-up to the app', async () => {
    const { stored } = await start();
    await doStep1();
    await doStep2(/most blues/i, /skid/i);
    await dialog(FIT);
    expect(screen.getByRole('progressbar')).toHaveAccessibleName(/step 3 of 3/i);
    await click(/hit the slopes/i);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
    expect((await stored())!.onboardingComplete).toBe(true);
  });

  it('Back keeps earlier answers', async () => {
    await start();
    await doStep1('Alex');
    await dialog(/how do you ski/i);
    await click(/^back$/i);
    await dialog('About you');
    expect(screen.getByLabelText('Your name')).toHaveValue('Alex');
    expect(radioIn(/ski or snowboard/i, /^ski$/i)).toHaveAttribute('aria-checked', 'true');
  });

  it('resumes where the user left off after a reload', async () => {
    const services = makeServices();
    const { userId } = await seedUser(services);
    const first = renderWithProviders(<AppRoutes />, { route: '/onboarding', services });
    await doStep1('Alex');
    await doStep2(/most blues/i, /skid/i);
    await dialog(FIT);
    first.unmount();

    renderWithProviders(<AppRoutes />, { route: '/onboarding', services });
    await dialog(FIT);
    expect(screen.getByRole('progressbar')).toHaveAccessibleName(/step 3 of 3/i);
    expect((await services.profiles.getProfile(userId))!.displayName).toBe('Alex');
  });

  it('"Try the demo" signs in as Alex with a finished profile, every time', async () => {
    const services = makeServices();
    const first = renderWithProviders(<AppRoutes />, { route: '/welcome', services });
    await userEvent.click(await screen.findByRole('button', { name: /try the demo/i }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
    const userId = (await services.auth.getSession())!.user.id;
    expect(await services.profiles.getProfile(userId)).toMatchObject({ ...DEMO_PROFILE });
    // Changes made during a demo are reset the next time.
    await services.profiles.updateProfile(userId, { displayName: 'Changed' });
    await services.auth.signOut();
    first.unmount();
    renderWithProviders(<AppRoutes />, { route: '/welcome', services });
    await userEvent.click(await screen.findByRole('button', { name: /try the demo/i }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
    expect((await services.profiles.getProfile(userId))!.displayName).toBe('Alex');
  });
});

describe('optional profile sections (moved out of onboarding)', () => {
  async function editSection(section: RegExp, title: RegExp) {
    const services = makeServices();
    const { userId } = await seedUser(services, { profile: ONBOARDED });
    renderWithProviders(<AppRoutes />, { route: '/profile', services });
    await userEvent.click(await screen.findByRole('button', { name: section }));
    await dialog(title);
    return () => services.profiles.getProfile(userId);
  }

  it('saves experience and suggests a home mountain', async () => {
    const stored = await editSection(/edit experience/i, /your experience/i);
    await userEvent.type(screen.getByLabelText(/days per season/i), '6');
    await userEvent.type(screen.getByLabelText(/search mountains/i), 'mamm');
    await userEvent.click(screen.getByRole('checkbox', { name: /mammoth/i }));
    await click(/^save$/i);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await stored()).toMatchObject({ daysPerSeason: 6, familiarMountainIds: ['mammoth'], homeMountainId: 'mammoth' });
  });

  it('rejects impossible numbers', async () => {
    await editSection(/edit experience/i, /your experience/i);
    await userEvent.type(screen.getByLabelText(/days per season/i), '400');
    await click(/^save$/i);
    expect(screen.getByLabelText(/days per season/i)).toHaveAccessibleDescription(/0 and 365/i);
  });

  it('saves condition tolerances and the usual challenge', async () => {
    const stored = await editSection(/edit conditions/i, /conditions/i);
    await userEvent.click(radioIn(/ice/i, /^avoid$/i));
    await click(/^save$/i);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await stored())!.conditions).toMatchObject({ ice: 'avoid' });
    await userEvent.click(screen.getByRole('button', { name: /edit pace/i }));
    await dialog(/pace and risk/i);
    fireEvent.change(screen.getByRole('slider', { name: /challenge/i }), { target: { value: '5' } });
    await click(/^save$/i);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await stored())!.challengeAppetite).toBe(5);
  });
});
