import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../components/Button';
import { TodayChips } from '../components/TodayChips';
import { getMountain, hasTrailData } from '../data/mountains';
import { useToday } from '../hooks/useToday';
import { createDaySession, type DaySession } from '../models/profile';
import { RATING_LABELS, TERRAIN_LABELS } from '../onboarding/questions';
import { api, useLiveResortIds, type Area, type RecommendedRun, type TerrainFilter } from '../services/api';
import { DaySessionDialog } from './DaySessionDialog';
import { NotFoundMountain } from './NotFoundMountain';
import styles from '../layouts/Page.module.css';
import own from './MountainHome.module.css';

const TERRAIN_FILTERS: TerrainFilter[] = ['groomers', 'trees', 'moguls', 'steeps', 'park'];
/** Tags worth showing on a card (from the trail map, steepness and offline run notes). */
const TAG_LABELS: Record<string, string> = {
  groomers: 'Groomed', moguls: 'Moguls', trees: 'Trees', steeps: 'Steep', park: 'Terrain park',
  bowl: 'Open bowl', chute: 'Chute', cat_track: 'Cat track', crowded: 'Often busy',
};

export function fitLabel(score: number): string {
  return score >= 90 ? 'Great fit' : score >= 65 ? 'Good fit' : 'Okay fit';
}

function RunCard({ run, mountainId, areaName }: { run: RecommendedRun; mountainId: string; areaName: string }) {
  const rating = RATING_LABELS[run.difficulty_group];
  const m = run.metrics;
  return (
    <li className={own.card}>
      <div className={own.cardHead}>
        <span className={`${own.badge} ${own[run.difficulty_group]}`} aria-label={rating.label} title={rating.label}>{rating.symbol}</span>
        <div className={own.titleBlock}>
          <h3 className={own.runName}>{run.name}</h3>
          <p className={own.where}>{areaName} · via {run.served_by}</p>
        </div>
        <span className={`${own.fit} ${run.score >= 90 ? own.great : run.score >= 65 ? own.good : ''}`}>{fitLabel(run.score)}</span>
      </div>
      <p className={own.metrics}>
        {(m.length_m / 1000).toFixed(1)} km · {Math.round(m.vertical_m)} m down · steepest {Math.round(m.max_grade)}%
        {run.inferred && ' · rating estimated'}
      </p>
      {run.description && <p className={own.description}>{run.description}</p>}
      {run.tags.some((t) => TAG_LABELS[t]) && (
        <ul className={own.tags} aria-label="Terrain">
          {run.tags.filter((t) => TAG_LABELS[t]).map((t) => <li key={t}>{TAG_LABELS[t]}</li>)}
        </ul>
      )}
      <ul className={own.reasons}>
        {run.reasons.slice(0, 3).map((r) => <li key={r}>{r}</li>)}
      </ul>
      <div className={own.cardActions}>
        <Link className={own.action} to={`/m/${mountainId}/map?run=${encodeURIComponent(run.id)}`}>Show on map</Link>
        <Link className={`${own.action} ${own.primary}`} to={`/m/${mountainId}/map?to=${encodeURIComponent(run.id)}&toEnd=top`}>
          Route me there
        </Link>
      </div>
    </li>
  );
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; areas: Area[]; runs: RecommendedRun[] };

/** Recommended runs: what fits this skier today, without needing a start and end. */
export function MountainHome() {
  const { mountainId = '' } = useParams();
  const mountain = getMountain(mountainId);
  const liveIds = useLiveResortIds();
  const live = !!mountain && hasTrailData(mountain, liveIds);
  const today = useToday(live ? mountain?.id : undefined);
  const [area, setArea] = useState<string | null>(null);
  const [terrain, setTerrain] = useState<TerrainFilter | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [dialogOpen, setDialogOpen] = useState(false);
  const { allow, prefs } = today;

  useEffect(() => {
    if (!mountain || !live || !today.loaded) return;
    let cancelled = false;
    api.recommend(mountain.id, { allow, preferences: prefs, area, terrain, limit: 25 }).then((r) => {
      if (cancelled) return;
      setLoad(r.ok ? { state: 'ready', ...r.data } : { state: 'error', message: r.error.message });
    });
    return () => { cancelled = true; };
  }, [mountain, live, today.loaded, allow, prefs, area, terrain]);

  if (!mountain) return <NotFoundMountain />;

  const hero = (
    <header className={styles.hero}>
      <p className={styles.heroSub}>{mountain.region}</p>
      <h1>{mountain.name}</h1>
    </header>
  );

  if (!live) {
    return (
      <>
        {hero}
        <div className={styles.body}>
          <div className={styles.panel}>
            <p>Trail data for {mountain.name} is coming soon. For now, recommendations work at Mammoth Mountain.</p>
            <Link to="/" className={styles.cta}>Back to Find my mountain</Link>
          </div>
        </div>
      </>
    );
  }

  const areas = load.state === 'ready' ? load.areas : [];
  const areaName = (id: string) => areas.find((a) => a.id === id)?.name ?? id;
  const onSaveSession = async (s: DaySession) => {
    const err = await today.update(s);
    if (!err) { today.replace(s); setDialogOpen(false); }
    return err;
  };

  return (
    <>
      {hero}
      <div className={styles.body}>
        <section className={styles.panel} aria-label="Today">
          <TodayChips session={today.session} baseline={today.profile.challengeAppetite} onChange={(patch) => void today.update(patch)} />
          <div className={own.todayFoot}>
            <p className={styles.muted}>
              {allow.length
                ? <>Only {allow.map((r) => RATING_LABELS[r].label.toLowerCase()).join(', ')} runs, from your profile.</>
                : <>Your profile avoids every rating. Update it in Profile to get suggestions.</>}
              {today.session?.meetingPoint && <> Meeting at {today.session.meetingPoint.name}.</>}
            </p>
            <Button variant="link" onClick={() => setDialogOpen(true)} disabled={!today.loaded}>Meeting point & more</Button>
          </div>
        </section>

        <section className={styles.panel} aria-label="Recommended runs">
          <div className={own.listHead}>
            <h2>Recommended runs</h2>
            <Link to={`/m/${mountain.id}/map`} className={own.planLink}>Plan a route →</Link>
          </div>
          <div className={own.filters} role="group" aria-label="Area">
            {[{ id: null, name: 'All areas' }, ...areas].map((a) => (
              <button key={a.id ?? 'all'} type="button" aria-pressed={area === a.id}
                className={`${own.chip} ${area === a.id ? own.chipOn : ''}`} onClick={() => setArea(a.id)}>{a.name}</button>
            ))}
          </div>
          <div className={own.filters} role="group" aria-label="Terrain">
            {[null, ...TERRAIN_FILTERS].map((t) => (
              <button key={t ?? 'any'} type="button" aria-pressed={terrain === t}
                className={`${own.chip} ${terrain === t ? own.chipOn : ''}`} onClick={() => setTerrain(t)}>
                {t ? TERRAIN_LABELS[t] : 'Any terrain'}
              </button>
            ))}
          </div>
          {load.state === 'loading' && <p role="status">Finding runs that fit…</p>}
          {load.state === 'error' && <p role="alert" className={own.error}>{load.message}</p>}
          {load.state === 'ready' && (load.runs.length === 0 ? (
            <p className={styles.muted}>No runs match these filters. Try another area or terrain.</p>
          ) : (
            <ol className={own.list} aria-label="Runs">
              {load.runs.map((run) => <RunCard key={run.id} run={run} mountainId={mountain.id} areaName={areaName(run.area)} />)}
            </ol>
          ))}
        </section>
      </div>
      {dialogOpen && (
        <DaySessionDialog
          initial={today.session ?? createDaySession(today.profile, mountain.id, new Date())}
          onSave={onSaveSession}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </>
  );
}
