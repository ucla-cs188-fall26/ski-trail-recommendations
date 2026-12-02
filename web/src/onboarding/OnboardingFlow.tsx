import { useState } from 'react';
import { Modal } from '../components/Modal';
import { Button } from '../components/Button';
import { TrailProgress } from '../components/TrailProgress';
import { useAuth } from '../context/AuthContext';
import type { SkierProfile } from '../models/profile';
import type { ProfilePatch } from '../services/profile/types';
import { STEP_INTROS, STEP_TITLES } from './questions';
import { ONBOARDING_STEPS as STEPS, STEP_COUNT } from './steps';
import type { StepErrors } from './steps/types';
import styles from './OnboardingFlow.module.css';

const LAST = STEP_COUNT - 1;

/**
 * Three short screens: about you, ability, and what's fun. Everything else
 * (conditions, experience, crew) is optional and lives in Profile.
 */
export function OnboardingFlow() {
  const { profile, updateProfile } = useAuth();
  // The guard guarantees a profile here.
  const saved = profile as SkierProfile;
  const [draft, setDraft] = useState<SkierProfile>(saved);
  const [index, setIndex] = useState(() => Math.max(0, Math.min(LAST, saved.onboardingStep)));
  const [errors, setErrors] = useState<StepErrors>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const goTo = (i: number) => {
    setErrors({});
    setFormError(undefined);
    setIndex(i);
  };

  const save = async (patch: ProfilePatch) => {
    setBusy(true);
    const res = await updateProfile(patch);
    setBusy(false);
    if (!res.ok) setFormError(res.error.message);
    return res.ok;
  };

  const progressPatch = (finished: boolean): ProfilePatch => (finished
    ? { onboardingComplete: true, onboardingStep: STEP_COUNT }
    : { onboardingStep: Math.max(saved.onboardingStep, index + 1) });

  const onNext = async () => {
    const step = STEPS[index];
    const errs = step.validate(draft);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const patch = step.toPatch(draft);
    // On the last step, saving also finishes onboarding (the guard then opens the app).
    if (await save({ ...patch, ...progressPatch(index === LAST) })) {
      setDraft((d) => ({ ...d, ...patch }));
      if (index < LAST) goTo(index + 1);
    }
  };

  const onSkip = async () => {
    const step = STEPS[index];
    // Discard unsaved edits for this step's fields.
    const fields = Object.keys(step.toPatch(draft)) as (keyof SkierProfile)[];
    setDraft((d) => {
      const reverted = { ...d };
      for (const f of fields) (reverted as Record<string, unknown>)[f] = saved[f];
      return reverted;
    });
    if (await save(progressPatch(index === LAST)) && index < LAST) goTo(index + 1);
  };

  const step = STEPS[index];
  const StepComponent = step.Component;
  return (
    <Modal
      key={step.id}
      title={STEP_TITLES[step.id]}
      onClose={onSkip}
      dismissible={!step.required}
      header={<TrailProgress step={index + 1} total={STEP_COUNT} />}
      footer={
        <>
          {index > 0 ? <Button variant="secondary" onClick={() => goTo(index - 1)}>Back</Button> : <span />}
          <div className={styles.right}>
            {!step.required && <Button variant="link" onClick={onSkip} disabled={busy}>Skip</Button>}
            <Button onClick={onNext} loading={busy}>{index === LAST ? 'Hit the slopes' : 'Next'}</Button>
          </div>
        </>
      }
    >
      <p className={styles.intro}>{STEP_INTROS[step.id]}</p>
      {formError && <p role="alert" className={styles.alert}>{formError}</p>}
      <StepComponent draft={draft} update={(patch) => setDraft((d) => ({ ...d, ...patch }))} errors={errors} />
    </Modal>
  );
}
