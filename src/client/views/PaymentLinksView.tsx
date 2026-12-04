import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Link2,
  ExternalLink,
  Trash2,
  XCircle,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { BankAccountRecord, PaymentLinkRecord } from '../../shared/types';
import { VIETQR_BANKS } from '../../shared/banks';
import { formatVND, getSmartVndSuggestions } from '../../shared/vietqr';
import { amountToVietnameseWords } from '../../shared/vn-speech';
import { api } from '../api';
import { CopyButton, CopyChip, useToast } from '../components/Toast';
import { BankBadge, formatShortDateTime, StatusBadge } from './DashboardView';
import type { SettingsSection } from './SettingsView';

const QUICK_ORDER_AMOUNTS: ReadonlyArray<{ label: string; value: number }> = [
  { label: 'Khách tự điền (0đ)', value: 0 },
  { label: '20k', value: 20_000 },
  { label: '50k', value: 50_000 },
  { label: '100k', value: 100_000 },
  { label: '150k', value: 150_000 },
  { label: '200k', value: 200_000 },
  { label: '300k', value: 300_000 },
  { label: '500k', value: 500_000 },
  { label: '1 triệu', value: 1_000_000 },
  { label: '2 triệu', value: 2_000_000 },
];

export function PaymentLinksView({
  refreshTrigger = 0,
  onNavigate,
  onOpenSettings,
}: {
  refreshTrigger?: number;
  onNavigate?: (tab: string) => void;
  onOpenSettings?: (section?: SettingsSection) => void;
}) {
  const [links, setLinks] = useState<PaymentLinkRecord[]>([]);
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  // Form
  const [title, setTitle] = useState('Thanh toán đơn hàng');
  const [customerName, setCustomerName] = useState('');
  const [orderCode, setOrderCode] = useState(() => `PAY${Math.floor(100000 + Math.random() * 900000)}`);
  const [expectedAmount, setExpectedAmount] = useState(150_000);
  const [amountInput, setAmountInput] = useState('150.000');
  const [expiresMinutes, setExpiresMinutes] = useState<string>('60');
  const [bankCode, setBankCode] = useState('TPB');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');

  const { notify } = useToast();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const applyAmount = (val: number) => {
    const safe = Math.max(0, Math.floor(Number(val) || 0));
    setExpectedAmount(safe);
    setAmountInput(safe === 0 ? '0' : safe.toLocaleString('vi-VN'));
  };

  const handleAmountInputChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 11);
    if (!digits) {
      setAmountInput('');
      setExpectedAmount(0);
      return;
    }
    const num = Number(digits);
    setExpectedAmount(num);
    setAmountInput(num === 0 ? '0' : num.toLocaleString('vi-VN'));
  };

  const smartSuggestions = useMemo(() => getSmartVndSuggestions(expectedAmount), [expectedAmount]);

  const recentCustomAmounts = useMemo(() => {
    const presetSet = new Set(QUICK_ORDER_AMOUNTS.map((item) => item.value));
    const seen = new Set<number>();
    const out: number[] = [];
    for (const item of links) {
      const amt = Math.round(Number(item.expected_amount || 0));
      if (amt > 0 && !presetSet.has(amt) && !seen.has(amt)) {
        seen.add(amt);
        out.push(amt);
        if (out.length === 3) break;
      }
    }
    return out;
  }, [links]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [linksRes, accRes] = await Promise.all([
        api.listPaymentLinks(statusFilter || undefined),
        api.listBankAccounts(),
      ]);
      setLinks(linksRes.data);
      setAccounts(accRes.data);
      if (accRes.data.length > 0 && (!accountNumber || !accRes.data.some((a) => a.account_number === accountNumber))) {
        const def = accRes.data.find((a) => a.is_default) || accRes.data[0];
        setBankCode(def.bank_code);
        setAccountNumber(def.account_number);
        setAccountHolder(def.account_holder);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tải danh sách Link thanh toán', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, accountNumber, notify]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountNumber.trim() || !accountHolder.trim()) {
      notify('Vui lòng chọn hoặc nhập tài khoản ngân hàng nhận tiền', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await api.createPaymentLink({
        title: title.trim() || `Thanh toán ${orderCode}`,
        customer_name: customerName.trim() || undefined,
        order_code: orderCode.trim().toUpperCase(),
        expected_amount: Math.max(0, Number(expectedAmount) || 0),
        bank_code: bankCode,
        account_number: accountNumber.trim(),
        account_holder: accountHolder.trim().toUpperCase(),
        expires_in_minutes: expiresMinutes ? Number(expiresMinutes) : null,
      });
      notify(`Đã tạo Link thanh toán ${res.data.order_code}`);
      setOrderCode(`PAY${Math.floor(100000 + Math.random() * 900000)}`);
      setCustomerName('');
      void load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tạo Link thanh toán thất bại', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCancel = async (id: number) => {
    try {
      await api.cancelPaymentLink(id);
      notify('Đã huỷ link thanh toán');
      void load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể huỷ link', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deletePaymentLink(id);
      notify('Đã xoá link thanh toán');
      void load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể xoá link', 'error');
    }
  };

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>Link thu tiền &amp; Kiểm tra đơn</h1>
          <p>
            Tạo đường dẫn thanh toán gửi khách qua Zalo / Facebook. Hệ thống tự nhận biết khách đã chuyển đủ, thiếu tiền (tự tạo QR bù phần thiếu) hoặc chuyển dư.
          </p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin-icon' : ''} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        </div>
      </header>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <section className="panel" style={{ gridColumn: '1 / -1' }}>
          <div className="panel-header">
            <div>
              <h2>Tạo Link thanh toán mới</h2>
              <p className="panel-sub">Khách mở link sẽ thấy trang thanh toán chuyên nghiệp có đồng hồ đếm ngược và tự báo xanh khi tiền về.</p>
            </div>
          </div>

          <form onSubmit={handleCreate} className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {accounts.length > 0 ? (
              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="field-label">Tài khoản nhận tiền (chọn 1 chạm)</span>
                  {onOpenSettings && (
                    <button type="button" className="link-btn" onClick={() => onOpenSettings('accounts')}>
                      <Settings size={12} aria-hidden="true" />
                      <span>Quản lý tài khoản tại Cài đặt →</span>
                    </button>
                  )}
                </div>
                <div className="chip-group">
                  {accounts.map((acc) => {
                    const active = acc.bank_code === bankCode && acc.account_number === accountNumber;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        className={`filter-chip${active ? ' is-active' : ''}`}
                        onClick={() => {
                          setBankCode(acc.bank_code);
                          setAccountNumber(acc.account_number);
                          setAccountHolder(acc.account_holder);
                        }}
                      >
                        {acc.bank_name} · <span className="mono">{acc.account_number}</span>
                        {acc.is_default ? ' ★' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flat-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                  Chưa có tài khoản nhận cố định — cấu hình 1 lần để tự điền khi tạo link.
                </span>
                {onOpenSettings && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onOpenSettings('accounts')}
                  >
                    <Settings size={13} aria-hidden="true" />
                    <span>Cấu hình tài khoản ngay →</span>
                  </button>
                )}
              </div>
            )}

            <div className="form-grid">
              <label className="field">
                <span className="field-label">Tên đơn / Nội dung hiển thị cho khách</span>
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Tên khách hàng (tuỳ chọn)</span>
                <input
                  className="input"
                  placeholder="VD: Anh Minh - Zalo"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </label>
            </div>

            <div className="form-grid">
              <div className="field">
                <span className="field-label">Mã đơn đối soát (Bắt buộc khách ghi đúng)</span>
                <div className="copy-row">
                  <input
                    className="input mono"
                    value={orderCode}
                    onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                    required
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setOrderCode(`PAY${Math.floor(100000 + Math.random() * 900000)}`)}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <label className="field">
                <span className="field-label">Thời hạn thanh toán</span>
                <select className="select" value={expiresMinutes} onChange={(e) => setExpiresMinutes(e.target.value)}>
                  <option value="15">15 phút</option>
                  <option value="60">1 giờ</option>
                  <option value="1440">24 giờ</option>
                  <option value="">Không giới hạn</option>
                </select>
              </label>
            </div>

            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <label htmlFor="order-expected-amount" className="field-label">
                  Số tiền cần thu (VND — nhập 0 nếu khách tự điền)
                </label>
                <strong className="amount-credit mono" style={{ fontSize: '13.5px' }}>
                  {expectedAmount > 0 ? formatVND(expectedAmount) : 'Khách tự điền số tiền'}
                </strong>
              </div>
              <input
                id="order-expected-amount"
                type="text"
                inputMode="numeric"
                className="input mono"
                placeholder="0 — để trống hoặc nhập 0 nếu khách tự điền"
                value={amountInput}
                onChange={(e) => handleAmountInputChange(e.target.value)}
              />
              {expectedAmount >= 1_000 && (
                <div style={{ fontSize: '12px', color: 'var(--emerald-ink)', fontWeight: 600 }}>
                  Bằng chữ: {amountToVietnameseWords(expectedAmount)}
                </div>
              )}
              {smartSuggestions.length > 0 && (
                <div
                  className="chip-group"
                  style={{ alignItems: 'center', marginTop: 2 }}
                  role="group"
                  aria-label="Gợi ý mệnh giá theo số đang nhập"
                >
                  <span style={{ fontSize: '12px', color: 'var(--ink-muted)', fontWeight: 600 }}>
                    Gợi ý nhanh:
                  </span>
                  {smartSuggestions.map((val) => (
                    <button
                      key={val}
                      type="button"
                      className="filter-chip is-active"
                      onClick={() => applyAmount(val)}
                    >
                      {formatVND(val)}
                    </button>
                  ))}
                </div>
              )}
              <div
                className="chip-group"
                style={{ marginTop: 2 }}
                role="group"
                aria-label="Chọn nhanh số tiền phổ biến"
              >
                {QUICK_ORDER_AMOUNTS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`filter-chip${expectedAmount === item.value ? ' is-active' : ''}`}
                    onClick={() => applyAmount(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
                {recentCustomAmounts.map((val) => (
                  <button
                    key={`recent-${val}`}
                    type="button"
                    className={`filter-chip${expectedAmount === val ? ' is-active' : ''}`}
                    onClick={() => applyAmount(val)}
                  >
                    Gần đây: {formatVND(val)}
                  </button>
                ))}
              </div>
            </div>

            <details className="flat-well" open={accounts.length === 0}>
              <summary style={{ cursor: 'pointer', fontSize: '12.5px', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                {accounts.length > 0 ? 'Tuỳ chỉnh / nhập tài khoản nhận khác' : 'Thông tin tài khoản nhận chuyển khoản'}
              </summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Ngân hàng nhận</span>
                    <select className="select" value={bankCode} onChange={(e) => setBankCode(e.target.value)}>
                      {VIETQR_BANKS.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.shortName} ({b.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Số tài khoản nhận</span>
                    <input
                      className="input mono"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      required
                    />
                  </label>
                </div>

                <label className="field">
                  <span className="field-label">Chủ tài khoản</span>
                  <input
                    className="input"
                    value={accountHolder}
                    onChange={(e) => setAccountHolder(e.target.value.toUpperCase())}
                    required
                  />
                </label>
              </div>
            </details>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={creating}>
                <Plus size={15} aria-hidden="true" />
                <span>{creating ? 'Đang tạo...' : 'Tạo Link thanh toán'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Danh sách Link thanh toán ({links.length})</h2>
          </div>
          <div className="chip-group">
            {(
              [
                ['', 'Tất cả'],
                ['pending', 'Chờ thanh toán'],
                ['underpaid', 'Thiếu tiền'],
                ['paid', 'Đã đủ'],
                ['overpaid', 'Thừa tiền'],
                ['expired', 'Hết hạn'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val || 'all'}
                type="button"
                className={`filter-chip${statusFilter === val ? ' is-active' : ''}`}
                onClick={() => setStatusFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap">
          {links.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon" aria-hidden="true">
                <Link2 size={20} />
              </div>
              <h3>Chưa có Link thanh toán nào</h3>
              <p>Tạo link ở biểu mẫu phía trên để gửi cho khách và theo dõi đối soát tự động.</p>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Đơn hàng</th>
                  <th>Tài khoản</th>
                  <th>Cần thu / Đã nhận</th>
                  <th>Trạng thái</th>
                  <th>Link gửi khách</th>
                  <th className="align-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {links.map((lk) => {
                  const payUrl = `${origin}/pay/${lk.slug}`;
                  const dt = formatShortDateTime(lk.created_at);
                  const diff = lk.expected_amount > 0 ? lk.paid_amount - lk.expected_amount : 0;
                  return (
                    <tr key={lk.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{lk.title}</div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                          <CopyChip value={lk.order_code} label="mã đơn" />
                          {lk.customer_name && (
                            <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>{lk.customer_name}</span>
                          )}
                          <span className="mono" style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                            {dt.date} {dt.time}
                          </span>
                        </div>
                      </td>
                      <td>
                        <BankBadge code={lk.bank_code} name={lk.bank_name} />
                        <div className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: 3 }}>
                          {lk.account_number}
                        </div>
                      </td>
                      <td className="mono">
                        <div>
                          Cần: <strong>{lk.expected_amount > 0 ? formatVND(lk.expected_amount) : 'Tuỳ ý'}</strong>
                        </div>
                        <div className={lk.paid_amount > 0 ? 'amount-credit' : ''} style={{ fontSize: '12.5px' }}>
                          Đã nhận: {formatVND(lk.paid_amount)}
                          {lk.status === 'underpaid' && ` (Thiếu ${formatVND(Math.abs(diff))})`}
                          {lk.status === 'overpaid' && ` (Dư ${formatVND(diff)})`}
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={lk.status} />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <CopyButton value={payUrl} label="link thanh toán" text="Chép Link" size="sm" />
                          <a
                            href={`/pay/${lk.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm"
                          >
                            <ExternalLink size={13} aria-hidden="true" />
                            <span>Mở</span>
                          </a>
                        </div>
                      </td>
                      <td className="align-right">
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          {(lk.status === 'pending' || lk.status === 'underpaid') && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void handleCancel(lk.id)}
                              title="Huỷ link"
                            >
                              <XCircle size={13} aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => void handleDelete(lk.id)}
                            title="Xoá"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
