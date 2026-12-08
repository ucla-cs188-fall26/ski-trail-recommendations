/**
 * Parallel prototypes for how a planned route is presented (CS 188 Final, Part A).
 *
 *   list  – Version A (shipped): numbered step list in the panel + labelled step markers on the map.
 *   card  – Version B: one step at a time in a large, glove-friendly card with Back / Next.
 *   signs – Version C: a row of trail-sign chips (symbol + name, no text instructions).
 *
 * Only `list` is used by default. The other two appear only when the map page is opened with
 * `?directions=card` or `?directions=signs`, so the app behaves exactly as before without the flag.
 */
import { Link, useLocation } from 'react-router-dom';
import type { RouteStep } from '../services/api';
import styles from './DirectionsVariants.module.css';

export type DirectionsVariant = 'list' | 'card' | 'signs';

export const DIRECTIONS_VARIANTS: { value: DirectionsVariant; label: string; blurb: string }[] = [
  { value: 'list', label: 'A · Step list', blurb: 'Every step at once, with labels on the map' },
  { value: 'card', label: 'B · One step at a time', blurb: 'Big card, Back / Next, map follows the step' },
  { value: 'signs', label: 'C · Trail signs', blurb: 'Sign symbols and names only, read at a glance' },
];

/** Reads `?directions=`; anything missing or unknown is the shipped list. */
export function parseDirectionsVariant(raw: string | null): DirectionsVariant {
  return raw === 'card' || raw === 'signs' ? raw : 'list';
}

const km = (m: number) => (m / 1000).toFixed(1);
const dist = (m: number) => (m >= 1000 ? `${km(m)} km` : `${Math.round(m)} m`);

/** The mark a skier sees on a real trail sign. */
export function signSymbol(step: RouteStep): { mark: string; tone: string; label: string } {
  if (step.kind === 'lift') return { mark: '⇡', tone: 'lift', label: 'Lift' };
  if (step.kind === 'traverse') return { mark: '⋯', tone: 'traverse', label: 'Traverse' };
  switch (step.difficulty_group) {
    case 'green': return { mark: '●', tone: 'green', label: 'Green circle' };
    case 'blue': return { mark: '■', tone: 'blue', label: 'Blue square' };
    case 'black': return { mark: '◆', tone: 'black', label: 'Black diamond' };
    default: return { mark: '?', tone: 'unknown', label: 'Unrated' };
  }
}

/** One instruction in plain words, written to be read in a second or two on the slope. */
export function cardText(step: RouteStep): { verb: string; name: string; detail: string } {
  const vert = Math.abs(Math.round(step.vertical_m));
  if (step.kind === 'lift') return { verb: 'Ride', name: step.name ?? 'the lift', detail: `${dist(step.distance_m)} · up ${vert} m` };
  if (step.kind === 'traverse') return { verb: 'Cut across', name: 'a short gap', detail: `${dist(step.distance_m)} · not on the trail map` };
  return { verb: 'Ski', name: step.name ?? 'the connector run', detail: `${signSymbol(step).label} · ${dist(step.distance_m)} · down ${vert} m` };
}

/** Version B: a single large step, Back / Next, and a preview of what comes after. */
export function StepCard({ steps, current, onGo, startLabel, endLabel }: {
  steps: RouteStep[];
  current: number | null;
  onGo: (order: number) => void;
  startLabel: string;
  endLabel: string;
}) {
  if (!steps.length) return null;
  const i = Math.min(Math.max(current ?? 0, 0), steps.length - 1);
  const step = steps[i];
  const next = steps[i + 1];
  const t = cardText(step);
  const sym = signSymbol(step);
  return (
    <section className={styles.card} aria-label="Current step" data-variant="card">
      <p className={styles.cardCount}>Step {i + 1} of {steps.length}{i === 0 ? ` · from ${startLabel}` : ''}</p>
      <div className={styles.cardMain}>
        <span className={`${styles.bigSym} ${styles[sym.tone]}`} aria-label={sym.label}>{sym.mark}</span>
        <p className={styles.cardTitle}><span>{t.verb}</span> <strong>{t.name}</strong></p>
      </div>
      <p className={styles.cardDetail}>{t.detail}</p>
      <p className={styles.cardNext}>
        {next ? <>Then: {cardText(next).verb.toLowerCase()} {cardText(next).name}</> : <>Then you arrive: {endLabel}</>}
      </p>
      <div className={styles.cardNav}>
        <button type="button" onClick={() => onGo(i - 1)} disabled={i === 0}>‹ Back</button>
        <button type="button" onClick={() => onGo(i + 1)} disabled={i === steps.length - 1} className={styles.primary}>Next ›</button>
      </div>
    </section>
  );
}

/** Version C: the route as a row of trail signs, tap one to zoom the map to it. */
export function SignStrip({ steps, current, onGo }: {
  steps: RouteStep[];
  current: number | null;
  onGo: (order: number) => void;
}) {
  if (!steps.length) return null;
  return (
    <ol className={styles.signs} aria-label="Route as trail signs" data-variant="signs">
      <li className={`${styles.sign} ${styles.endA}`} aria-label="Start">A</li>
      {steps.map((s) => {
        const sym = signSymbol(s);
        const name = s.kind === 'traverse' ? 'traverse' : s.name ?? (s.kind === 'lift' ? 'lift' : 'connector');
        return (
          <li key={s.order} className={styles.signItem}>
            <span className={styles.arrow} aria-hidden="true">→</span>
            <button type="button" className={`${styles.sign} ${styles[sym.tone]} ${current === s.order ? styles.signOn : ''}`}
              onClick={() => onGo(s.order)} aria-label={`${sym.label}: ${name}`}>
              <span className={styles.signMark} aria-hidden="true">{sym.mark}</span>{name}
            </button>
          </li>
        );
      })}
      <li className={styles.signItem}><span className={styles.arrow} aria-hidden="true">→</span>
        <span className={`${styles.sign} ${styles.endB}`} aria-label="End">B</span></li>
    </ol>
  );
}

/** Shown only when a `?directions=` flag is in the URL, so testers can flip between versions. */
export function VariantSwitcher({ active }: { active: DirectionsVariant }) {
  const { pathname, search } = useLocation();
  const href = (v: DirectionsVariant) => {
    const p = new URLSearchParams(search);
    p.set('directions', v);
    return `${pathname}?${p.toString()}`;
  };
  return (
    <nav className={styles.switcher} aria-label="Directions prototype">
      <span className={styles.switcherLabel}>Prototype</span>
      {DIRECTIONS_VARIANTS.map((v) => (
        <Link key={v.value} to={href(v.value)} replace aria-current={v.value === active ? 'page' : undefined}
          title={v.blurb} className={v.value === active ? styles.switchOn : ''}>{v.label}</Link>
      ))}
    </nav>
  );
}
