import { useCallback, useEffect, useState } from 'react';
import type { BadgeInfo, Gift, MonetizationSettings } from '../types';
import { adminStore } from './store';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { applyPlatformSettings } from '../services/platformSettings';
import { fetchAdminSettings, saveAdminSettings } from '../services/supabaseAdminData';

type Snapshot = { monetization: MonetizationSettings; gifts: Gift[]; badges: BadgeInfo[] };

function snapshot(): Snapshot {
  return {
    monetization: adminStore.getMonetizationSettings(),
    gifts: adminStore.getGifts(),
    badges: adminStore.getBadges(),
  };
}

/**
 * Platform prices, gifts and badges for admin pages.
 * With Supabase they load from and save to `platform_settings` through the admin-data
 * function, so changes reach every user. Without it they stay in this browser (demo mode).
 */
export function useAdminSettings() {
  const cloud = isSupabaseConfigured();
  const [state, setState] = useState<Snapshot>(snapshot);
  const [loading, setLoading] = useState(cloud);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!cloud) return;
    let alive = true;
    void (async () => {
      const r = await fetchAdminSettings();
      if (!alive) return;
      if ('error' in r) setError(r.error);
      else {
        applyPlatformSettings(r.data);
        setState(snapshot());
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [cloud]);

  const save = useCallback(
    async (patch: Partial<Snapshot>): Promise<boolean> => {
      setError(null);
      if (!cloud) {
        if (patch.monetization) adminStore.setMonetizationSettings(patch.monetization);
        if (patch.gifts) adminStore.setGifts(patch.gifts);
        if (patch.badges) adminStore.setBadges(patch.badges);
        setState(snapshot());
        return true;
      }
      const r = await saveAdminSettings(patch);
      if ('error' in r) {
        setError(r.error);
        return false;
      }
      applyPlatformSettings(r.data);
      // Saved catalogs replace the cache even when empty, so a deleted gift stays deleted here.
      if (patch.gifts && Array.isArray(r.data.gifts)) adminStore.setGifts(r.data.gifts);
      if (patch.badges && Array.isArray(r.data.badges)) adminStore.setBadges(r.data.badges);
      setState(snapshot());
      return true;
    },
    [cloud]
  );

  return { ...state, loading, error, save, cloud };
}
