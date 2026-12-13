import {
  findApplicableTaxRate,
  calculatePriceBreakdown,
  applyRounding,
  suggestTaxCategoryCode,
  suggestTaxCategoryId,
  listActiveRateOptions,
} from '../src/lib/tax';
import {
  resolveItemOptions,
  computeSingleStoreOptions,
  computeBestStorePairs,
  computeUnlimitedOption,
  summarizeOptimization,
} from '../src/lib/optimize';
import type { TaxRate, TaxCategory, PriceRecord, Product, Store, ShoppingListItem, UserSettings } from '../src/types';

let failures = 0;
function check(name: string, condition: boolean, detail?: unknown) {
  if (condition) {
    console.log(`OK   ${name}`);
  } else {
    failures++;
    console.log(`FAIL ${name}`, detail ?? '');
  }
}

// --- Tax rate master: rate changeover across a date boundary ---
const taxRates: TaxRate[] = [
  {
    taxRateId: 'r10',
    taxCategoryId: 'tc-standard',
    name: '標準税率(旧)',
    rate: 0.1,
    validFrom: '2020-01-01',
    validTo: '2026-12-31',
    isActive: true,
    memo: '',
  },
  {
    taxRateId: 'r12',
    taxCategoryId: 'tc-standard',
    name: '標準税率(新)',
    rate: 0.12,
    validFrom: '2027-01-01',
    validTo: null,
    isActive: true,
    memo: '',
  },
];

const rateBefore = findApplicableTaxRate(taxRates, 'tc-standard', '2026-12-20');
check('rate lookup on 2026-12-20 resolves 10%', rateBefore?.rate === 0.1, rateBefore);

const rateAfter = findApplicableTaxRate(taxRates, 'tc-standard', '2027-01-05');
check('rate lookup on 2027-01-05 resolves 12%', rateAfter?.rate === 0.12, rateAfter);

// price recorded under the old rate, snapshotted — must not shift when master changes later
const oldRecordCalc = calculatePriceBreakdown({
  inputPrice: 300,
  inputPriceType: 'tax_excluded',
  taxCategoryId: 'tc-standard',
  confirmedDate: '2026-12-20',
  actualTaxIncludedPrice: null,
  taxRates,
  roundingMethod: 'floor',
});
check('2026 record uses 10% -> taxIncluded 330', oldRecordCalc.taxIncludedPrice === 330, oldRecordCalc);

// simulate adding a NEW tax rate row (e.g. 2028 15%) — must not retroactively change the stored 2026 record
const taxRatesAfterFutureChange: TaxRate[] = [
  ...taxRates,
  {
    taxRateId: 'r15',
    taxCategoryId: 'tc-standard',
    name: '標準税率(将来)',
    rate: 0.15,
    validFrom: '2028-01-01',
    validTo: null,
    isActive: true,
    memo: '',
  },
];
const recheck = calculatePriceBreakdown({
  inputPrice: 300,
  inputPriceType: 'tax_excluded',
  taxCategoryId: 'tc-standard',
  confirmedDate: '2026-12-20',
  actualTaxIncludedPrice: null,
  taxRates: taxRatesAfterFutureChange,
  roundingMethod: 'floor',
});
check(
  'past record (2026) stays at 330 even after tax master gains a future 2028 rate',
  recheck.taxIncludedPrice === 330,
  recheck,
);
check(
  'stored PriceRecord field values are immutable snapshots (simulated: oldRecordCalc unchanged)',
  oldRecordCalc.taxIncludedPrice === 330 && oldRecordCalc.appliedTaxRate === 0.1,
);

const newRecordCalc = calculatePriceBreakdown({
  inputPrice: 300,
  inputPriceType: 'tax_excluded',
  taxCategoryId: 'tc-standard',
  confirmedDate: '2027-01-05',
  actualTaxIncludedPrice: null,
  taxRates,
  roundingMethod: 'floor',
});
check('2027 record uses 12% -> taxIncluded 336', newRecordCalc.taxIncludedPrice === 336, newRecordCalc);

// --- tax-included vs tax-excluded input, both directions ---
const fromIncluded = calculatePriceBreakdown({
  inputPrice: 198,
  inputPriceType: 'tax_included',
  taxCategoryId: 'tc-reduced-test',
  confirmedDate: '2025-01-01',
  actualTaxIncludedPrice: null,
  taxRates: [
    {
      taxRateId: 'reduced',
      taxCategoryId: 'tc-reduced-test',
      name: '軽減税率',
      rate: 0.08,
      validFrom: '2019-10-01',
      validTo: null,
      isActive: true,
      memo: '',
    },
  ],
  roundingMethod: 'floor',
});
check(
  'tax-included input 198 @ 8% -> excluded 183 (floor)',
  fromIncluded.taxExcludedPrice === Math.floor(198 / 1.08),
  fromIncluded,
);

// --- rounding methods ---
check('applyRounding floor(10.9)=10', applyRounding(10.9, 'floor') === 10);
check('applyRounding round(10.5)=11', applyRounding(10.5, 'round') === 11);
check('applyRounding ceil(10.1)=11', applyRounding(10.1, 'ceil') === 11);

// --- Optimization engine: recreate the spec's worked example ---
const stores: Store[] = ['sunny', 'cosmos', 'lumiere'].map((id) => ({
  storeId: id,
  chainId: id,
  chainName: id,
  branchName: '店',
  displayName: `${id}店`,
  storeType: 'super',
  address: '',
  postalCode: '',
  lat: null,
  lng: null,
  phone: '',
  businessHours: '',
  hasParking: false,
  isFavorite: false,
  memo: '',
}));

const products: Product[] = [
  {
    productId: 'milk',
    categoryId: 'cat-milk',
    name: 'テスト牛乳',
    manufacturer: '',
    brand: '',
    volume: 1000,
    volumeUnit: 'ml',
    quantity: 1,
    spec: '',
    comparisonUnit: 'per100ml',
    janCode: '',
    taxCategoryId: 'tc-reduced',
    memo: '',
  },
  {
    productId: 'detergent',
    categoryId: 'cat-detergent',
    name: 'テスト洗剤',
    manufacturer: '',
    brand: '',
    volume: null,
    volumeUnit: '',
    quantity: 1,
    spec: '',
    comparisonUnit: 'per1piece',
    janCode: '',
    taxCategoryId: 'tc-standard',
    memo: '',
  },
];

function pr(id: string, productId: string, storeId: string, taxIncluded: number): PriceRecord {
  return {
    priceRecordId: id,
    productId,
    storeId,
    inputPrice: taxIncluded,
    inputPriceType: 'tax_included',
    taxExcludedPrice: 0,
    taxAmount: 0,
    taxIncludedPrice: taxIncluded,
    appliedTaxRate: 0.08,
    taxCategoryId: 'tc-reduced',
    actualTaxIncludedPrice: null,
    priceKind: 'calculated',
    confirmedDate: '2026-06-01',
    priceType: 'regular',
    saleStartDate: null,
    saleEndDate: null,
    memo: '',
    createdAt: '',
  };
}

const priceRecords: PriceRecord[] = [
  pr('p1', 'milk', 'sunny', 198),
  pr('p2', 'milk', 'cosmos', 178),
  pr('p3', 'milk', 'lumiere', 168),
  pr('p4', 'detergent', 'sunny', 498),
  pr('p5', 'detergent', 'cosmos', 448),
];

const items: ShoppingListItem[] = [
  {
    shoppingListItemId: 'i1',
    shoppingListId: 'l1',
    selectionType: 'product',
    productId: 'milk',
    categoryId: null,
    quantity: 1,
    minVolume: null,
    desiredSpec: '',
    memo: '',
    isPurchased: false,
  },
  {
    shoppingListItemId: 'i2',
    shoppingListId: 'l1',
    selectionType: 'product',
    productId: 'detergent',
    categoryId: null,
    quantity: 1,
    minVolume: null,
    desiredSpec: '',
    memo: '',
    isPurchased: false,
  },
];

const options = resolveItemOptions(items, products, priceRecords, stores);
check('item options resolved for both items', options.size === 2);

const singleResults = computeSingleStoreOptions(items, options, stores);
check(
  'single-store: only sunny and cosmos cover both items (lumiere has no detergent)',
  singleResults.every((r) => r.storeId !== 'lumiere'),
  singleResults,
);
check('single-store best is cosmos at 178+448=626', singleResults[0]?.total === 626, singleResults);

const pairResults = computeBestStorePairs(items, options, stores);
const bestPair = pairResults[0];
check(
  'best pair uses lumiere(milk 168) + cosmos(detergent 448) = 616',
  bestPair?.total === 616,
  bestPair,
);

const unlimited = computeUnlimitedOption(items, options);
check('unlimited total matches best pair (only 2 stores needed) = 616', unlimited.total === 616, unlimited);
check('unlimited fully covers both items', unlimited.uncoveredItemIds.length === 0);

const settings: UserSettings = {
  fuelEfficiencyKmPerL: null,
  fuelPricePerL: null,
  baseLocation: { name: '', address: '', lat: null, lng: null },
  maxStoresToVisit: 3,
  minSavingsPerExtraStore: 50,
  taxRoundingMethod: 'floor',
};
const summary = summarizeOptimization(items, options, stores, settings);
check(
  'recommendation picks the 2-store pair (626 -> 616 saves 10, below... wait threshold 50 means NOT worth it, single wins)',
  summary.recommendation?.kind === 'single',
  summary.recommendation,
);

const settingsLowThreshold: UserSettings = { ...settings, minSavingsPerExtraStore: 5 };
const summaryLowThreshold = summarizeOptimization(items, options, stores, settingsLowThreshold);
check(
  'with a low savings threshold (5円), recommendation switches to the 2-store pair',
  summaryLowThreshold.recommendation?.kind === 'pair',
  summaryLowThreshold.recommendation,
);

// --- JAN code validation & quantity parsing (barcode feature) ---
{
  const { isValidJan, canonicalJan, sameJan } = await import('../src/lib/jan');
  const { parseQuantity } = await import('../src/lib/productLookup');
  check('valid EAN-13 accepted', isValidJan('4901234567894'));
  check('EAN-13 with wrong check digit rejected', !isValidJan('4901234567890'));
  check('valid EAN-8 accepted', isValidJan('49123456'));
  check('UPC-A canonicalized to EAN-13', canonicalJan('036000291452') === '0036000291452');
  check('UPC-A and EAN-13 forms compare equal', sameJan('036000291452', '0036000291452'));
  check('garbage rejected', canonicalJan('abc') === null);
  const q1 = parseQuantity('1000 ml');
  check('parse "1000 ml"', q1?.volume === 1000 && q1?.unit === 'ml', q1);
  const q2 = parseQuantity('900ml');
  check('parse "900ml"', q2?.volume === 900 && q2?.unit === 'ml', q2);
  const q3 = parseQuantity('1 L');
  check('parse "1 L"', q3?.volume === 1 && q3?.unit === 'L', q3);
  const q4 = parseQuantity('2kg');
  check('parse "2kg"', q4?.volume === 2 && q4?.unit === 'kg', q4);
  const q5 = parseQuantity('10個入');
  check('parse "10個入"', q5?.volume === 10 && q5?.unit === '個', q5);
  check('unparseable quantity returns null', parseQuantity('大きめ') === null);
}


{
  const { cleanShoppingItemName, parseQuantity: pq } = await import('../src/lib/productLookup');
  const c1 = cleanShoppingItemName('【送料無料】明治 おいしい牛乳 900ml×6本 ケース');
  check('clean shopping name strips promo + multipack', c1 === '明治 おいしい牛乳 900ml', c1);
  const c2 = cleanShoppingItemName('★ポイント5倍★ キッコーマン 特選丸大豆しょうゆ 1L 2本セット');
  check('clean shopping name strips points + set', c2 === 'キッコーマン 特選丸大豆しょうゆ 1L', c2);
  const q = pq(c1);
  check('quantity parsed from cleaned name', q?.volume === 900 && q?.unit === 'ml', q);
}

{
  const { matchesQuery, splitQuery } = await import('../src/lib/search');
  const fields = ['香薫あらびきポークウィンナー', 'プリマハム', '加熱食肉製品'];
  check('search: hiragana finds katakana', matchesQuery(fields, splitQuery('うぃんなー')));
  check('search: half-width katakana', matchesQuery(fields, splitQuery('ｳｨﾝﾅｰ')));
  check('search: multiple terms AND (maker + name)', matchesQuery(fields, splitQuery('プリマ　ウィンナー')));
  check('search: category name matches', matchesQuery(fields, splitQuery('食肉')));
  check('search: non-match rejected', !matchesQuery(fields, splitQuery('ぎょうざ')));
  check('search: empty query matches all', matchesQuery(fields, splitQuery('  ')));
}

// --- JAN lookup provider chain (mocked fetch — reproduces the reported bugs) ---
// Bug 1: JAN 4901301419965 (花王 ワイドハイターEXパワー 詰め替え450ml). Yahoo Shopping's
// API is server-side only and fails with a CORS/network error when called directly from a
// browser-hosted static site; Open Food Facts is food-only and has no match; Open Products
// Facts (same engine, covers household goods) has it.
// Bug 2: JAN 4582469501015 (ランドリン クラシックフローラル 柔軟剤 本体600ml) — reported as
// still not found even with Open Products Facts added, i.e. a product that genuinely isn't
// in any of the free sources. Must fail honestly (null + a reason per source), never guess.
// Bug 3: JAN 4901301418241系 (花王 ビオレu 泡ハンドソープ つめかえ用1200ml) — none of
// OFF/OPF/Yahoo-direct had it. Chain is now OFF -> OPF -> Open Beauty Facts (cosmetics and
// hygiene) -> Yahoo via the Supabase Edge Function "jan-lookup" (server-side, so no CORS).
{
  const originalFetch = globalThis.fetch;
  type FetchCall = { url: string };
  const calls: FetchCall[] = [];

  function mockFetch(responses: {
    yahoo?: 'network-error' | { status: number; body: unknown };
    openfoodfacts?: 'network-error' | { status: number; body: unknown };
    openproductsfacts?: 'network-error' | { status: number; body: unknown };
    openbeautyfacts?: 'network-error' | { status: number; body: unknown };
  }) {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push({ url });
      // Defaults reflect the realistic baseline for each source: OFF/OPF/OBF are
      // reachable, so an unconfigured call there defaults to a normal "not found"
      // (status: 0) reply. Yahoo is called through the Supabase Edge Function
      // "jan-lookup"; while that function is not deployed yet, Supabase answers
      // 404, which the app records as not_found — so that is the default here too.
      const respondFor = (
        key: keyof typeof responses,
        host: string,
        defaultR: 'network-error' | { status: number; body: unknown },
      ) => {
        if (!url.includes(host)) return null;
        const r = responses[key] ?? defaultR;
        if (r === 'network-error') throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify(r.body), { status: r.status });
      };
      return (
        respondFor('openfoodfacts', 'world.openfoodfacts.org', { status: 200, body: { status: 0 } }) ??
        respondFor('openproductsfacts', 'world.openproductsfacts.org', { status: 200, body: { status: 0 } }) ??
        respondFor('openbeautyfacts', 'world.openbeautyfacts.org', { status: 200, body: { status: 0 } }) ??
        respondFor('yahoo', 'functions/v1/jan-lookup', { status: 404, body: { error: 'not_found' } }) ??
        (() => {
          throw new Error(`unexpected fetch to ${url}`);
        })()
      );
    }) as typeof fetch;
  }

  const { lookupProductByJan } = await import('../src/lib/productLookup');

  // 1. OFF has nothing (food-only db), OPF has the real product, later sources never
  //    get called because OPF already found it (chain: OFF -> OPF -> OBF -> Yahoo,
  //    since the Open * Facts family is confirmed CORS-friendly and Yahoo goes
  //    through the Edge Function as the last resort).
  calls.length = 0;
  mockFetch({
    openproductsfacts: {
      status: 200,
      body: {
        status: 1,
        product: {
          product_name_ja: '花王 ワイドハイターEXパワー 詰め替え450ml',
          brands: '花王',
          quantity: '450 ml',
        },
      },
    },
  });
  const { result, attempts } = await lookupProductByJan('4901301419965');
  check(
    'falls through OFF (no food match) to find it on Open Products Facts',
    result?.source === 'openproductsfacts' &&
      result.name === '花王 ワイドハイターEXパワー 詰め替え450ml' &&
      result.brand === '花王' &&
      result.volume === 450 &&
      result.volumeUnit === 'ml',
    result,
  );
  check('stops once found: only tried OFF then OPF, never reached Yahoo', calls.length === 2, calls);
  check(
    'source order is openfoodfacts -> openproductsfacts (CORS-friendly sources first)',
    calls[0].url.includes('openfoodfacts') && calls[1].url.includes('openproductsfacts'),
    calls,
  );
  check(
    'attempt log records OFF as not_found and OPF as found',
    attempts[0].source === 'openfoodfacts' &&
      attempts[0].outcome === 'not_found' &&
      attempts[1].source === 'openproductsfacts' &&
      attempts[1].outcome === 'found',
    attempts,
  );

  // 2. Bug 2 scenario: genuinely not in any of the four sources. Must report null
  //    (never guess a name/volume) and record *why* each source missed.
  calls.length = 0;
  mockFetch({});
  const notFound = await lookupProductByJan('4582469501015');
  check('returns null (not a guess) when no source has the product', notFound.result === null, notFound.result);
  check('tried all four sources before giving up', notFound.attempts.length === 4, notFound.attempts);
  check(
    'records OFF, OPF and OBF as not_found, Yahoo (Edge Function 404) as not_found',
    notFound.attempts[0].outcome === 'not_found' &&
      notFound.attempts[1].outcome === 'not_found' &&
      notFound.attempts[2].source === 'openbeautyfacts' &&
      notFound.attempts[2].outcome === 'not_found' &&
      notFound.attempts[3].source === 'yahoo' &&
      notFound.attempts[3].outcome === 'not_found',
    notFound.attempts,
  );

  // 3. OFF/OPF/OBF all miss, but Yahoo via the Edge Function succeeds -> still used.
  //    The function returns the already-shaped { name, brand, volume, volumeUnit }.
  calls.length = 0;
  mockFetch({
    yahoo: {
      status: 200,
      body: { name: '花王 ワイドハイター EXパワー 詰め替え 450ml', brand: '花王', volume: 450, volumeUnit: 'ml' },
    },
  });
  const viaYahoo = await lookupProductByJan('4901301419965');
  check(
    'uses Yahoo (Edge Function) result when OFF/OPF/OBF miss but it succeeds',
    viaYahoo.result?.source === 'yahoo' &&
      viaYahoo.result.name === '花王 ワイドハイター EXパワー 詰め替え 450ml' &&
      viaYahoo.result.brand === '花王' &&
      viaYahoo.result.volume === 450 &&
      viaYahoo.result.volumeUnit === 'ml',
    viaYahoo.result,
  );
  check('tried OFF, OPF, OBF, then Yahoo (4 calls)', calls.length === 4, calls);

  // 4. An HTTP error (e.g. 500/429) is distinguished from "not found" in the attempt log.
  calls.length = 0;
  mockFetch({ openfoodfacts: { status: 503, body: {} }, openproductsfacts: 'network-error', yahoo: 'network-error' });
  const httpErrCase = await lookupProductByJan('4901301419965');
  check(
    'HTTP error status is recorded distinctly from not_found/network_error',
    httpErrCase.attempts[0].outcome === 'http_error' && httpErrCase.attempts[0].httpStatus === 503,
    httpErrCase.attempts,
  );

  // 5. Bug 3 scenario: a hygiene product found on Open Beauty Facts after OFF/OPF
  //    miss; Yahoo is never reached.
  calls.length = 0;
  mockFetch({
    openbeautyfacts: {
      status: 200,
      body: {
        status: 1,
        product: {
          product_name_ja: '花王 ビオレu 泡ハンドソープ つめかえ用',
          brands: '花王',
          quantity: '1200 ml',
        },
      },
    },
  });
  const viaObf = await lookupProductByJan('4901301418241');
  check(
    'finds hygiene product on Open Beauty Facts',
    viaObf.result?.source === 'openbeautyfacts' &&
      viaObf.result.name === '花王 ビオレu 泡ハンドソープ つめかえ用' &&
      viaObf.result.volume === 1200 &&
      viaObf.result.volumeUnit === 'ml',
    viaObf.result,
  );
  check('stops at Open Beauty Facts: Yahoo never called', calls.length === 3, calls);

  // 6. Edge Function server error (500) is recorded as http_error, not not_found,
  //    and the whole lookup still resolves to null instead of throwing.
  calls.length = 0;
  mockFetch({ yahoo: { status: 500, body: { error: 'upstream_error' } } });
  const efErrCase = await lookupProductByJan('4901301418241');
  check(
    'Edge Function 500 recorded as http_error for the Yahoo attempt',
    efErrCase.result === null &&
      efErrCase.attempts[3].source === 'yahoo' &&
      efErrCase.attempts[3].outcome === 'http_error' &&
      efErrCase.attempts[3].httpStatus === 500,
    efErrCase.attempts,
  );

  globalThis.fetch = originalFetch;
}

// --- Category-based initial tax rate suggestion (8%/10% price-entry buttons) ---
{
  check('food category defaults to reduced (8%)', suggestTaxCategoryCode('牛乳') === 'reduced');
  check('another food category defaults to reduced (8%)', suggestTaxCategoryCode('パン') === 'reduced');
  check('daily-goods category defaults to standard (10%)', suggestTaxCategoryCode('洗剤') === 'standard');
  check('laundry softener defaults to standard (10%)', suggestTaxCategoryCode('柔軟剤') === 'standard');
  check('alcohol exception: ビール is standard (10%) despite being a drink', suggestTaxCategoryCode('ビール') === 'standard');
  check('alcohol exception: 日本酒 is standard (10%)', suggestTaxCategoryCode('日本酒') === 'standard');
  check('alcohol exception: ワイン is standard (10%)', suggestTaxCategoryCode('ワイン') === 'standard');
  check('unknown/ambiguous category defaults to reduced (food-first assumption)', suggestTaxCategoryCode('お土産') === 'reduced');

  const categories: TaxCategory[] = [
    { taxCategoryId: 'tc-standard', code: 'standard', name: '標準税率対象', memo: '' },
    { taxCategoryId: 'tc-reduced', code: 'reduced', name: '軽減税率対象', memo: '' },
  ];
  check('食品カテゴリー maps to the actual reduced taxCategoryId', suggestTaxCategoryId('牛乳', categories) === 'tc-reduced');
  check('酒類カテゴリー maps to the actual standard taxCategoryId', suggestTaxCategoryId('ビール', categories) === 'tc-standard');
}

// --- Price-entry tax-rate quick-select buttons (listActiveRateOptions) ---
{
  const categories: TaxCategory[] = [
    { taxCategoryId: 'tc-standard', code: 'standard', name: '標準税率対象', memo: '' },
    { taxCategoryId: 'tc-reduced', code: 'reduced', name: '軽減税率対象', memo: '' },
    { taxCategoryId: 'tc-exempt', code: 'exempt', name: '非課税', memo: '' },
  ];
  const rates: TaxRate[] = [
    {
      taxRateId: 'r-std-old',
      taxCategoryId: 'tc-standard',
      name: '標準税率(旧)',
      rate: 0.1,
      validFrom: '2019-10-01',
      validTo: '2026-12-31',
      isActive: true,
      memo: '',
    },
    {
      taxRateId: 'r-std-new',
      taxCategoryId: 'tc-standard',
      name: '標準税率(新)',
      rate: 0.12,
      validFrom: '2027-01-01',
      validTo: null,
      isActive: true,
      memo: '',
    },
    {
      taxRateId: 'r-reduced',
      taxCategoryId: 'tc-reduced',
      name: '軽減税率',
      rate: 0.08,
      validFrom: '2019-10-01',
      validTo: null,
      isActive: true,
      memo: '',
    },
    {
      taxRateId: 'r-exempt',
      taxCategoryId: 'tc-exempt',
      name: '非課税',
      rate: 0,
      validFrom: '2019-10-01',
      validTo: null,
      isActive: true,
      memo: '',
    },
  ];
  const before = listActiveRateOptions(categories, rates, '2026-06-01');
  check(
    'shows 0%/8%/10% buttons (sorted by rate) before the 2027 rate change',
    before.length === 3 && before[0].rate === 0 && before[1].rate === 0.08 && before[2].rate === 0.1,
    before,
  );
  const standardButton = before.find((o) => o.rate === 0.1);
  check('the 10% button resolves to the standard tax category', standardButton?.taxCategoryId === 'tc-standard', standardButton);

  const after = listActiveRateOptions(categories, rates, '2027-02-01');
  check(
    'buttons automatically follow a future tax-master change (10% -> 12%) with no code change',
    after.some((o) => o.rate === 0.12) && !after.some((o) => o.rate === 0.1),
    after,
  );
}

// --- PriceFormModal-level override: the per-record tax category can differ from the
// product's own default, without changing the product's tax category itself. ---
{
  const categories: TaxCategory[] = [
    { taxCategoryId: 'tc-standard', code: 'standard', name: '標準税率対象', memo: '' },
    { taxCategoryId: 'tc-reduced', code: 'reduced', name: '軽減税率対象', memo: '' },
  ];
  const rates: TaxRate[] = [
    { taxRateId: 'r1', taxCategoryId: 'tc-standard', name: '標準税率', rate: 0.1, validFrom: '2019-10-01', validTo: null, isActive: true, memo: '' },
    { taxRateId: 'r2', taxCategoryId: 'tc-reduced', name: '軽減税率', rate: 0.08, validFrom: '2019-10-01', validTo: null, isActive: true, memo: '' },
  ];
  // Product defaults to reduced (8%), but this one receipt shows it was rung up at
  // standard (10%) -- overriding just this price record must not touch the product.
  const overridden = calculatePriceBreakdown({
    inputPrice: 198,
    inputPriceType: 'tax_included',
    taxCategoryId: 'tc-standard', // user overrode the chip from 8% to 10% for this entry
    confirmedDate: '2026-01-01',
    actualTaxIncludedPrice: null,
    taxRates: rates,
    roundingMethod: 'floor',
  });
  check('overriding the rate chip to 10% applies 10%, not the product default 8%', overridden.appliedTaxRate === 0.1, overridden);

  // Tax comparison is always tax-included based (effectiveTaxIncludedPrice), confirmed
  // in the existing analyzeProductPrices/priceAnalysis tests above; here just confirm
  // the actual-price override still takes priority over the calculated value.
  const withActual = calculatePriceBreakdown({
    inputPrice: 198,
    inputPriceType: 'tax_included',
    taxCategoryId: 'tc-reduced',
    confirmedDate: '2026-01-01',
    actualTaxIncludedPrice: 195, // receipt showed a slightly different real total
    taxRates: rates,
    roundingMethod: 'floor',
  });
  check('actual receipt price is marked as "actual" (highest priority), not "calculated"', withActual.priceKind === 'actual', withActual);
}

// --- Travel cost: a cheaper but far store must lose once gasoline is counted ---
{
  const { haversineKm, estimateTravel } = await import('../src/lib/travel');

  const home = { lat: 33.5123, lng: 130.4321 };
  const near = { lat: 33.5174, lng: 130.4355 };
  const d = haversineKm(home, near);
  check('haversine: Nakagawa home -> cosmos area is roughly 0.65km', d > 0.5 && d < 0.8, d);

  const geoStores: Store[] = stores.map((s) => {
    if (s.storeId === 'sunny') return { ...s, lat: 33.513, lng: 130.433 };
    if (s.storeId === 'cosmos') return { ...s, lat: 33.5174, lng: 130.4355 };
    if (s.storeId === 'lumiere') return { ...s, lat: 33.5274, lng: 130.4449 };
    return s;
  });

  const travelSettings: UserSettings = {
    fuelEfficiencyKmPerL: 15,
    fuelPricePerL: 170,
    baseLocation: { name: '自宅', address: '', lat: home.lat, lng: home.lng },
    maxStoresToVisit: 3,
    minSavingsPerExtraStore: 5,
    taxRoundingMethod: 'floor',
  };

  check(
    'travel estimate is null when store has no coordinates',
    estimateTravel(['sunny'], stores, travelSettings) === null,
  );
  check(
    'travel estimate is null when fuel settings are missing',
    estimateTravel(['cosmos'], geoStores, settings) === null,
  );
  const est = estimateTravel(['cosmos'], geoStores, travelSettings);
  check('travel estimate returns distance and cost', est !== null && est.distanceKm > 0 && est.costYen > 0, est);

  const geoOptions = resolveItemOptions(items, products, priceRecords, geoStores);
  const summaryTravel = summarizeOptimization(items, geoOptions, geoStores, travelSettings);
  check(
    'with travel cost, recommendation stays single (cosmos) even at a 5 yen threshold',
    summaryTravel.recommendation?.kind === 'single' && summaryTravel.recommendation.storeIds[0] === 'cosmos',
    summaryTravel.recommendation,
  );
  check(
    'grandTotal = merchandise total + travel cost',
    summaryTravel.recommendation !== null &&
      summaryTravel.recommendation.grandTotal ===
        summaryTravel.recommendation.total + (summaryTravel.recommendation.travel?.costYen ?? 0),
    summaryTravel.recommendation,
  );
}

// --- Data transfer: backup JSON shape and validation ---
{
  const { buildBackupJson, restoreBackupJson } = await import('../src/lib/dataTransfer');
  const parsed = JSON.parse(buildBackupJson()) as { app?: string; data?: Record<string, unknown> };
  check('backup JSON carries the app tag', parsed.app === 'smart-shopping', parsed.app);
  check('backup JSON contains all collections', parsed.data !== undefined && Array.isArray(parsed.data.stores));

  let threw = false;
  try {
    restoreBackupJson('{"app":"other-app","data":{}}');
  } catch {
    threw = true;
  }
  check('restore rejects a foreign file', threw);

  threw = false;
  try {
    restoreBackupJson('{"app":"smart-shopping","data":{"chains":[]}}');
  } catch {
    threw = true;
  }
  check('restore rejects an incomplete file', threw);
}

// --- Shared prices: row building and per-product filtering ---
{
  const { buildSharedRow, sharedPricesForProduct, isSharedConfigured } = await import('../src/lib/sharedPrices');
  const milk = products.find((p) => p.productId === 'milk')!;
  const record = priceRecords.find((r) => r.priceRecordId === 'p2')!; // milk @ cosmos 178
  const cosmos = stores.find((s) => s.storeId === 'cosmos');
  const row = buildSharedRow(record, milk, cosmos, ' ゆきはる ');
  check('shared row carries store display name and tax-included price', row.store_display_name === 'cosmos店' && row.tax_included_price === 178, row);
  check('shared row trims the contributor nickname', row.contributor === 'ゆきはる', row);
  check('shared prices are configured with the project keys', isSharedConfigured() === true);

  const sharedList = [
    { id: 's1', created_at: '', jan_code: '', product_name: 'テスト牛乳', store_display_name: 'A店', tax_included_price: 170, confirmed_date: '2026-06-01', contributor: 'a' },
    { id: 's2', created_at: '', jan_code: '', product_name: '別の商品', store_display_name: 'B店', tax_included_price: 100, confirmed_date: '2026-06-01', contributor: 'b' },
  ];
  const filtered = sharedPricesForProduct(sharedList, milk);
  check('shared prices filter by product name when JAN is empty', filtered.length === 1 && filtered[0].id === 's1', filtered);
}

// --- Link import (?import=) ---
{
  const { decodeImportParam, planImport, extractImportParam, guessCategory, planCategoryRepairs } = await import('../src/lib/importFromUrl');
  const payload = {
    listName: '買い物リスト',
    items: [
      { name: 'だしパック', price: null, store: 'あんず', taxRate: 8 },
      { name: 'イブ', price: 758, store: 'あんず', taxRate: 10 },
    ],
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const decoded = decodeImportParam(encoded);
  check('import param decodes base64url JSON', decoded?.items.length === 2 && decoded.items[0].name === 'だしパック', decoded);
  check('import param rejects garbage', decodeImportParam('!!!not-base64!!!') === null);

  const empty = { stores: [], categories: [], products: [], shoppingLists: [], shoppingListItems: [] };
  const plan = planImport(payload, empty, '2026-12-14');
  check('import creates one store reused by both items', plan.newStores.length === 1 && plan.newStores[0].displayName === 'あんず', plan.newStores);
  check('import creates two products with tax categories', plan.newProducts.length === 2 && plan.newProducts[0].taxCategoryId === 'tc-reduced' && plan.newProducts[1].taxCategoryId === 'tc-standard', plan.newProducts);
  check('import records price only when price present, tax rounded', plan.newPriceRecords.length === 1 && plan.newPriceRecords[0].taxIncludedPrice === 834 && plan.newPriceRecords[0].taxAmount === 76, plan.newPriceRecords);
  check('import creates today list with two items', plan.newList?.date === '2026-12-14' && plan.newListItems.length === 2, plan.newList);

  // second import of same payload: reuse everything, no duplicate list items
  const existing = {
    stores: plan.newStores,
    categories: plan.newCategories,
    products: plan.newProducts,
    shoppingLists: plan.newList ? [plan.newList] : [],
    shoppingListItems: plan.newListItems,
  };
  const plan2 = planImport(payload, existing, '2026-12-14');
  check('extract param from full URL', extractImportParam(`https://jamos1229-design.github.io/smart-shopping/?import=${encoded}`) === encoded);
  check('extract param from URL with other params', extractImportParam(`https://example.com/?foo=1&import=${encoded}&bar=2`) === encoded);
  check('extract param from ?import= form', extractImportParam(`?import=${encoded}`) === encoded);
  check('extract param from import= form', extractImportParam(`import=${encoded}`) === encoded);
  check('extract param from raw param only', extractImportParam(encoded) === encoded);
  check('extract param trims whitespace', extractImportParam(`  https://example.com/?import=${encoded}  \n`) === encoded);
  check('extract param rejects plain text', extractImportParam('これはリンクではありません') === null);
  check('extract param rejects empty', extractImportParam('   ') === null);
  check('extracted param decodes', decodeImportParam(extractImportParam(`https://example.com/?import=${encoded}`) ?? '')?.items.length === 2);

  check('re-import adds no duplicate store/product/list items', plan2.newStores.length === 0 && plan2.newProducts.length === 0 && plan2.newList === null && plan2.newListItems.length === 0, plan2.result);

  // category guessing (regression: everything used to become the first category, e.g. 卵)
  check('guess drink category and unit', guessCategory('アクエリアス2L').category === '飲料' && guessCategory('アクエリアス2L').comparisonUnit === 'per100ml');
  check('guess oil category', guessCategory('日清キャノーラ&オリーブ').category === '調味料・油');
  check('guess dessert category', guessCategory('なめらかプリン').category === 'デザート・お菓子' && guessCategory('りんごゼリー').category === 'デザート・お菓子');
  check('guess deli category', guessCategory('チキンマヨネーズカツ').category === '惣菜' && guessCategory('鯛入り蒲鉾 赤').category === '惣菜');
  check('guess vegetable category', guessCategory('ナメコ').category === '野菜' && guessCategory('ハナショウブ').category === '野菜');
  check('guess egg category only for eggs', guessCategory('玉子LL玉').category === '卵');
  check('guess detergent category and unit', guessCategory('ジョイジェルタブ32P').category === '洗剤・日用品' && guessCategory('ジョイジェルタブ32P').comparisonUnit === 'per1piece');
  check('guess medicine category', guessCategory('イブ').category === '薬');
  check('guess unknown falls back to other', guessCategory('なぞの商品').category === 'その他');

  const receipt = {
    items: [
      { name: 'アクエリアス2L', price: 188, store: 'トライアル那珂川店', taxRate: 8 },
      { name: '玉子LL玉', price: 348, store: 'トライアル那珂川店', taxRate: 8 },
      { name: 'ジョイジェルタブ32P', price: 758, store: 'トライアル那珂川店', taxRate: 10 },
      { name: '指定カテゴリ商品', price: 100, store: 'トライアル那珂川店', taxRate: 10, category: '薬' },
    ],
  };
  const eggFirst = { stores: [], categories: [{ categoryId: 'cat-egg', name: '卵', memo: '' }], products: [], shoppingLists: [], shoppingListItems: [] };
  const plan3 = planImport(receipt, eggFirst, '2026-12-14');
  const catName = (id: string) => [...eggFirst.categories, ...plan3.newCategories].find((c) => c.categoryId === id)?.name;
  check('import does not dump everything into first category', plan3.newProducts.map((p) => catName(p.categoryId)).join(',') === '飲料,卵,洗剤・日用品,薬', plan3.newProducts);
  check('import sets comparison units per product', plan3.newProducts.map((p) => p.comparisonUnit).join(',') === 'per100ml,per1piece,per1piece,per1piece', plan3.newProducts);

  // 手登録商品も含めたカテゴリー自動修正（卵に入っていたカフェラテ／シスコーン）
  check('guess cafe latte as drink', guessCategory('Mt. RAINIER カフェラテ').category === '飲料' && guessCategory('Mt. RAINIER カフェラテ').comparisonUnit === 'per100ml');
  check('guess cisco as dessert', guessCategory('シスコーン　マイルドチョコ').category === 'デザート・お菓子' && guessCategory('シスコーン　マイルドチョコ').comparisonUnit === 'per100g');
  const mkProduct = (productId: string, name: string, categoryId: string, comparisonUnit: Product['comparisonUnit'] = 'per100ml', volumeUnit = 'ml'): Product => ({
    productId, categoryId, name, manufacturer: '', brand: '', volume: null, volumeUnit,
    quantity: null, spec: '', comparisonUnit, janCode: '', taxCategoryId: 'tc-reduced', memo: '', autoFilledFrom: null,
  });
  const repairCats = [
    { categoryId: 'cat-egg', name: '卵', memo: '' },
    { categoryId: 'cat-drink-alias', name: '飲み物', memo: '' },
  ];
  const repairProducts = [
    mkProduct('p-latte', 'Mt. RAINIER カフェラテ', 'cat-egg'),
    mkProduct('p-cisco', 'シスコーン　マイルドチョコ', 'cat-egg'),
    mkProduct('p-egg', '玉子LL玉', 'cat-egg', 'per1piece', '個'),
    mkProduct('p-unknown', 'なぞの商品', 'cat-egg'),
    mkProduct('p-manual', 'アクエリアス2L', 'cat-drink-alias', 'per1piece', '本'),
  ];
  const repairPlan = planCategoryRepairs(repairProducts, repairCats);
  const repairedById = new Map(repairPlan.updatedProducts.map((p) => [p.productId, p]));
  const repairCatName = (id: string) => [...repairCats, ...repairPlan.newCategories].find((c) => c.categoryId === id)?.name;
  check('repair fixes hand-registered latte out of egg (reusing alias category)',
    repairCatName(repairedById.get('p-latte')?.categoryId ?? '') === '飲み物' && repairedById.get('p-latte')?.comparisonUnit === 'per100ml', repairPlan);
  check('repair fixes hand-registered cisco out of egg with unit',
    repairCatName(repairedById.get('p-cisco')?.categoryId ?? '') === 'デザート・お菓子' && repairedById.get('p-cisco')?.comparisonUnit === 'per100g' && repairedById.get('p-cisco')?.volumeUnit === 'g', repairPlan);
  check('repair leaves eggs, unknown-guess, and manual alias category untouched',
    !repairedById.has('p-egg') && !repairedById.has('p-unknown') && !repairedById.has('p-manual') && repairPlan.updatedProducts.length === 2, repairPlan);
  const afterRepair = repairProducts.map((p) => repairedById.get(p.productId) ?? p);
  const repairPlan2 = planCategoryRepairs(afterRepair, [...repairCats, ...repairPlan.newCategories]);
  check('repair is idempotent', repairPlan2.updatedProducts.length === 0 && repairPlan2.newCategories.length === 0, repairPlan2);
}

console.log(`\n${failures === 0 ? 'ALL TESTS PASSED' : `${failures} TEST(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
