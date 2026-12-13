import { useState } from 'react';
import { useAppData } from '../state/AppDataContext';
import { useActiveShoppingList } from '../state/useActiveShoppingList';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { generateId, todayISODate } from '../lib/id';
import type { ItemSelectionType, ShoppingListItem } from '../types';
import type { ImportResult } from '../lib/importFromUrl';

export function ShoppingListPage() {
  const {
    products,
    categories,
    favoriteProducts,
    shoppingLists,
    saveShoppingList,
    saveShoppingListItem,
    removeShoppingListItem,
    toggleItemPurchased,
    importPastedLink,
  } = useAppData();
  const { list, items, selectedListId, setSelectedListId } = useActiveShoppingList();
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [listPickerOpen, setListPickerOpen] = useState(false);
  const [selectionType, setSelectionType] = useState<ItemSelectionType>('product');
  const [productId, setProductId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [minVolume, setMinVolume] = useState('');
  const [desiredSpec, setDesiredSpec] = useState('');
  const [memo, setMemo] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [pasteResult, setPasteResult] = useState<ImportResult | null>(null);
  const [pasteError, setPasteError] = useState(false);

  function handlePasteImport() {
    const result = importPastedLink(pasteText);
    if (!result) {
      setPasteResult(null);
      setPasteError(true);
      return;
    }
    setPasteError(false);
    setPasteResult(result);
    setPasteText('');
  }

  function resetForm() {
    setSelectionType('product');
    setProductId('');
    setCategoryId('');
    setQuantity('1');
    setMinVolume('');
    setDesiredSpec('');
    setMemo('');
  }

  function addItem(overrides?: Partial<ShoppingListItem>) {
    if (!list) return;
    const item: ShoppingListItem = {
      shoppingListItemId: generateId(),
      shoppingListId: list.shoppingListId,
      selectionType,
      productId: selectionType === 'product' ? productId || null : null,
      categoryId: selectionType === 'category' ? categoryId || null : null,
      quantity: Number(quantity) || 1,
      minVolume: minVolume ? Number(minVolume) : null,
      desiredSpec,
      memo,
      isPurchased: false,
      ...overrides,
    };
    saveShoppingListItem(item);
  }

  function handleAdd() {
    if (selectionType === 'product' && !productId) return;
    if (selectionType === 'category' && !categoryId) return;
    addItem();
    resetForm();
    setAddModalOpen(false);
  }

  function quickAddFavorite(favProductId: string) {
    if (!list) return;
    addItem({
      shoppingListItemId: generateId(),
      shoppingListId: list.shoppingListId,
      selectionType: 'product',
      productId: favProductId,
      categoryId: null,
      quantity: 1,
      minVolume: null,
      desiredSpec: '',
      memo: '',
      isPurchased: false,
    });
  }

  function itemLabel(item: ShoppingListItem): string {
    if (item.selectionType === 'product') {
      return products.find((p) => p.productId === item.productId)?.name ?? '(削除済みの商品)';
    }
    const category = categories.find((c) => c.categoryId === item.categoryId)?.name ?? '(削除済みのカテゴリー)';
    return `${category}（カテゴリー指定）`;
  }

  function createNewList() {
    const name = prompt('リスト名を入力してください', '買い物リスト');
    if (!name) return;
    const newList = {
      shoppingListId: generateId(),
      name,
      date: todayISODate(),
      memo: '',
      createdAt: new Date().toISOString(),
    };
    saveShoppingList(newList);
    setSelectedListId(newList.shoppingListId);
    setListPickerOpen(false);
  }

  const favoritesNotInList = favoriteProducts.filter(
    (fav) => !items.some((item) => item.selectionType === 'product' && item.productId === fav.productId),
  );

  return (
    <div>
      <div className="card">
        <h2>🔗 リンクを取り込む</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Museから届いた取り込みリンクを、ここに貼り付けてください。商品・お店・金額が入ります。
        </p>
        <textarea
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder="リンクをここに貼り付け"
          rows={3}
          style={{ width: '100%', boxSizing: 'border-box', fontSize: 14, padding: 10, borderRadius: 8 }}
        />
        <button
          type="button"
          className="toolbar-btn toolbar-btn-primary toolbar-btn-wide"
          style={{ marginTop: 8, width: '100%' }}
          onClick={handlePasteImport}
          disabled={pasteText.trim() === ''}
        >
          取り込む
        </button>
        {pasteError && (
          <div role="alert" style={{ marginTop: 10, padding: 12, borderRadius: 8, background: '#fdecea', border: '2px solid #c62828', color: '#7f1d1d' }}>
            リンクを読み取れませんでした。リンク全体をコピーして、もう一度貼り付けてください。
          </div>
        )}
        {pasteResult && (
          <div
            role="status"
            style={{ marginTop: 10, padding: 16, borderRadius: 12, background: '#e6f4ea', border: '2px solid #2e7d32', color: '#14532d' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <strong style={{ fontSize: 18 }}>✅ {pasteResult.items.length}件取り込みました</strong>
              <button type="button" onClick={() => setPasteResult(null)} aria-label="閉じる">
                ✕
              </button>
            </div>
            <ul style={{ margin: '10px 0 0', paddingLeft: 20, lineHeight: 1.7 }}>
              {pasteResult.items.map((item, i) => (
                <li key={i}>
                  {item.name}
                  {item.store && `（${item.store}）`}
                  {item.taxIncludedPrice != null ? `　${item.taxIncludedPrice.toLocaleString()}円` : '　金額なし'}
                </li>
              ))}
            </ul>
            {pasteResult.totalTaxIncluded > 0 && (
              <div style={{ marginTop: 10, fontWeight: 'bold', fontSize: 16 }}>
                合計 {pasteResult.totalTaxIncluded.toLocaleString()}円（税込）
              </div>
            )}
            <div style={{ marginTop: 6, fontSize: 13 }}>
              商品・店舗・金額は登録済みです。下の「商品」でも確認できます。
            </div>
          </div>
        )}
      </div>

      <div className="card" onClick={() => setListPickerOpen(true)} style={{ cursor: 'pointer' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div className="muted">買い物リスト</div>
            <div className="item-name" style={{ fontSize: 17 }}>
              {list?.name ?? '読み込み中...'}
            </div>
          </div>
          <span className="badge badge-accent">切替 ▾</span>
        </div>
      </div>

      {favoritesNotInList.length > 0 && (
        <div className="card">
          <h2>いつもの商品からすぐ追加</h2>
          <div className="chip-group">
            {favoritesNotInList.map((fav) => {
              const product = products.find((p) => p.productId === fav.productId);
              if (!product) return null;
              return (
                <button key={fav.favoriteProductId} type="button" className="chip" onClick={() => quickAddFavorite(fav.productId)}>
                  ＋ {product.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="sticky-toolbar">
        <div className="toolbar-title">買うもの（{items.length}件）</div>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-primary toolbar-btn-wide"
          onClick={() => setAddModalOpen(true)}
        >
          ＋ 追加
        </button>
      </div>
      {items.length === 0 ? (
        <div className="empty-state card">
          <p>まだ商品が追加されていません。</p>
        </div>
      ) : (
        <div className="card">
          {items.map((item) => (
            <div className={`check-row ${item.isPurchased ? 'done' : ''}`} key={item.shoppingListItemId}>
              <input
                type="checkbox"
                checked={item.isPurchased}
                onChange={() => toggleItemPurchased(item.shoppingListItemId)}
              />
              <div style={{ flex: 1 }}>
                <div className="item-name">{itemLabel(item)}</div>
                <div className="muted">
                  数量 {item.quantity}
                  {item.minVolume ? ` ・ ${item.minVolume}以上` : ''}
                  {item.desiredSpec ? ` ・ ${item.desiredSpec}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => removeShoppingListItem(item.shoppingListItemId)}
                aria-label="削除"
              >
                🗑
              </button>
            </div>
          ))}
        </div>
      )}


      {addModalOpen && (
        <Modal
          title="買い物リストに追加"
          onClose={() => {
            setAddModalOpen(false);
            resetForm();
          }}
        >
          <div className="field">
            <label>指定方法</label>
            <div className="chip-group">
              <button
                type="button"
                className={`chip ${selectionType === 'product' ? 'active' : ''}`}
                onClick={() => setSelectionType('product')}
              >
                商品を指定
              </button>
              <button
                type="button"
                className={`chip ${selectionType === 'category' ? 'active' : ''}`}
                onClick={() => setSelectionType('category')}
              >
                カテゴリーで指定
              </button>
            </div>
          </div>

          {selectionType === 'product' ? (
            <div className="field">
              <label>商品（入力して検索できます）</label>
              <SearchableSelect
                value={productId}
                onChange={setProductId}
                placeholder="商品名で検索"
                emptyMessage="該当する商品がありません"
                options={products.map((p) => ({
                  value: p.productId,
                  label: p.name,
                  sublabel: categories.find((c) => c.categoryId === p.categoryId)?.name,
                }))}
              />
            </div>
          ) : (
            <>
              <div className="field">
                <label>カテゴリー（何でもいい場合。入力して検索できます）</label>
                <SearchableSelect
                  value={categoryId}
                  onChange={setCategoryId}
                  placeholder="カテゴリー名で検索"
                  emptyMessage="該当するカテゴリーがありません"
                  options={categories.map((c) => ({ value: c.categoryId, label: c.name }))}
                />
              </div>
              <div className="field">
                <label>最低容量（任意）</label>
                <input type="number" value={minVolume} onChange={(e) => setMinVolume(e.target.value)} />
              </div>
              <div className="field">
                <label>希望規格（任意）</label>
                <input
                  type="text"
                  value={desiredSpec}
                  onChange={(e) => setDesiredSpec(e.target.value)}
                  placeholder="成分無調整 など"
                />
              </div>
            </>
          )}

          <div className="field">
            <label>数量</label>
            <input type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} min={1} />
          </div>
          <div className="field">
            <label>メモ</label>
            <textarea value={memo} onChange={(e) => setMemo(e.target.value)} />
          </div>

          <button type="button" className="btn btn-primary" onClick={handleAdd}>
            追加する
          </button>
        </Modal>
      )}

      {listPickerOpen && (
        <Modal title="買い物リストを切り替え" onClose={() => setListPickerOpen(false)}>
          {shoppingLists.map((l) => (
            <div
              className="list-row"
              key={l.shoppingListId}
              style={{ cursor: 'pointer' }}
              onClick={() => {
                setSelectedListId(l.shoppingListId);
                setListPickerOpen(false);
              }}
            >
              <div>
                <div className="item-name">{l.name}</div>
                <div className="muted">{l.date}</div>
              </div>
              {l.shoppingListId === selectedListId && <span className="badge badge-good">選択中</span>}
            </div>
          ))}
          <button type="button" className="btn btn-secondary" style={{ marginTop: 12 }} onClick={createNewList}>
            ＋ 新しいリストを作る
          </button>
        </Modal>
      )}
    </div>
  );
}
