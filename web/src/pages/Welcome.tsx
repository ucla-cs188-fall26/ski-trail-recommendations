import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '../components/Button';
import { useAuth } from '../context/AuthContext';
import { AuthLayout } from '../layouts/AuthLayout';
import { Brand } from './Brand';
import styles from './Auth.module.css';

export function Welcome() {
  const location = useLocation();
  const { startDemo } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const demo = async () => {
    setBusy(true);
    const res = await startDemo();
    // On success the SignedOutOnly guard opens the app.
    if (!res.ok) { setBusy(false); setError(res.error.message); }
  };
  return (
    <AuthLayout>
      <Brand />
      <h1>Find runs that fit you today.</h1>
      <div className={styles.piste} aria-hidden="true">
        <span className={styles.green} /><span className={styles.blue} /><span className={styles.black} />
      </div>
      <p className={styles.lead}>
        Tell us how you ski and what kind of day you want. We'll turn the trail map into runs and routes that match.
      </p>
      <div className={styles.stack}>
        <Link to="/signup" state={location.state} className={`${styles.linkButton} ${styles.linkPrimary}`}>Create account</Link>
        <Link to="/login" state={location.state} className={`${styles.linkButton} ${styles.linkSecondary}`}>Sign in</Link>
        <Button variant="link" onClick={demo} loading={busy}>Try the demo as Alex, an intermediate skier</Button>
      </div>
      {error && <p role="alert" className={styles.alert}>{error}</p>}
    </AuthLayout>
  );
}
