import type { Category, Chain, ComparisonUnit, PriceRecord, Product, ShoppingList, ShoppingListItem, Store } from '../types';
import {
  categoriesRepo,
  chainsRepo,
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
  storeAddress?: string | null;
  storePostalCode?: string | null;
  storePhone?: string | null;
  storeType?: string | null;
  storeLat?: number | null;
  storeLng?: number | null;
  /** 8 または 10 */
  taxRate?: number | null;
  /** カテゴリー名。指定があれば商品名からの推定より優先する */
  category?: string | null;
}

/** 商品名からカテゴリーと比較単位を推定する（純粋関数・テスト対象） */
export function guessCategory(name: string): { category: string; comparisonUnit: ComparisonUnit; volumeUnit: string } {
  const n = name;
  const rules: [RegExp, string, ComparisonUnit, string][] = [
    [/ジョイ|洗剤|柔軟剤|シャンプー|リンス|石鹸|石けん|歯磨|ティッシュ|トイレット|キッチンペーパー|ゴミ袋|ラップ|アルミホイル/, '洗剤・日用品', 'per1piece', '個'],
    [/イブ|バファリン|ロキソニン|風邪薬|胃薬|目薬|湿布|絆創膏|マスク/, '薬', 'per1piece', '個'],
    [/玉子|卵|たまご/, '卵', 'per1piece', '個'],
    [/キャノーラ|オリーブオイル|サラダ油|ごま油|調理油|食用油/, '調味料・油', 'per100ml', 'ml'],
    [/だし|出汁|醤油|味噌|みそ|砂糖|塩|酢|みりん|料理酒|ケチャップ|マヨネーズ(?!カツ)|ソース|ドレッシング|コンソメ|鶏ガラ|片栗粉|小麦粉|パン粉/, '調味料・油', 'per100g', 'g'],
    [/アクエリアス|カルピス|ポカリスエット|お茶|緑茶|麦茶|コーヒー|カフェラテ|ラテ|RAINIER|紅茶|ジュース|コーラ|サイダー|牛乳|豆乳|飲料|水$|ミネラルウォーター/i, '飲料', 'per100ml', 'ml'],
    [/プリン|ゼリー|ヨーグルト|アイス|ケーキ|チョコ|クッキー|ビスケット|キャンディ|グミ|お菓子|スナック|ポテトチップス|ポテチ|シスコーン|シリアル|グラノーラ/, 'デザート・お菓子', 'per100g', 'g'],
    [/チキン|唐揚げ|からあげ|カツ|コロッケ|ミートボール|ハンバーグ|蒲鉾|かまぼこ|ちくわ|ウインナー|ウィンナー|ソーセージ|ハム|ベーコン|餃子|シュウマイ|焼売|惣菜|弁当|おにぎり|サンドイッチ/, '惣菜', 'per100g', 'g'],
    [/餅|もち|米|ご飯|ごはん|パン|麺|うどん|そば|ラーメン|パスタ|スパゲッティ/, '餅・米・麺', 'per100g', 'g'],
    [/ナメコ|なめこ|しめじ|えのき|しいたけ|椎茸|まいたけ|エリンギ|ハナショウブ|野菜|キャベツ|白菜|レタス|トマト|きゅうり|なす|茄子|ピーマン|玉ねぎ|たまねぎ|じゃがいも|にんじん|大根|ほうれん草|小松菜|ブロッコリー|もやし|ねぎ|長ねぎ|にんにく|しょうが|生姜/, '野菜', 'per100g', 'g'],
    [/りんご|みかん|バナナ|いちご|ぶどう|もも|梨|柿|メロン|すいか|キウイ|レモン|果物|フルーツ/, '果物', 'per100g', 'g'],
    [/牛肉|豚肉|鶏肉|ひき肉|挽肉|肉/, '肉', 'per100g', 'g'],
    [/魚|鮭|さけ|まぐろ|マグロ|刺身|えび|エビ|いか|イカ|たこ|タコ|貝|しらす/, '魚・海鮮', 'per100g', 'g'],
    [/チーズ|バター|マーガリン|生クリーム|乳製品/, '乳製品', 'per100g', 'g'],
    [/豆腐|納豆|油揚げ|厚揚げ/, '豆腐・大豆製品', 'per100g', 'g'],
  ];
  for (const [re, category, comparisonUnit, volumeUnit] of rules) {
    if (re.test(n)) return { category, comparisonUnit, volumeUnit };
  }
  return { category: 'その他', comparisonUnit: 'per1piece', volumeUnit: '個' };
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
  chains?: Chain[];
  stores: Store[];
  categories: Category[];
  products: Product[];
  shoppingLists: ShoppingList[];
  shoppingListItems: ShoppingListItem[];
}

export interface ImportPlan {
  newChains: Chain[];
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
  const chains = [...(existing.chains ?? [])];
  const newChains: Chain[] = [];
  const stores = [...existing.stores];
  const categories = [...existing.categories];
  const products = [...existing.products];
  const newStores: Store[] = [];
  const newCategories: Category[] = [];
  const newProducts: Product[] = [];
  const newPriceRecords: PriceRecord[] = [];

  const resolveStore = (storeName: string, item?: ImportItem): Store => {
    const found = stores.find((s) => s.displayName === storeName);
    if (found) {
      const filled: Store = {
        ...found,
        address: found.address || item?.storeAddress || '',
        postalCode: found.postalCode || item?.storePostalCode || '',
        phone: found.phone || item?.storePhone || '',
        storeType: (found.storeType === 'other' && item?.storeType ? item.storeType : found.storeType) as Store['storeType'],
        lat: found.lat ?? item?.storeLat ?? null,
        lng: found.lng ?? item?.storeLng ?? null,
      };
      if (JSON.stringify(filled) !== JSON.stringify(found)) {
        const idx = stores.indexOf(found);
        stores[idx] = filled;
        newStores.push(filled);
        return filled;
      }
      return found;
    }
    let chain = chains.find((c) => c.name === storeName);
    if (!chain) {
      chain = { chainId: generateId(), name: storeName, memo: '' };
      chains.push(chain);
      newChains.push(chain);
    }
    const store: Store = {
      storeId: generateId(),
      chainId: chain.chainId,
      chainName: storeName,
      branchName: '',
      displayName: storeName,
      storeType: (item?.storeType || 'other') as Store['storeType'],
      address: item?.storeAddress || '',
      postalCode: item?.storePostalCode || '',
      lat: item?.storeLat ?? null,
      lng: item?.storeLng ?? null,
      phone: item?.storePhone || '',
      businessHours: '',
      hasParking: false,
      isFavorite: false,
      memo: '',
    };
    stores.push(store);
    newStores.push(store);
    return store;
  };

  const resolveCategoryId = (categoryName: string): string => {
    const found = categories.find((c) => c.name === categoryName);
    if (found) return found.categoryId;
    const category: Category = { categoryId: generateId(), name: categoryName, memo: '' };
    categories.push(category);
    newCategories.push(category);
    return category.categoryId;
  };

  const resolveProduct = (item: ImportItem): Product => {
    const found = products.find((p) => p.name === item.name);
    if (found) return found;
    const guessed = guessCategory(item.name);
    const product: Product = {
      productId: generateId(),
      categoryId: resolveCategoryId(item.category?.trim() || guessed.category),
      name: item.name,
      manufacturer: '',
      brand: '',
      volume: null,
      volumeUnit: guessed.volumeUnit,
      quantity: null,
      spec: '',
      comparisonUnit: guessed.comparisonUnit,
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
    const store = item.store ? resolveStore(item.store, item) : null;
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
    newChains,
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
  plan.newChains.forEach((c) => chainsRepo.upsert(c));
  plan.newStores.forEach((s) => storesRepo.upsert(s));
  plan.newCategories.forEach((c) => categoriesRepo.upsert(c));
  plan.newProducts.forEach((p) => productsRepo.upsert(p));
  plan.newPriceRecords.forEach((r) => priceRecordsRepo.upsert(r));
  if (plan.newList) shoppingListsRepo.upsert(plan.newList);
  plan.newListItems.forEach((i) => shoppingListItemsRepo.upsert(i));
  return plan.result;
}

export function repairOrphanStores(): void {
  // 同名チェーンを1つにまとめ、店舗の所属を寄せる
  const chains = chainsRepo.list();
  const chainByName = new Map<string, Chain>();
  const chainRemap = new Map<string, string>();
  for (const chain of chains) {
    const kept = chainByName.get(chain.name);
    if (kept) {
      chainRemap.set(chain.chainId, kept.chainId);
      chainsRepo.remove(chain.chainId);
    } else {
      chainByName.set(chain.name, chain);
    }
  }
  let stores = storesRepo.list().map((store) => {
    const chainId = chainRemap.get(store.chainId) ?? store.chainId;
    return chainId === store.chainId ? store : { ...store, chainId };
  });
  // チェーン未所属の店舗にチェーンを作る
  const chainIds = new Set([...chainByName.values()].map((c) => c.chainId));
  stores = stores.map((store) => {
    if (store.chainId && chainIds.has(store.chainId)) return store;
    const name = store.chainName || store.displayName;
    let chain = chainByName.get(name);
    if (!chain) {
      chain = { chainId: generateId(), name, memo: '' };
      chainByName.set(name, chain);
      chainIds.add(chain.chainId);
      chainsRepo.upsert(chain);
    }
    return { ...store, chainId: chain.chainId, chainName: name };
  });
  // 同名店舗を1つにまとめ、価格記録の参照を寄せる
  const storeByName = new Map<string, Store>();
  const storeRemap = new Map<string, string>();
  for (const store of stores) {
    const key = store.displayName.replace(/店$/, '');
    const kept = storeByName.get(key);
    if (!kept) {
      storeByName.set(key, store);
      continue;
    }
    const merged: Store = {
      ...kept,
      address: kept.address || store.address,
      postalCode: kept.postalCode || store.postalCode,
      phone: kept.phone || store.phone,
      lat: kept.lat ?? store.lat,
      lng: kept.lng ?? store.lng,
      branchName: kept.branchName || store.branchName,
    };
    storeByName.set(store.displayName.replace(/店$/, ''), merged.address ? merged : { ...merged, displayName: kept.displayName });
    storeRemap.set(store.storeId, kept.storeId);
  }
  for (const record of priceRecordsRepo.list()) {
    const storeId = storeRemap.get(record.storeId);
    if (storeId) priceRecordsRepo.upsert({ ...record, storeId });
  }
  storesRepo.replaceAll([...storeByName.values()]);
}

function importPayload(payload: ImportPayload): ImportResult {
  repairOrphanStores();
  const plan = planImport(
    payload,
    {
      chains: chainsRepo.list(),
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
 * 推定カテゴリーと「同じ意味」とみなす既存カテゴリー名。
 * ユーザーが手で付けた別名（飲み物・お菓子など）を上書きしないため。
 */
const CATEGORY_ALIASES: Record<string, string[]> = {
  '飲料': ['飲料', '飲み物', 'ドリンク', '飲物'],
  'デザート・お菓子': ['デザート・お菓子', 'デザート', 'お菓子', 'スイーツ', '菓子', '朝食'],
  '卵': ['卵', 'たまご', '玉子'],
  '洗剤・日用品': ['洗剤・日用品', '洗剤', '日用品'],
  '調味料・油': ['調味料・油', '調味料', '油'],
  '餅・米・麺': ['餅・米・麺', '米・麺', '主食'],
  '魚・海鮮': ['魚・海鮮', '魚', '海鮮', '鮮魚'],
  '豆腐・大豆製品': ['豆腐・大豆製品', '豆腐', '大豆製品'],
};

export interface CategoryRepairPlan {
  newCategories: Category[];
  updatedProducts: Product[];
}

/**
 * 全商品について、推定カテゴリーが今のカテゴリーと明らかに違う場合だけ直す計画を立てる
 * （純粋関数・テスト対象）。
 * - 推定が「その他」の商品は触らない（手で付けたカテゴリーを守る）
 * - 今のカテゴリーが推定と同義（別名含む）なら触らない（比較単位も含め手設定を守る）
 * - 直す場合は比較単位と容量単位も推定に合わせる
 * 適用後にもう一度呼んでも更新が0件になる（冪等）。
 */
export function planCategoryRepairs(products: Product[], existingCategories: Category[]): CategoryRepairPlan {
  const categories = [...existingCategories];
  const newCategories: Category[] = [];
  const updatedProducts: Product[] = [];

  const resolveCategory = (guessedName: string): Category => {
    const aliases = CATEGORY_ALIASES[guessedName] ?? [guessedName];
    const found = categories.find((c) => aliases.includes(c.name));
    if (found) return found;
    const category: Category = { categoryId: generateId(), name: guessedName, memo: '' };
    categories.push(category);
    newCategories.push(category);
    return category;
  };

  for (const product of products) {
    const guessed = guessCategory(product.name);
    if (guessed.category === 'その他') continue;
    const currentName = categories.find((c) => c.categoryId === product.categoryId)?.name;
    const aliases = CATEGORY_ALIASES[guessed.category] ?? [guessed.category];
    if (currentName && aliases.includes(currentName)) continue;
    const category = resolveCategory(guessed.category);
    if (
      product.categoryId !== category.categoryId ||
      product.comparisonUnit !== guessed.comparisonUnit ||
      product.volumeUnit !== guessed.volumeUnit
    ) {
      updatedProducts.push({
        ...product,
        categoryId: category.categoryId,
        comparisonUnit: guessed.comparisonUnit,
        volumeUnit: guessed.volumeUnit,
      });
    }
  }
  return { newCategories, updatedProducts };
}

/**
 * 全商品（手登録・リンク取り込みの両方）のカテゴリーと比較単位を直す（冪等）。
 * 推定と明らかに違う場合だけ直し、推定が「その他」の商品には触らない。
 * AppDataProvider の初期化前に呼ぶこと。
 */
export function repairProductCategories(): number {
  const plan = planCategoryRepairs(productsRepo.list(), categoriesRepo.list());
  plan.newCategories.forEach((c) => categoriesRepo.upsert(c));
  plan.updatedProducts.forEach((p) => productsRepo.upsert(p));
  return plan.updatedProducts.length;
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
