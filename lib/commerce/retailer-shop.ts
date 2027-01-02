import 'server-only';

import { getSupabaseAdmin } from '@/lib/auth';
import { DEFAULT_COLOR, type ShopLook, type ShopPhoto } from './shop-look';

const table = () => {
  const client = getSupabaseAdmin();
  if (!client) throw new Error('Supabase is not configured.');
  return client.from('retailer_shops');
};
type Row = { name: string; about: string; color: string; logo_version: string | null; cover_version: string | null };

/** Never fails: a shop must still open and sell when its look cannot be read, or before 006_retailer_shops.sql has run. */
export async function getShopLook(retailer: { id: string; name: string }): Promise<ShopLook> {
  const standard = { name: retailer.name, about: '', color: DEFAULT_COLOR, logo: null, cover: null };
  try {
    const { data, error } = await table().select('name,about,color,logo_version,cover_version').eq('retailer_id', retailer.id).maybeSingle();
    if (error) throw new Error(error.code);
    const row = data as Row | null;
    const photo = (version: string | null) => version && `/api/shop/brand/${retailer.id}/${version}`;
    return row ? { name: row.name, about: row.about, color: row.color, logo: photo(row.logo_version), cover: photo(row.cover_version) } : standard;
  } catch (error) {
    console.warn('A retailer shop uses the standard look.', error instanceof Error ? error.message : 'unknown');
    return standard;
  }
}

/** A photo left out is kept; null removes it. */
export async function saveShopLook(retailerId: string, look: { name: string; about: string; color: string } & Partial<Record<ShopPhoto, string | null>>) {
  const { error } = await table().upsert({ retailer_id: retailerId, ...look, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.code);
}

export async function readShopPhoto(retailerId: string, version: string): Promise<string | null> {
  const { data, error } = await table().select('logo,cover,logo_version').eq('retailer_id', retailerId).or(`logo_version.eq.${version},cover_version.eq.${version}`).maybeSingle();
  if (error) throw new Error(error.code);
  const row = data as { logo: string | null; cover: string | null; logo_version: string | null } | null;
  return row && (row.logo_version === version ? row.logo : row.cover);
}
