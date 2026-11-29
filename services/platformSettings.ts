import type { BadgeInfo, Gift, MonetizationSettings } from '../types';
import { adminStore } from '../admin/store';
import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { devError } from '../lib/devLog';
import { trackFailure } from './monitoring';

export type PlatformSettingsPayload = {
  monetization?: Partial<MonetizationSettings> | null;
  gifts?: Gift[] | null;
  badges?: BadgeInfo[] | null;
};

/** Copy server settings into the local cache that `data.ts` reads. Empty catalogs keep the built-in defaults. */
export function applyPlatformSettings(row: PlatformSettingsPayload | null | undefined): void {
  if (!row) return;
  const m = row.monetization;
  if (m && typeof m === 'object' && Object.keys(m).length > 0) {
    adminStore.setMonetizationSettings({ ...adminStore.getMonetizationSettings(), ...m });
  }
  if (Array.isArray(row.gifts) && row.gifts.length > 0) adminStore.setGifts(row.gifts);
  if (Array.isArray(row.badges) && row.badges.length > 0) adminStore.setBadges(row.badges);
}

/** Load prices, gifts and badges set in the admin panel (platform_settings, id = 1). */
export async function loadPlatformSettings(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const { data, error } = await getSupabase()
    .from('platform_settings')
    .select('monetization, gifts, badges')
    .eq('id', 1)
    .maybeSingle();
  if (error) {
    devError('loadPlatformSettings', error);
    trackFailure('rpc', 'load_platform_settings', error);
    return false;
  }
  applyPlatformSettings(data as PlatformSettingsPayload | null);
  return true;
}
