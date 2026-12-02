import type { DaySession } from '../models/profile';
import { SegmentedControl } from './SegmentedControl';
import styles from './TodayChips.module.css';

const MOODS = [
  { value: '1', label: 'Mellow' },
  { value: '3', label: 'Cruise' },
  { value: '5', label: 'Push me' },
] as const;
type Mood = (typeof MOODS)[number]['value'];

const moodOf = (challenge: number): Mood => (challenge <= 2 ? '1' : challenge >= 4 ? '5' : '3');

/** One-tap "how do you feel today" controls. Saving them creates today's session. */
export function TodayChips({ session, baseline, onChange }: {
  session: DaySession | null;
  /** Profile's usual challenge, used until today's session exists. */
  baseline: number;
  onChange: (patch: Partial<DaySession>) => void;
}) {
  const tired = session?.energy === 'tired';
  return (
    <div className={styles.row}>
      <SegmentedControl label="Today" options={[...MOODS]} value={moodOf(session?.challengeToday ?? baseline)}
        onChange={(v) => onChange({ challengeToday: Number(v) })} />
      <button type="button" role="switch" aria-checked={tired} className={`${styles.tired} ${tired ? styles.on : ''}`}
        onClick={() => onChange({ energy: tired ? 'ok' : 'tired' })}>
        Tired legs
      </button>
    </div>
  );
}
