import {
  chainsRepo,
  storesRepo,
  categoriesRepo,
  productsRepo,
  taxCategoriesRepo,
  taxRatesRepo,
  priceRecordsRepo,
  shoppingListsRepo,
  shoppingListItemsRepo,
  favoriteProductsRepo,
  userSettingsRepo,
  defaultUserSettings,
} from '../repositories/repos';
import type { UserSettings } from '../types';

export interface BackupFile {
  app: 'smart-shopping';
  version: 1;
  exportedAt: string;
  data: {
    chains: unknown[];
    stores: unknown[];
    categories: unknown[];
    products: unknown[];
    taxCategories: unknown[];
    taxRates: unknown[];
    priceRecords: unknown[];
    shoppingLists: unknown[];
    shoppingListItems: unknown[];
    favoriteProducts: unknown[];
    userSettings: UserSettings;
  };
}

/** 全データを1つのJSON文字列にまとめる（機種変更・引き継ぎ用） */
export function buildBackupJson(): string {
  const backup: BackupFile = {
    app: 'smart-shopping',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      chains: chainsRepo.list(),
      stores: storesRepo.list(),
      categories: categoriesRepo.list(),
      products: productsRepo.list(),
      taxCategories: taxCategoriesRepo.list(),
      taxRates: taxRatesRepo.list(),
      priceRecords: priceRecordsRepo.list(),
      shoppingLists: shoppingListsRepo.list(),
      shoppingListItems: shoppingListItemsRepo.list(),
      favoriteProducts: favoriteProductsRepo.list(),
      userSettings: userSettingsRepo.get(),
    },
  };
  return JSON.stringify(backup, null, 2);
}

const ARRAY_KEYS = [
  'chains',
  'stores',
  'categories',
  'products',
  'taxCategories',
  'taxRates',
  'priceRecords',
  'shoppingLists',
  'shoppingListItems',
  'favoriteProducts',
] as const;

/**
 * 書き出したJSONを読み込んで現在のデータと置き換える。
 * 形式が違う場合は例外を投げる（呼び出し側でエラーを表示する）。
 */
export function restoreBackupJson(json: string): void {
  const parsed = JSON.parse(json) as Partial<BackupFile>;
  if (parsed.app !== 'smart-shopping' || !parsed.data) {
    throw new Error('このアプリの書き出しファイルではありません');
  }
  const data = parsed.data as Record<string, unknown>;
  for (const key of ARRAY_KEYS) {
    if (!Array.isArray(data[key])) {
      throw new Error(`ファイルの内容が壊れています（${key}）`);
    }
  }
  if (typeof data.userSettings !== 'object' || data.userSettings === null) {
    throw new Error('ファイルの内容が壊れています（userSettings）');
  }

  chainsRepo.replaceAll(data.chains as never[]);
  storesRepo.replaceAll(data.stores as never[]);
  categoriesRepo.replaceAll(data.categories as never[]);
  productsRepo.replaceAll(data.products as never[]);
  taxCategoriesRepo.replaceAll(data.taxCategories as never[]);
  taxRatesRepo.replaceAll(data.taxRates as never[]);
  priceRecordsRepo.replaceAll(data.priceRecords as never[]);
  shoppingListsRepo.replaceAll(data.shoppingLists as never[]);
  shoppingListItemsRepo.replaceAll(data.shoppingListItems as never[]);
  favoriteProductsRepo.replaceAll(data.favoriteProducts as never[]);
  userSettingsRepo.save({ ...defaultUserSettings, ...(data.userSettings as UserSettings) });
}
