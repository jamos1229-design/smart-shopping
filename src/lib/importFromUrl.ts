import type { Category, PriceRecord, Product, ShoppingList, ShoppingListItem, Store } from '../types';
import {
  categoriesRepo,
  priceRecordsRepo,
  productsRepo,
  shoppingListItemsRepo,
  shoppingListsRepo,
  storesRepo,
} from '../repositories/repos';
import { generateId, todayISODate } from './id';

/**
 * リンクで取り込む（?import=<base64url(JSON)>）
 *
 * Museが買い物リスト・レシート内容をリンクに詰めて送り、
 * 日下さんがタップするだけで商品・店舗・価格・買い物リストへ入る仕組み。
 * バーコードは不要。価格は税抜（レシートの表示価格）。
 */

export interface ImportItem {
  name: string;
  /** 税抜価格。null・未指定なら価格記録は作らない */
  price?: number | null;
  store?: string | null;
  /** 8 または 10 */
  taxRate?: number | null;
}

export interface ImportPayload {
  listName?: string;
  items: ImportItem[];
}

export interface ImportResult {
  addedItems: number;
  newProducts: number;
  newStores: number;
  newPriceRecords: number;
  listName: string;
  /** 取り込んだ商品の一覧（名前と税込価格。価格なしは null） */
  items: { name: string; taxIncludedPrice: number | null; store: string | null }[];
  /** 価格が付いた商品の税込合計 */
  totalTaxIncluded: number;
}

/** base64url文字列をUTF-8 JSONとして復号する。失敗時はnull */
export function decodeImportParam(param: string): ImportPayload | null {
  try {
    const base64 = param.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as ImportPayload;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 貼り付けられた文字列から import パラメータを取り出す（純粋関数・テスト対象）。
 * 取り込みリンク全体（URL）、?import=...、import=...、パラメータだけ、のどれでも受け付ける。
 * 取り出せなければ null。
 */
export function extractImportParam(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(?:^|[?&#\s])import=([A-Za-z0-9\-_]+={0,2})/);
  if (match) return match[1];
  if (/^[A-Za-z0-9\-_]+={0,2}$/.test(trimmed)) return trimmed;
  return null;
}

export interface ExistingData {
  stores: Store[];
  categories: Category[];
  products: Product[];
  shoppingLists: ShoppingList[];
  shoppingListItems: ShoppingListItem[];
}

export interface ImportPlan {
  newStores: Store[];
  newCategories: Category[];
  newProducts: Product[];
  newPriceRecords: PriceRecord[];
  newList: ShoppingList | null;
  newListItems: ShoppingListItem[];
  result: ImportResult;
}

/** 既存データと照合して、追加すべきエンティティを組み立てる（純粋関数・テスト対象） */
export function planImport(payload: ImportPayload, existing: ExistingData, today: string): ImportPlan {
  const stores = [...existing.stores];
  const categories = [...existing.categories];
  const products = [...existing.products];
  const newStores: Store[] = [];
  const newCategories: Category[] = [];
  const newProducts: Product[] = [];
  const newPriceRecords: PriceRecord[] = [];

  const resolveStore = (storeName: string): Store => {
    const found = stores.find((s) => s.displayName === storeName);
    if (found) return found;
    const store: Store = {
      storeId: generateId(),
      chainId: '',
      chainName: storeName,
      branchName: '',
      displayName: storeName,
      storeType: 'other',
      address: '',
      postalCode: '',
      lat: null,
      lng: null,
      phone: '',
      businessHours: '',
      hasParking: false,
      isFavorite: false,
      memo: '',
    };
    stores.push(store);
    newStores.push(store);
    return store;
  };

  const resolveCategoryId = (): string => {
    if (categories.length > 0) return categories[0].categoryId;
    const category: Category = { categoryId: generateId(), name: 'その他', memo: '' };
    categories.push(category);
    newCategories.push(category);
    return category.categoryId;
  };

  const resolveProduct = (item: ImportItem): Product => {
    const found = products.find((p) => p.name === item.name);
    if (found) return found;
    const product: Product = {
      productId: generateId(),
      categoryId: resolveCategoryId(),
      name: item.name,
      manufacturer: '',
      brand: '',
      volume: null,
      volumeUnit: 'ml',
      quantity: null,
      spec: '',
      comparisonUnit: 'per100ml',
      janCode: '',
      taxCategoryId: item.taxRate === 8 ? 'tc-reduced' : 'tc-standard',
      memo: '',
      autoFilledFrom: null,
    };
    products.push(product);
    newProducts.push(product);
    return product;
  };

  const validItems = payload.items.filter((i) => i && typeof i.name === 'string' && i.name.trim() !== '');

  const resolved = validItems.map((item) => {
    const product = resolveProduct(item);
    const store = item.store ? resolveStore(item.store) : null;
    if (item.price != null && store) {
      const rate = item.taxRate === 8 ? 0.08 : 0.1;
      const taxIncludedPrice = Math.round(item.price * (1 + rate));
      newPriceRecords.push({
        priceRecordId: generateId(),
        productId: product.productId,
        storeId: store.storeId,
        inputPrice: item.price,
        inputPriceType: 'tax_excluded',
        taxExcludedPrice: item.price,
        taxAmount: taxIncludedPrice - item.price,
        taxIncludedPrice,
        appliedTaxRate: rate,
        taxCategoryId: item.taxRate === 8 ? 'tc-reduced' : 'tc-standard',
        actualTaxIncludedPrice: null,
        priceKind: 'calculated',
        confirmedDate: today,
        priceType: 'regular',
        saleStartDate: null,
        saleEndDate: null,
        memo: 'リンク取り込み',
        createdAt: new Date().toISOString(),
      });
    }
    const rate = item.taxRate === 8 ? 0.08 : 0.1;
    return {
      product,
      name: item.name,
      taxIncludedPrice: item.price != null && store ? Math.round(item.price * (1 + rate)) : null,
      store: item.store ?? null,
    };
  });

  // 今日の日付のリストがあれば再利用、なければ新規作成
  let list = existing.shoppingLists.find((l) => l.date === today) ?? null;
  let newList: ShoppingList | null = null;
  if (!list) {
    list = {
      shoppingListId: generateId(),
      name: payload.listName?.trim() || '買い物リスト',
      date: today,
      memo: '',
      createdAt: new Date().toISOString(),
    };
    newList = list;
  }

  const existingItemProductIds = new Set(
    existing.shoppingListItems
      .filter((i) => i.shoppingListId === list!.shoppingListId && !i.isPurchased && i.productId)
      .map((i) => i.productId as string),
  );
  const newListItems: ShoppingListItem[] = [];
  for (const { product } of resolved) {
    if (existingItemProductIds.has(product.productId)) continue;
    existingItemProductIds.add(product.productId);
    newListItems.push({
      shoppingListItemId: generateId(),
      shoppingListId: list.shoppingListId,
      selectionType: 'product',
      productId: product.productId,
      categoryId: null,
      quantity: 1,
      minVolume: null,
      desiredSpec: '',
      memo: '',
      isPurchased: false,
    });
  }

  return {
    newStores,
    newCategories,
    newProducts,
    newPriceRecords,
    newList,
    newListItems,
    result: {
      addedItems: newListItems.length,
      newProducts: newProducts.length,
      newStores: newStores.length,
      newPriceRecords: newPriceRecords.length,
      listName: list.name,
      items: resolved.map(({ name, taxIncludedPrice, store }) => ({ name, taxIncludedPrice, store })),
      totalTaxIncluded: resolved.reduce((sum, i) => sum + (i.taxIncludedPrice ?? 0), 0),
    },
  };
}

function applyImportPlan(plan: ImportPlan): ImportResult {
  plan.newStores.forEach((s) => storesRepo.upsert(s));
  plan.newCategories.forEach((c) => categoriesRepo.upsert(c));
  plan.newProducts.forEach((p) => productsRepo.upsert(p));
  plan.newPriceRecords.forEach((r) => priceRecordsRepo.upsert(r));
  if (plan.newList) shoppingListsRepo.upsert(plan.newList);
  plan.newListItems.forEach((i) => shoppingListItemsRepo.upsert(i));
  return plan.result;
}

function importPayload(payload: ImportPayload): ImportResult {
  const plan = planImport(
    payload,
    {
      stores: storesRepo.list(),
      categories: categoriesRepo.list(),
      products: productsRepo.list(),
      shoppingLists: shoppingListsRepo.list(),
      shoppingListItems: shoppingListItemsRepo.list(),
    },
    todayISODate(),
  );
  return applyImportPlan(plan);
}

/**
 * 貼り付けられたリンク（またはパラメータだけ）から取り込む。
 * iOSではホーム画面PWAとSafariで保存場所が分かれるため、
 * リンクをタップする代わりにアプリの中で貼り付けて取り込むための入口。
 * 読み取れなければ null。
 */
export function importFromText(text: string): ImportResult | null {
  const param = extractImportParam(text);
  if (!param) return null;
  const payload = decodeImportParam(param);
  if (!payload || payload.items.length === 0) return null;
  return importPayload(payload);
}

/**
 * URLの ?import= を読み取り、取り込んでパラメータを消す。
 * 取り込みが無ければ null。AppDataProvider の初期化前に呼ぶこと
 * （state の初期値が取り込み後のデータを拾う）。
 */
export function importFromUrl(): ImportResult | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const param = params.get('import');
  if (!param) return null;

  // 二重取り込み防止：先にURLから消す
  params.delete('import');
  const query = params.toString();
  window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);

  const payload = decodeImportParam(param);
  if (!payload) return null;
  return importPayload(payload);
}
