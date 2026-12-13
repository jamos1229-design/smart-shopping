import { useRef, useState } from 'react';
import { useAppData } from '../state/AppDataContext';
import { Modal } from '../components/Modal';
import { generateId, todayISODate } from '../lib/id';
import { formatDate, formatPercent } from '../lib/format';
import { buildBackupJson, restoreBackupJson } from '../lib/dataTransfer';
import {
  isSharedConfigured,
  loadSharedSettings,
  saveSharedSettings,
  type SharedSettings,
} from '../lib/sharedPrices';
import type { TaxRate, TaxRoundingMethod } from '../types';

const ROUNDING_LABEL: Record<TaxRoundingMethod, string> = {
  floor: '切り捨て',
  round: '四捨五入',
  ceil: '切り上げ',
};

function emptyTaxRate(taxCategoryId: string): TaxRate {
  return {
    taxRateId: generateId(),
    taxCategoryId,
    name: '',
    rate: 0.1,
    validFrom: todayISODate(),
    validTo: null,
    isActive: true,
    memo: '',
  };
}

export function SettingsPage() {
  const { userSettings, saveUserSettings, taxCategories, taxRates, saveTaxRate, removeTaxRate } = useAppData();
  const [form, setForm] = useState(userSettings);
  const [sharedForm, setSharedForm] = useState<SharedSettings>(() => loadSharedSettings());

  function updateShared(next: SharedSettings) {
    setSharedForm(next);
    saveSharedSettings(next);
  }
  const [taxUnlocked, setTaxUnlocked] = useState(false);
  const [editingRate, setEditingRate] = useState<TaxRate | null>(null);

  function handleSaveSettings() {
    saveUserSettings(form);
    alert('設定を保存しました');
  }

  const importFileRef = useRef<HTMLInputElement | null>(null);

  function handleExportData() {
    const json = buildBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smart-shopping-backup-${todayISODate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportData(file: File) {
    if (!confirm('今のデータは、読み込むファイルの内容で置き換わります。よろしいですか？')) return;
    try {
      const text = await file.text();
      restoreBackupJson(text);
      alert('データを読み込みました');
      window.location.reload();
    } catch {
      alert('読み込めませんでした。このアプリで書き出したファイルを選び直してください');
    }
  }

  return (
    <div>
      <div className="section-title">アプリの版</div>
      <div className="card">
        <h2>更新日時</h2>
        <p style={{ fontSize: 18, fontWeight: 'bold', margin: '8px 0' }}>
          {new Date(__BUILD_TIME__).toLocaleString('ja-JP')}
        </p>
        <p style={{ margin: 0 }}>
          この日時が新しければ、新しい画面です。古いままなら、アプリを完全に閉じて開き直してください。
        </p>
      </div>
      <div className="section-title">買い物の設定</div>
      <div className="card">
        <h2>店舗数のバランス</h2>
        <div className="field">
          <label>最大で回りたい店舗数</label>
          <input
            type="number"
            value={form.maxStoresToVisit}
            onChange={(e) => setForm({ ...form, maxStoresToVisit: Number(e.target.value) })}
          />
        </div>
        <div className="field">
          <label>1店舗増やすのに必要な最低節約額（円）</label>
          <input
            type="number"
            value={form.minSavingsPerExtraStore}
            onChange={(e) => setForm({ ...form, minSavingsPerExtraStore: Number(e.target.value) })}
          />
          <p className="muted">例: 200円未満しか安くならないなら店舗を増やさずおすすめします。</p>
        </div>
      </div>

      <div className="card">
        <h2>車・ガソリン（移動費の計算に使います）</h2>
        <div className="row">
          <div className="field">
            <label>燃費（km/L）</label>
            <input
              type="number"
              value={form.fuelEfficiencyKmPerL ?? ''}
              onChange={(e) =>
                setForm({ ...form, fuelEfficiencyKmPerL: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
          </div>
          <div className="field">
            <label>ガソリン単価（円/L）</label>
            <input
              type="number"
              value={form.fuelPricePerL ?? ''}
              onChange={(e) =>
                setForm({ ...form, fuelPricePerL: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
          </div>
        </div>
      </div>

      <div className="card">
        <h2>基準地点（距離の計算に使います）</h2>
        <div className="field">
          <label>名称</label>
          <input
            type="text"
            value={form.baseLocation.name}
            onChange={(e) => setForm({ ...form, baseLocation: { ...form.baseLocation, name: e.target.value } })}
            placeholder="自宅"
          />
        </div>
        <div className="field">
          <label>住所</label>
          <input
            type="text"
            value={form.baseLocation.address}
            onChange={(e) => setForm({ ...form, baseLocation: { ...form.baseLocation, address: e.target.value } })}
          />
        </div>
        <div className="row">
          <div className="field">
            <label>緯度</label>
            <input
              type="number"
              step="any"
              value={form.baseLocation.lat ?? ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  baseLocation: { ...form.baseLocation, lat: e.target.value === '' ? null : Number(e.target.value) },
                })
              }
              placeholder="33.5123"
            />
          </div>
          <div className="field">
            <label>経度</label>
            <input
              type="number"
              step="any"
              value={form.baseLocation.lng ?? ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  baseLocation: { ...form.baseLocation, lng: e.target.value === '' ? null : Number(e.target.value) },
                })
              }
              placeholder="130.4321"
            />
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            if (!navigator.geolocation) {
              alert('この端末では現在地を取得できません');
              return;
            }
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                setForm({
                  ...form,
                  baseLocation: {
                    ...form.baseLocation,
                    lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
                    lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
                  },
                });
                alert('現在地を緯度・経度に入れました。「設定を保存する」を押してください');
              },
              () => alert('現在地を取得できませんでした。位置情報の許可を確認してください'),
            );
          }}
        >
          現在地を使う
        </button>
        <p className="muted" style={{ marginTop: 6 }}>
          緯度・経度と各店舗の緯度・経度が入ると、「今日」タブで移動費（ガソリン代）込みの比較ができます。距離は直線距離からの概算です。
        </p>
      </div>

      <div className="card">
        <h2>消費税の端数処理</h2>
        <div className="chip-group">
          {(Object.keys(ROUNDING_LABEL) as TaxRoundingMethod[]).map((method) => (
            <button
              key={method}
              type="button"
              className={`chip ${form.taxRoundingMethod === method ? 'active' : ''}`}
              onClick={() => setForm({ ...form, taxRoundingMethod: method })}
            >
              {ROUNDING_LABEL[method]}
            </button>
          ))}
        </div>
      </div>

      <button type="button" className="btn btn-primary" onClick={handleSaveSettings}>
        設定を保存する
      </button>

      <div className="section-title">データの書き出し・読み込み</div>
      <div className="card">
        <p className="muted" style={{ marginBottom: 10 }}>
          データはこの端末の中にだけ保存されます。機種変更の前に「書き出し」でファイルに保存し、新しい端末で「読み込み」をすると、そのまま引き継げます。
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={handleExportData}>
            書き出し（ファイルに保存）
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => importFileRef.current?.click()}>
            読み込み（ファイルから戻す）
          </button>
        </div>
        <input
          ref={importFileRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void handleImportData(file);
          }}
        />
      </div>

      <div className="section-title">みんなで値段を教え合う</div>
      <div className="card">
        {isSharedConfigured() ? (
          <>
            <p className="muted" style={{ marginBottom: 10 }}>
              オンにすると、自分が登録した価格が「みんなの価格」に載り、他の人の価格も商品の画面で見られるようになります。載るのは商品名・店名・価格・日付と、ここで決めるニックネームだけです。
            </p>
            <div className="field">
              <label>ニックネーム（価格と一緒に表示されます）</label>
              <input
                type="text"
                value={sharedForm.nickname}
                onChange={(e) => updateShared({ ...sharedForm, nickname: e.target.value })}
                placeholder="例: ゆきはる"
              />
            </div>
            <div className="chip-group">
              <button
                type="button"
                className={`chip ${sharedForm.enabled ? 'active' : ''}`}
                onClick={() => updateShared({ ...sharedForm, enabled: !sharedForm.enabled })}
              >
                {sharedForm.enabled ? '共有オン' : '共有オフ'}
              </button>
            </div>
            {sharedForm.enabled && sharedForm.nickname.trim() === '' && (
              <p className="muted" style={{ marginTop: 6 }}>
                ニックネームを入れると共有が始まります。
              </p>
            )}
          </>
        ) : (
          <p className="muted">
            共有の置き場（サーバー）の接続がまだです。接続が終わると、ここでニックネームとオン・オフを設定できるようになります。
          </p>
        )}
      </div>

      <div className="section-title">税率マスター設定</div>
      {!taxUnlocked ? (
        <div className="card">
          <div className="lock-banner">
            🔒 税率は買い物全体の計算に影響する重要な設定です。誤操作を防ぐため、通常はロックされています。
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => setTaxUnlocked(true)}>
            編集をロック解除する
          </button>
        </div>
      ) : (
        <div>
          {taxCategories.map((tc) => (
            <div className="card" key={tc.taxCategoryId}>
              <h2>{tc.name}</h2>
              {taxRates
                .filter((r) => r.taxCategoryId === tc.taxCategoryId)
                .sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))
                .map((rate) => (
                  <div className="list-row" key={rate.taxRateId}>
                    <div>
                      <div className="item-name">
                        {rate.name} ・ {formatPercent(rate.rate)}
                        {!rate.isActive && <span className="badge badge-warn" style={{ marginLeft: 6 }}>無効</span>}
                      </div>
                      <div className="muted">
                        適用開始: {formatDate(rate.validFrom)}
                        {rate.validTo ? ` ・ 終了: ${formatDate(rate.validTo)}` : ' ・ 終了日なし'}
                      </div>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingRate(rate)}>
                      編集
                    </button>
                  </div>
                ))}
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditingRate(emptyTaxRate(tc.taxCategoryId))}
                >
                  ＋ この税区分に税率を追加
                </button>
              </div>
            </div>
          ))}
          <button type="button" className="btn btn-ghost" onClick={() => setTaxUnlocked(false)}>
            ロックする
          </button>
        </div>
      )}

      {editingRate && (
        <Modal title="税率を編集" onClose={() => setEditingRate(null)}>
          <div className="field">
            <label>名称</label>
            <input
              type="text"
              value={editingRate.name}
              onChange={(e) => setEditingRate({ ...editingRate, name: e.target.value })}
              placeholder="標準税率"
            />
          </div>
          <div className="field">
            <label>税率（%）</label>
            <input
              type="number"
              value={editingRate.rate * 100}
              onChange={(e) => setEditingRate({ ...editingRate, rate: Number(e.target.value) / 100 })}
            />
          </div>
          <div className="row">
            <div className="field">
              <label>適用開始日</label>
              <input
                type="date"
                value={editingRate.validFrom}
                onChange={(e) => setEditingRate({ ...editingRate, validFrom: e.target.value })}
              />
            </div>
            <div className="field">
              <label>適用終了日（任意）</label>
              <input
                type="date"
                value={editingRate.validTo ?? ''}
                onChange={(e) => setEditingRate({ ...editingRate, validTo: e.target.value || null })}
              />
            </div>
          </div>
          <div className="chip-group" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`chip ${editingRate.isActive ? 'active' : ''}`}
              onClick={() => setEditingRate({ ...editingRate, isActive: !editingRate.isActive })}
            >
              {editingRate.isActive ? '有効' : '無効'}
            </button>
          </div>
          <div className="field">
            <label>メモ</label>
            <textarea
              value={editingRate.memo}
              onChange={(e) => setEditingRate({ ...editingRate, memo: e.target.value })}
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                saveTaxRate(editingRate);
                setEditingRate(null);
              }}
            >
              保存する
            </button>
            {taxRates.some((r) => r.taxRateId === editingRate.taxRateId) && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  if (confirm('この税率を削除しますか？既存の価格履歴には影響しません。')) {
                    removeTaxRate(editingRate.taxRateId);
                    setEditingRate(null);
                  }
                }}
              >
                削除
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
