import type { PriceRecord, Product, Store } from '../types';
import { effectiveTaxIncludedPrice } from './tax';

/**
 * 「みんなの価格」共有（SupabaseのREST APIに直接つなぐ簡易実装）。
 *
 * 接続先は下の2つにプロジェクトの値を入れると有効になる。
 * anon key は公開前提のキーで、読み書きの範囲はSupabase側のRLSポリシーで制限する。
 */
export const SUPABASE_URL = 'https://ucvcyjcneraiatuvpkkk.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVjdmN5amNuZXJhaWF0dXZwa2trIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTY3ODQsImV4cCI6MjExMTk3Mjc4NH0.PyQySuWLhDJXkAyw_OguuQTP3NYQQ_oZSkBi8B8rd1M';

export function isSharedConfigured(): boolean {
  return SUPABASE_URL.trim() !== '' && SUPABASE_ANON_KEY.trim() !== '';
}

export interface SharedSettings {
  enabled: boolean;
  nickname: string;
}

const SHARED_SETTINGS_KEY = 'smart-shopping:sharedSettings';

export function loadSharedSettings(): SharedSettings {
  try {
    const raw = window.localStorage.getItem(SHARED_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SharedSettings>;
      return { enabled: parsed.enabled === true, nickname: typeof parsed.nickname === 'string' ? parsed.nickname : '' };
    }
  } catch {
    // ignore
  }
  return { enabled: false, nickname: '' };
}

export function saveSharedSettings(settings: SharedSettings): void {
  try {
    window.localStorage.setItem(SHARED_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export interface SharedPriceRow {
  jan_code: string;
  product_name: string;
  store_display_name: string;
  tax_included_price: number;
  confirmed_date: string;
  contributor: string;
}

export interface SharedPrice extends SharedPriceRow {
  id: string;
  created_at: string;
}

/** 価格記録を共有用の行に変換する（純粋関数・テスト対象） */
export function buildSharedRow(
  record: PriceRecord,
  product: Product,
  store: Store | undefined,
  nickname: string,
): SharedPriceRow {
  return {
    jan_code: product.janCode ?? '',
    product_name: product.name,
    store_display_name: store?.displayName ?? '不明な店舗',
    tax_included_price: effectiveTaxIncludedPrice(record),
    confirmed_date: record.confirmedDate,
    contributor: nickname.trim(),
  };
}

function headers(): Record<string, string> {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
  };
}

/** 共有ノートへ価格を書く。未接続・失敗時は false（本体の保存は妨げない） */
export async function postSharedPrice(row: SharedPriceRow): Promise<boolean> {
  if (!isSharedConfigured()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/shared_prices`, {
      method: 'POST',
      headers: { ...headers(), Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 共有ノートから最近の価格を取る。未接続・失敗時は空配列 */
export async function fetchSharedPrices(limit = 300): Promise<SharedPrice[]> {
  if (!isSharedConfigured()) return [];
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/shared_prices?select=*&order=created_at.desc&limit=${limit}`,
      { headers: headers() },
    );
    if (!res.ok) return [];
    return (await res.json()) as SharedPrice[];
  } catch {
    return [];
  }
}

/** その商品（JANまたは商品名）に一致する共有価格だけに絞る */
export function sharedPricesForProduct(shared: SharedPrice[], product: Product): SharedPrice[] {
  return shared.filter((row) => {
    if (product.janCode && row.jan_code) return row.jan_code === product.janCode;
    return row.product_name === product.name;
  });
}
