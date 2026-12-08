import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppRoutes } from '../App';
import { renderWithProviders, makeServices, seedUser, ONBOARDED } from '../test/utils';
import { OK_ROUTE, stubBackend } from '../test/fakeBackend';
import type { RouteStep } from '../services/api';
import { SignStrip, StepCard, cardText, parseDirectionsVariant, signSymbol } from './DirectionsVariants';

vi.mock('../components/TrailMap', () => ({
  TrailMap: ({ route }: { route: unknown }) => <div data-testid="trail-map" data-has-route={String(!!route)} />,
}));

const STEPS = OK_ROUTE.steps as unknown as RouteStep[];

describe('directions prototypes', () => {
  it('defaults to the shipped list for a missing or unknown flag', () => {
    expect(parseDirectionsVariant(null)).toBe('list');
    expect(parseDirectionsVariant('nonsense')).toBe('list');
    expect(parseDirectionsVariant('card')).toBe('card');
    expect(parseDirectionsVariant('signs')).toBe('signs');
  });

  it('maps steps to trail-sign symbols and short instructions', () => {
    expect(signSymbol(STEPS[0]).label).toBe('Lift');
    expect(signSymbol(STEPS[1]).mark).toBe('■');
    expect(signSymbol(STEPS[2]).label).toBe('Traverse');
    expect(cardText(STEPS[1])).toEqual({ verb: 'Ski', name: 'Broadway', detail: 'Blue square · 1.2 km · down 300 m' });
  });

  it('card: shows one step, previews the next, and pages with Back / Next', async () => {
    const onGo = vi.fn();
    const { rerender } = render(<StepCard steps={STEPS} current={null} onGo={onGo} startLabel="Bottom of Chair 23" endLabel="Bottom of Broadway" />);
    expect(screen.getByText(/step 1 of 3/i)).toBeInTheDocument();
    expect(screen.getByText(/then: ski broadway/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back/i })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(onGo).toHaveBeenCalledWith(1);
    rerender(<StepCard steps={STEPS} current={2} onGo={onGo} startLabel="A" endLabel="Bottom of Broadway" />);
    expect(screen.getByText(/then you arrive: bottom of broadway/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
  });

  it('signs: one tappable sign per step between A and B', async () => {
    const onGo = vi.fn();
    render(<SignStrip steps={STEPS} current={1} onGo={onGo} />);
    const strip = screen.getByRole('list', { name: /trail signs/i });
    expect(within(strip).getAllByRole('button')).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Blue square: Broadway' }));
    expect(onGo).toHaveBeenCalledWith(1);
  });
});

describe('map page with the prototype flag', () => {
  async function routeOn(url: string) {
    stubBackend();
    const services = makeServices();
    await seedUser(services, { profile: { ...ONBOARDED } });
    renderWithProviders(<AppRoutes />, { route: url, services });
    await screen.findByTestId('trail-map');
    for (const [label, q, option] of [[/^from$/i, 'chair', /chair 23/i], [/^to$/i, 'broad', /broadway/i]] as const) {
      await userEvent.type(screen.getByLabelText(label), q);
      await userEvent.click(await screen.findByRole('button', { name: option }));
    }
    await screen.findByText(/1\.2 km skiing/i);
  }

  it('without a flag shows only the shipped step list and no switcher', async () => {
    await routeOn('/m/mammoth/map');
    expect(screen.getByRole('list', { name: /step by step/i })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: /directions prototype/i })).not.toBeInTheDocument();
  });

  it('?directions=card swaps the list for the step card', async () => {
    await routeOn('/m/mammoth/map?directions=card');
    expect(screen.getByRole('region', { name: /current step/i })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: /step by step/i })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /directions prototype/i })).toBeInTheDocument();
  });

  it('?directions=signs swaps the list for trail signs', async () => {
    await routeOn('/m/mammoth/map?directions=signs');
    expect(screen.getByRole('list', { name: /trail signs/i })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: /step by step/i })).not.toBeInTheDocument();
  });
});
