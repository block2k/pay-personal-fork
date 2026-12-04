import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, Plus, Trash2, Receipt, FileText, Sparkles, Settings } from 'lucide-react';
import type { BankAccountRecord, TransactionRecord } from '../../shared/types';
import { findBank, VIETQR_BANKS } from '../../shared/banks';
import { formatVND, generateVietQRPayload } from '../../shared/vietqr';
import { amountToVietnameseWords } from '../../shared/vn-speech';
import { api } from '../api';
import { formatShortDateTime } from './DashboardView';
import type { SettingsSection } from './SettingsView';

interface BillItem {
  id: string;
  name: string;
  qty: number;
  price: number;
}

interface ShopProfile {
  shopName: string;
  address: string;
  phone: string;
  footerNote: string;
}

export function ReceiptPrinterView({
  appTitle = 'Pay Personal',
  refreshTrigger = 0,
  initialTransaction,
  onClearInitialTransaction,
  onOpenSettings,
}: {
  appTitle?: string;
  refreshTrigger?: number;
  initialTransaction: TransactionRecord | null;
  onClearInitialTransaction: () => void;
  onOpenSettings?: (section?: SettingsSection) => void;
}) {
  const [mode, setMode] = useState<'transaction' | 'custom'>(initialTransaction ? 'transaction' : 'custom');
  const [paperSize, setPaperSize] = useState<'k80' | 'k58' | 'a5'>('k80');
  const [shop, setShop] = useState<ShopProfile>({
    shopName: appTitle,
    address: '',
    phone: '',
    footerNote: 'Cảm ơn Quý khách và hẹn gặp lại!',
  });

  const [recentTxs, setRecentTxs] = useState<TransactionRecord[]>([]);
  const [selectedTxId, setSelectedTxId] = useState<number | ''>(initialTransaction?.id || '');
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(initialTransaction);

  // Custom bill fields
  const [billNumber, setBillNumber] = useState(() => `HD${Math.floor(10000 + Math.random() * 90000)}`);
  const [customerName, setCustomerName] = useState('Khách lẻ');
  const [items, setItems] = useState<BillItem[]>([
    { id: '1', name: 'Sản phẩm / Dịch vụ 1', qty: 1, price: 150_000 },
  ]);
  const [discount, setDiscount] = useState(0);
  const [includeQrOnBill, setIncludeQrOnBill] = useState(true);
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [selectedAccId, setSelectedAccId] = useState<number | ''>('');
  const [billQrDataUrl, setBillQrDataUrl] = useState('');

  useEffect(() => {
    if (initialTransaction) {
      setMode('transaction');
      setSelectedTxId(initialTransaction.id);
      setSelectedTx(initialTransaction);
    }
  }, [initialTransaction]);

  const loadData = useCallback(async () => {
    try {
      const [txRes, accRes, setRes] = await Promise.all([
        api.listTransactions({ page: 1, limit: 25 }),
        api.listBankAccounts(),
        api.getSettings(),
      ]);
      setRecentTxs(txRes.data);
      setAccounts(accRes.data);
      const cfg = setRes?.data;
      if (cfg) {
        setShop({
          shopName: cfg.shop_name?.trim() || appTitle,
          address: cfg.shop_address?.trim() || '',
          phone: cfg.shop_phone?.trim() || '',
          footerNote: cfg.receipt_footer?.trim() || 'Cảm ơn Quý khách và hẹn gặp lại!',
        });
      }
      if (accRes.data.length > 0 && (selectedAccId === '' || !accRes.data.some((a) => a.id === selectedAccId))) {
        const def = accRes.data.find((a) => a.is_default) || accRes.data[0];
        setSelectedAccId(def.id);
      }
      if (!initialTransaction && txRes.data.length > 0 && selectedTxId === '') {
        setSelectedTxId(txRes.data[0].id);
        setSelectedTx(txRes.data[0]);
      }
    } catch {
      // non-fatal
    }
  }, [appTitle, initialTransaction, selectedAccId, selectedTxId]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshTrigger]);

  const subtotal = useMemo(
    () => items.reduce((sum, it) => sum + Math.max(0, it.qty) * Math.max(0, it.price), 0),
    [items],
  );
  const grandTotal = Math.max(0, subtotal - Math.max(0, discount));

  const chosenAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccId) || accounts[0] || null,
    [accounts, selectedAccId],
  );

  useEffect(() => {
    if (!includeQrOnBill || !chosenAccount || mode !== 'custom') {
      setBillQrDataUrl('');
      return;
    }
    const bank = findBank(chosenAccount.bank_code) || VIETQR_BANKS[0];
    try {
      const emv = generateVietQRPayload({
        bin: bank.bin,
        accountNumber: chosenAccount.account_number,
        amount: grandTotal > 0 ? grandTotal : undefined,
        addInfo: billNumber,
      });
      let cancelled = false;
      void QRCode.toDataURL(emv, {
        margin: 1,
        width: 180,
        color: { dark: '#0b1426', light: '#ffffff' },
      }).then((url) => {
        if (!cancelled) setBillQrDataUrl(url);
      });
      return () => {
        cancelled = true;
      };
    } catch {
      setBillQrDataUrl('');
    }
  }, [includeQrOnBill, chosenAccount, grandTotal, billNumber, mode]);

  const addBillRow = () => {
    setItems((prev) => [
      ...prev,
      { id: String(Date.now()), name: `Mục #${prev.length + 1}`, qty: 1, price: 0 },
    ]);
  };

  const updateBillRow = (id: string, patch: Partial<BillItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const removeBillRow = (id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  };

  const activeTx =
    selectedTx || recentTxs.find((t) => t.id === Number(selectedTxId)) || null;
  const txDt = activeTx ? formatShortDateTime(activeTx.transaction_date) : null;
  const nowDt = formatShortDateTime(new Date().toISOString());

  return (
    <div>
      <header className="page-header no-print">
        <div>
          <h1>In hoá đơn &amp; Phiếu thu</h1>
          <p>
            In phiếu xác nhận chuyển khoản từ giao dịch đã nhận hoặc tạo hoá đơn tính tiền kèm mã VietQR (hỗ trợ khổ máy in nhiệt K58, K80 và giấy A5).
          </p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            <Printer size={15} aria-hidden="true" />
            <span>In hoá đơn ngay</span>
          </button>
        </div>
      </header>

      <div className="receipt-workspace">
        {/* Left: Controls (Hidden during window.print()) */}
        <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Chế độ &amp; khổ giấy in</h2>
              </div>
              <div className="segmented">
                <button
                  type="button"
                  className={mode === 'transaction' ? 'is-active' : ''}
                  onClick={() => setMode('transaction')}
                >
                  <Receipt size={13} aria-hidden="true" />
                  <span>Từ giao dịch</span>
                </button>
                <button
                  type="button"
                  className={mode === 'custom' ? 'is-active' : ''}
                  onClick={() => {
                    onClearInitialTransaction();
                    setMode('custom');
                  }}
                >
                  <FileText size={13} aria-hidden="true" />
                  <span>Tạo hoá đơn mới</span>
                </button>
              </div>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <span className="field-label">Khổ giấy máy in</span>
                <div className="chip-group">
                  {(
                    [
                      ['k80', 'Máy in nhiệt K80 (80mm)'],
                      ['k58', 'Máy in nhiệt K58 (58mm)'],
                      ['a5', 'Phiếu A5 (148mm)'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`filter-chip${paperSize === key ? ' is-active' : ''}`}
                      onClick={() => setPaperSize(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'transaction' ? (
                <label className="field">
                  <span className="field-label">Chọn giao dịch cần in phiếu xác nhận</span>
                  <select
                    className="select"
                    value={selectedTxId}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setSelectedTxId(id);
                      const hit = recentTxs.find((t) => t.id === id) || null;
                      setSelectedTx(hit);
                    }}
                  >
                    {recentTxs.length === 0 && <option value="">Chưa có giao dịch</option>}
                    {recentTxs.map((t) => (
                      <option key={t.id} value={t.id}>
                        #{t.id} · {t.bank_name} · {t.transaction_type === 'debit' ? '-' : '+'}
                        {formatVND(t.amount)} {t.order_id ? `(${t.order_id})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <div className="form-grid">
                    <div className="field">
                      <span className="field-label">Số hoá đơn / Mã đơn</span>
                      <div className="copy-row">
                        <input
                          className="input mono"
                          value={billNumber}
                          onChange={(e) => setBillNumber(e.target.value.toUpperCase())}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setBillNumber(`HD${Math.floor(10000 + Math.random() * 90000)}`)}
                        >
                          <Sparkles size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <label className="field">
                      <span className="field-label">Tên khách hàng / Bàn</span>
                      <input
                        className="input"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="field">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="field-label">Danh sách món / dịch vụ</span>
                      <button type="button" className="link-btn" onClick={addBillRow}>
                        <Plus size={13} aria-hidden="true" />
                        <span>Thêm dòng</span>
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {items.map((it) => (
                        <div key={it.id} className="bill-item-row">
                          <input
                            className="input"
                            placeholder="Tên món / dịch vụ"
                            value={it.name}
                            onChange={(e) => updateBillRow(it.id, { name: e.target.value })}
                          />
                          <input
                            type="number"
                            min={1}
                            className="input mono"
                            aria-label="Số lượng"
                            value={it.qty}
                            onChange={(e) => updateBillRow(it.id, { qty: Math.max(1, Number(e.target.value)) })}
                          />
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            className="input mono"
                            aria-label="Đơn giá"
                            value={it.price}
                            onChange={(e) => updateBillRow(it.id, { price: Math.max(0, Number(e.target.value)) })}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => removeBillRow(it.id)}
                            aria-label="Xoá dòng"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Giảm giá (VND)</span>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        className="input mono"
                        value={discount}
                        onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))}
                      />
                    </label>
                    {accounts.length > 0 && (
                      <label className="field">
                        <span className="field-label">Tài khoản QR in cuối bill</span>
                        <select
                          className="select"
                          value={selectedAccId}
                          onChange={(e) => setSelectedAccId(Number(e.target.value))}
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.bank_name} · {a.account_number}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>

                  <label className="switch-row" style={{ cursor: 'pointer' }}>
                    <div className="switch-copy">
                      <strong>In kèm mã VietQR cuối hoá đơn</strong>
                      <span>Khách chỉ cần quét mã trên tờ bill giấy để thanh toán đúng số tiền.</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={includeQrOnBill}
                      onChange={(e) => setIncludeQrOnBill(e.target.checked)}
                    />
                  </label>
                </>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Thông tin cửa hàng trên đầu hoá đơn</h2>
                <p className="panel-sub">Lấy đồng bộ từ Cài đặt cửa hàng để dùng chung cho mọi quầy.</p>
              </div>
              {onOpenSettings && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenSettings('accounts')}
                >
                  <Settings size={13} aria-hidden="true" />
                  <span>Sửa tại Cài đặt →</span>
                </button>
              )}
            </div>
            <div className="panel-body">
              <div className="flat-well" style={{ fontSize: '13px', lineHeight: 1.65 }}>
                <div>
                  <strong>{shop.shopName}</strong>
                  {shop.phone && <span className="mono"> · ĐT: {shop.phone}</span>}
                </div>
                <div style={{ color: 'var(--ink-secondary)' }}>
                  {shop.address || 'Chưa nhập địa chỉ cửa hàng (bấm Sửa tại Cài đặt nếu cần in lên bill)'}
                </div>
                <div style={{ color: 'var(--ink-muted)', fontSize: '12px', marginTop: 4 }}>
                  Chân bill: “{shop.footerNote}”
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right: Printable Receipt Paper Preview */}
        <section className="panel receipt-preview-wrap">
          <div className="panel-header no-print">
            <div>
              <h2>Xem trước bản in ({paperSize.toUpperCase()})</h2>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => window.print()}>
              <Printer size={13} aria-hidden="true" />
              <span>In ngay</span>
            </button>
          </div>

          <div className="receipt-canvas">
            <article className={`printable-receipt-sheet paper-${paperSize}`}>
              <div className="r-header">
                <div className="r-shop">{shop.shopName || appTitle}</div>
                {shop.address && <div className="r-sub">{shop.address}</div>}
                {shop.phone && <div className="r-sub">ĐT: {shop.phone}</div>}
              </div>

              <div className="r-divider" />

              {mode === 'transaction' ? (
                activeTx ? (
                  <>
                    <div className="r-title">PHIẾU XÁC NHẬN THANH TOÁN</div>
                    <div className="r-kv">
                      <span>Số phiếu:</span>
                      <strong className="mono">#{activeTx.id}</strong>
                    </div>
                    <div className="r-kv">
                      <span>Thời gian:</span>
                      <span className="mono">
                        {txDt?.date} {txDt?.time}
                      </span>
                    </div>
                    <div className="r-kv">
                      <span>Ngân hàng:</span>
                      <strong>{activeTx.bank_name}</strong>
                    </div>
                    {activeTx.account_number && (
                      <div className="r-kv">
                        <span>Số TK:</span>
                        <span className="mono">{activeTx.account_number}</span>
                      </div>
                    )}
                    {activeTx.order_id && (
                      <div className="r-kv">
                        <span>Mã đơn:</span>
                        <strong className="mono">{activeTx.order_id}</strong>
                      </div>
                    )}
                    {activeTx.reference_code && (
                      <div className="r-kv">
                        <span>Mã tham chiếu:</span>
                        <span className="mono">{activeTx.reference_code}</span>
                      </div>
                    )}
                    {activeTx.sender_name && (
                      <div className="r-kv">
                        <span>Người gửi:</span>
                        <span>{activeTx.sender_name}</span>
                      </div>
                    )}

                    <div className="r-divider" />

                    <div className="r-total-box">
                      <div className="r-total-label">
                        {activeTx.transaction_type === 'debit' ? 'SỐ TIỀN ĐÃ CHI' : 'ĐÃ THANH TOÁN'}
                      </div>
                      <div className="r-total-val mono">{formatVND(activeTx.amount)}</div>
                      <div className="r-words">({amountToVietnameseWords(activeTx.amount)})</div>
                    </div>

                    {activeTx.description && (
                      <>
                        <div className="r-divider" />
                        <div className="r-note">
                          <strong>Nội dung:</strong> {activeTx.description}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <div style={{ textAlign: 'center', padding: '20px 0' }}>Chưa chọn giao dịch để in</div>
                )
              ) : (
                <>
                  <div className="r-title">HOÁ ĐƠN THANH TOÁN</div>
                  <div className="r-kv">
                    <span>Số HĐ:</span>
                    <strong className="mono">{billNumber}</strong>
                  </div>
                  <div className="r-kv">
                    <span>Ngày:</span>
                    <span className="mono">
                      {nowDt.date} {nowDt.time}
                    </span>
                  </div>
                  {customerName.trim() && (
                    <div className="r-kv">
                      <span>Khách hàng:</span>
                      <span>{customerName.trim()}</span>
                    </div>
                  )}

                  <div className="r-divider" />

                  <table className="r-table">
                    <thead>
                      <tr>
                        <th>Tên hàng</th>
                        <th style={{ textAlign: 'center' }}>SL</th>
                        <th style={{ textAlign: 'right' }}>T.Tiền</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it) => (
                        <tr key={it.id}>
                          <td>
                            <div>{it.name || '—'}</div>
                            <div className="r-item-unit mono">{formatVND(it.price)}</div>
                          </td>
                          <td style={{ textAlign: 'center' }} className="mono">
                            {it.qty}
                          </td>
                          <td style={{ textAlign: 'right' }} className="mono">
                            {formatVND(it.qty * it.price)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="r-divider" />

                  <div className="r-kv">
                    <span>Tạm tính:</span>
                    <span className="mono">{formatVND(subtotal)}</span>
                  </div>
                  {discount > 0 && (
                    <div className="r-kv">
                      <span>Giảm giá:</span>
                      <span className="mono">-{formatVND(discount)}</span>
                    </div>
                  )}

                  <div className="r-total-box" style={{ marginTop: 6 }}>
                    <div className="r-total-label">TỔNG CỘNG</div>
                    <div className="r-total-val mono">{formatVND(grandTotal)}</div>
                    <div className="r-words">({amountToVietnameseWords(grandTotal)})</div>
                  </div>

                  {includeQrOnBill && chosenAccount && billQrDataUrl && (
                    <>
                      <div className="r-divider" />
                      <div className="r-qr-block">
                        <img src={billQrDataUrl} alt="Mã VietQR thanh toán" width={140} height={140} />
                        <div className="r-sub">
                          {chosenAccount.bank_name} · <span className="mono">{chosenAccount.account_number}</span>
                        </div>
                        <div className="r-sub">
                          Nội dung: <strong className="mono">{billNumber}</strong>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}

              <div className="r-divider" />
              <div className="r-footer">{shop.footerNote || 'Cảm ơn Quý khách!'}</div>
            </article>
          </div>
        </section>
      </div>
    </div>
  );
}
