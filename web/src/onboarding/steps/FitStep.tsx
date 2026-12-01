import { CycleChip, type ChipState } from '../../components/CycleChip';
import { SegmentedControl } from '../../components/SegmentedControl';
import { RATINGS, TERRAIN_TYPES, allowedRatings, type ComfortLevel, type TerrainType } from '../../models/profile';
import {
  CAN_SKI_LABEL, COMFORT_OPTIONS, ENJOY_LABEL, ENJOY_OPTIONS, ERRORS, FALL_OPTIONS, FALL_QUESTION, RATING_LABELS,
  TERRAIN_LABELS, TERRAIN_QUESTION,
} from '../questions';
import type { StepProps } from './types';
import styles from './Steps.module.css';

/** Legacy profiles stored 'love' on the comfort scale; it now means "Yes" + enjoy "Love". */
const canSki = (c: ComfortLevel): ComfortLevel => (c === 'love' ? 'comfortable' : c);

export function FitStep({ draft, update }: StepProps) {
  const stateOf = (t: TerrainType): ChipState =>
    draft.terrainLikes.includes(t) ? 'like' : draft.terrainAvoids.includes(t) ? 'avoid' : 'neutral';
  const setState = (t: TerrainType, s: ChipState) => update({
    terrainLikes: TERRAIN_TYPES.filter((x) => (x === t ? s === 'like' : draft.terrainLikes.includes(x))),
    terrainAvoids: TERRAIN_TYPES.filter((x) => (x === t ? s === 'avoid' : draft.terrainAvoids.includes(x))),
  });
  return (
    <>
      {RATINGS.map((r) => (
        <div key={r} className={styles.ratingRow}>
          <div className={styles.groupLabel} aria-hidden="true">
            <span className={`${styles.sym} ${styles[r]}`}>{RATING_LABELS[r].symbol}</span>{RATING_LABELS[r].label}
          </div>
          <SegmentedControl label={`${RATING_LABELS[r].label}: ${CAN_SKI_LABEL}`} options={COMFORT_OPTIONS}
            value={canSki(draft.terrainComfort[r])} tone={(v) => (v === 'avoid' ? 'danger' : undefined)}
            onChange={(v) => update({ terrainComfort: { ...draft.terrainComfort, [r]: v } })} />
          {draft.terrainComfort[r] !== 'avoid' && (
            <SegmentedControl label={`${RATING_LABELS[r].label}: ${ENJOY_LABEL}`} options={ENJOY_OPTIONS}
              value={draft.terrainEnjoy[r]} tone={(v) => (v === 'love' ? 'good' : undefined)}
              onChange={(v) => update({ terrainEnjoy: { ...draft.terrainEnjoy, [r]: v } })} />
          )}
        </div>
      ))}
      {allowedRatings(draft.terrainComfort).length === 0 && <p className={styles.warn} role="status">{ERRORS.allAvoided}</p>}
      <p className={styles.groupLabel}>{TERRAIN_QUESTION}</p>
      <div className={styles.chips}>
        {TERRAIN_TYPES.map((t) => (
          <CycleChip key={t} label={TERRAIN_LABELS[t]} state={stateOf(t)} onChange={(s) => setState(t, s)} />
        ))}
      </div>
      <SegmentedControl label={FALL_QUESTION} options={FALL_OPTIONS} value={draft.fallConcern}
        onChange={(fallConcern) => update({ fallConcern })} />
    </>
  );
}
