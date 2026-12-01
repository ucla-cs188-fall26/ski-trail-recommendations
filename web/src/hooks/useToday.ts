import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  createDaySession, localDateKey, toRouteAllow, toRoutePreferences, type DaySession, type SkierProfile,
} from '../models/profile';

/**
 * Today's session for one mountain, plus what it means for routing:
 * `allow` (hard ability limit from the profile) and `prefs` (soft preferences).
 */
export function useToday(mountainId: string | undefined) {
  const { profile, getDaySession, saveDaySession } = useAuth();
  const p = profile as SkierProfile;
  const [session, setSession] = useState<DaySession | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!mountainId) return;
    let cancelled = false;
    setLoaded(false);
    getDaySession(mountainId, localDateKey(new Date())).then((s) => {
      if (cancelled) return;
      setSession(s);
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [mountainId, getDaySession]);

  const update = useCallback(async (patch: Partial<DaySession>) => {
    if (!mountainId) return null;
    const next = { ...(session ?? createDaySession(p, mountainId, new Date())), ...patch };
    setSession(next);
    const res = await saveDaySession(next);
    return res.ok ? null : res.error.message;
  }, [mountainId, session, p, saveDaySession]);

  const replace = useCallback((s: DaySession) => setSession(s), []);
  const allow = useMemo(() => toRouteAllow(p.terrainComfort), [p.terrainComfort]);
  const prefs = useMemo(() => toRoutePreferences(p, session), [p, session]);
  return { session, loaded, update, replace, allow, prefs, profile: p };
}
