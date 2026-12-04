import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Sparkles, Download, ShieldCheck, QrCode, Copy, Share2, Check, Monitor, Settings } from 'lucide-react';
import type { BankAccountRecord } from '../../shared/types';
import { findBank, VIETQR_BANKS } from '../../shared/banks';
import { buildVietQRImageUrl, formatVND, generateVietQRPayload } from '../../shared/vietqr';
import { api } from '../api';
import { CopyButton, CopyChip, useToast } from '../components/Toast';
import type { SettingsSection } from './SettingsView';

const QUICK_AMOUNTS: ReadonlyArray<{ label: string; value: number }> = [
  { label: 'Khách tự nhập (0đ)', value: 0 },
  { label: '20k', value: 20_000 },
  { label: '50k', value: 50_000 },
  { label: '100k', value: 100_000 },
  { label: '200k', value: 200_000 },
  { label: '500k', value: 500_000 },
  { label: '1 triệu', value: 1_000_000 },
];

const POPULAR_BANK_CODES = ['TPB', 'VBA', 'VCB', 'MB', 'ACB', 'TCB', 'BIDV', 'VPB', 'CAKE', 'ICB'] as const;

export function VietQrView({
  appTitle = 'Pay Personal',
  refreshTrigger = 0,
  onNavigate,
  onOpenSettings,
}: {
  appTitle?: string;
  refreshTrigger?: number;
  onNavigate?: (tab: string) => void;
  onOpenSettings?: (section?: SettingsSection) => void;
}) {
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [selectedBankCode, setSelectedBankCode] = useState('TPB');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [activePrefix, setActivePrefix] = useState('DH');
  const [amount, setAmount] = useState<number>(100_000);
  const [orderCode, setOrderCode] = useState('DH1024');
  const [qrPreviewDataUrl, setQrPreviewDataUrl] = useState('');
  const [busyAction, setBusyAction] = useState<'download' | 'copy' | 'share' | null>(null);
  const [copiedImg, setCopiedImg] = useState(false);

  const { notify } = useToast();

  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const loadAccounts = useCallback(async () => {
    try {
      const res = await api.listBankAccounts();
      const list = Array.isArray(res?.data) ? res.data : [];
      setAccounts(list);
      if (list.length > 0 && (!accountNumber || !list.some((a) => a.account_number === accountNumber))) {
        const def = list.find((a) => a.is_default) || list[0];
        setSelectedBankCode(def.bank_code);
        setAccountNumber(def.account_number);
        setAccountHolder(def.account_holder);
        setActivePrefix(def.default_prefix || 'DH');
        setOrderCode(`${def.default_prefix || 'DH'}${Math.floor(1000 + Math.random() * 9000)}`);
      }
    } catch {
      // non-fatal
    }
  }, [accountNumber]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts, refreshTrigger]);

  const activeBank = useMemo(
    () => findBank(selectedBankCode) || VIETQR_BANKS[0],
    [selectedBankCode],
  );

  const popularBanks = useMemo(
    () => POPULAR_BANK_CODES.map((c) => findBank(c)).filter((b): b is NonNullable<typeof b> => Boolean(b)),
    [],
  );

  const emvPayload = useMemo(() => {
    if (!accountNumber.trim()) return '';
    try {
      return generateVietQRPayload({
        bin: activeBank.bin,
        accountNumber: accountNumber.trim(),
        amount: amount > 0 ? amount : undefined,
        addInfo: orderCode.trim() || undefined,
      });
    } catch {
      return '';
    }
  }, [activeBank, accountNumber, amount, orderCode]);

  useEffect(() => {
    if (!emvPayload) {
      setQrPreviewDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(emvPayload, {
      margin: 1,
      width: 224,
      color: { dark: '#0b1426', light: '#ffffff' },
    }).then((url) => {
      if (!cancelled) setQrPreviewDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [emvPayload]);

  const vietQrImgUrl = useMemo(() => {
    if (!accountNumber.trim()) return '';
    return buildVietQRImageUrl({
      bankCode: activeBank.code,
      accountNumber: accountNumber.trim(),
      accountHolder: accountHolder.trim(),
      amount: amount > 0 ? amount : undefined,
      addInfo: orderCode.trim(),
    });
  }, [activeBank, accountNumber, accountHolder, amount, orderCode]);

  const renderQrCardBlob = async (): Promise<Blob> => {
    const qrDataUrl = await QRCode.toDataURL(emvPayload, {
      margin: 1,
      width: 440,
      color: { dark: '#0b1426', light: '#ffffff' },
    });

    const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = qrDataUrl;
    });

    const width = 720;
    const height = 900;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ tạo ảnh');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#0b1426';
    ctx.fillRect(0, 0, width, 112);
    ctx.fillStyle = '#1d70e8';
    ctx.fillRect(0, 108, width, 4);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 28px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(appTitle, 42, 56);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 17px "Be Vietnam Pro", sans-serif';
    ctx.fillText('Quét mã chuyển khoản nhanh 24/7', 42, 84);

    ctx.fillStyle = '#60a5fa';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('VIETQR · NAPAS 247', width - 42, 66);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 26px "Be Vietnam Pro", sans-serif';
    ctx.fillText(activeBank.shortName, width / 2, 168);

    const qrSize = 420;
    const qrX = (width - qrSize) / 2;
    const qrY = 196;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(qrX - 16, qrY - 16, qrSize + 32, qrSize + 32);
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

    if (amount > 0) {
      ctx.fillStyle = '#0b6b43';
      ctx.font = '700 36px "JetBrains Mono", monospace';
      ctx.fillText(formatVND(amount), width / 2, 684);
    } else {
      ctx.fillStyle = '#334155';
      ctx.font = '600 24px "Be Vietnam Pro", sans-serif';
      ctx.fillText('Quét mã & nhập số tiền thanh toán', width / 2, 684);
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillText(`STK: ${accountNumber.trim()}`, width / 2, 734);

    if (accountHolder.trim()) {
      ctx.fillStyle = '#334155';
      ctx.font = '600 20px "Be Vietnam Pro", sans-serif';
      ctx.fillText(accountHolder.trim().toUpperCase(), width / 2, 768);
    }

    if (orderCode.trim()) {
      ctx.fillStyle = '#155dcc';
      ctx.font = '700 21px "JetBrains Mono", monospace';
      ctx.fillText(`Nội dung CK: ${orderCode.trim()}`, width / 2, 808);
    }

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, height - 56, width, 56);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, height - 56, width, 1);
    ctx.fillStyle = '#526071';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText('VietQR NAPAS 247 · Chuyển khoản trực tiếp vào tài khoản', width / 2, height - 22);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Không thể xuất dữ liệu ảnh PNG');
    return blob;
  };

  const handleDownloadPng = async () => {
    if (!emvPayload) return;
    setBusyAction('download');
    try {
      const blob = await renderQrCardBlob();
      const pngUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `vietqr-${activeBank.code.toLowerCase()}-${(orderCode || accountNumber).trim().toLowerCase()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(pngUrl);
      notify('Đã tải ảnh mã QR về máy');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tải ảnh mã QR', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyPng = async () => {
    if (!emvPayload) return;
    setBusyAction('copy');
    try {
      const blob = await renderQrCardBlob();
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImg(true);
        window.setTimeout(() => setCopiedImg(false), 1800);
        notify('Đã sao chép ảnh QR — bạn có thể dán thẳng vào Zalo, Messenger, Telegram');
      } else {
        await handleDownloadPng();
      }
    } catch {
      notify('Trình duyệt này chưa hỗ trợ chép ảnh trực tiếp, hãy bấm Tải ảnh mã QR', 'info');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePng = async () => {
    if (!emvPayload || !canWebShare) return;
    setBusyAction('share');
    try {
      const blob = await renderQrCardBlob();
      const file = new File([blob], `vietqr-${activeBank.code.toLowerCase()}.png`, { type: 'image/png' });
      await navigator.share({
        title: `Mã QR thanh toán ${activeBank.shortName}`,
        text: `${activeBank.shortName} - STK ${accountNumber.trim()}${amount > 0 ? ` - ${formatVND(amount)}` : ''}${orderCode.trim() ? ` - ND: ${orderCode.trim()}` : ''}`,
        files: navigator.canShare?.({ files: [file] }) ? [file] : undefined,
      });
    } catch {
      // user cancelled share sheet
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>Tạo mã QR nhận tiền</h1>
          <p>
            Tạo thẻ VietQR điền sẵn số tiền và mã đơn hàng để sao chép hoặc chia sẻ ngay cho người chuyển.
          </p>
        </div>
        {onNavigate && (
          <div className="header-actions">
            <button type="button" className="btn" onClick={() => onNavigate('qrdisplay')}>
              <Monitor size={15} aria-hidden="true" />
              <span>Mở Màn hình QR tại quầy</span>
            </button>
          </div>
        )}
      </header>

      <div className="vietqr-layout">
        {/* Left: Generator Controls & Saved Beneficiary Accounts */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Thông tin nhận chuyển khoản</h2>
                <p className="panel-sub">Mã QR bên phải sẽ tự động cập nhật ngay khi bạn nhập.</p>
              </div>
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
              {accounts.length > 0 ? (
                <div className="field">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="field-label">Chọn tài khoản nhận tiền đã lưu</span>
                    {onOpenSettings && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenSettings('accounts')}
                      >
                        <Settings size={12} aria-hidden="true" />
                        <span>Quản lý tài khoản tại Cài đặt →</span>
                      </button>
                    )}
                  </div>
                  <div className="chip-group">
                    {accounts.map((acc) => {
                      const isCurrent =
                        acc.bank_code === selectedBankCode && acc.account_number === accountNumber;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          className={`filter-chip${isCurrent ? ' is-active' : ''}`}
                          onClick={() => {
                            const pfx = acc.default_prefix || 'DH';
                            setSelectedBankCode(acc.bank_code);
                            setAccountNumber(acc.account_number);
                            setAccountHolder(acc.account_holder);
                            setActivePrefix(pfx);
                            setOrderCode(`${pfx}${Math.floor(1000 + Math.random() * 9000)}`);
                          }}
                        >
                          <span>
                            {acc.bank_name} · <span className="mono">{acc.account_number}</span>
                            {acc.is_default ? ' ★' : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flat-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                    Chưa có tài khoản nhận cố định trong Cài đặt.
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

              <div className="field">
                <span className="field-label">Nội dung chuyển khoản / Mã đơn</span>
                <div className="copy-row">
                  <input
                    className="input mono"
                    value={orderCode}
                    onChange={(e) => setOrderCode(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    title="Đổi mã đơn ngẫu nhiên mới"
                    onClick={() =>
                      setOrderCode(`${activePrefix}${Math.floor(10000 + Math.random() * 90000)}`)
                    }
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>Mã mới</span>
                  </button>
                </div>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="field-label">Số tiền cần thu (VND)</span>
                  <strong className="amount-credit" style={{ fontSize: '13.5px' }}>
                    {amount > 0 ? formatVND(amount) : 'Khách tự nhập tiền'}
                  </strong>
                </div>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  className="input mono"
                  value={amount}
                  onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))}
                />
                <div className="chip-group" style={{ marginTop: 4 }} role="group" aria-label="Chọn nhanh số tiền">
                  {QUICK_AMOUNTS.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={`filter-chip${amount === item.value ? ' is-active' : ''}`}
                      onClick={() => setAmount(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <details className="flat-well" open={accounts.length === 0}>
                <summary style={{ cursor: 'pointer', fontSize: '12.5px', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  {accounts.length > 0 ? 'Hoặc nhập nhanh số tài khoản khác (tạm thời)' : 'Hoặc nhập nhanh số tài khoản tạm thời'}
                </summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
                  <div className="bank-quick-grid" role="group" aria-label="Chọn nhanh ngân hàng phổ biến">
                    {popularBanks.map((b) => {
                      const active = selectedBankCode === b.code;
                      return (
                        <button
                          key={b.code}
                          type="button"
                          className={`bank-quick-btn${active ? ' is-active' : ''}`}
                          onClick={() => setSelectedBankCode(b.code)}
                        >
                          <img
                            src={b.logo}
                            alt=""
                            aria-hidden="true"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                          <span>{b.shortName}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Hoặc chọn trong 40+ ngân hàng VN</span>
                      <select
                        className="select"
                        value={selectedBankCode}
                        onChange={(e) => setSelectedBankCode(e.target.value)}
                      >
                        {VIETQR_BANKS.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.shortName} ({b.code})
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span className="field-label">Số tài khoản nhận tiền</span>
                      <input
                        className="input mono"
                        placeholder="VD: 1234567890"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                      />
                    </label>
                  </div>

                  <label className="field">
                    <span className="field-label">Tên chủ tài khoản (không dấu)</span>
                    <input
                      className="input"
                      placeholder="VD: NGUYEN VAN A"
                      value={accountHolder}
                      onChange={(e) => setAccountHolder(e.target.value.toUpperCase())}
                    />
                  </label>
                </div>
              </details>
            </div>
          </section>
        </div>

        {/* Right: Branded VietQR Card Preview with Copy / Share / Download */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Thẻ mã QR gửi khách</h2>
              <p className="panel-sub">Chép ảnh dán thẳng vào Zalo / Messenger hoặc tải về máy.</p>
            </div>
          </div>

          <div
            className="panel-body"
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}
          >
            {!emvPayload ? (
              <div className="empty-state">
                <div className="empty-state-icon" aria-hidden="true">
                  <QrCode size={20} />
                </div>
                <h3>Nhập số tài khoản ở khung bên trái</h3>
                <p>
                  Thẻ thanh toán VietQR chuẩn ngân hàng sẽ hiển thị ngay lập tức để bạn sao chép hoặc tải ảnh về điện thoại.
                </p>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
                  <button
                    type="button"
                    className={`btn btn-primary${copiedImg ? ' is-copied-btn' : ''}`}
                    disabled={busyAction !== null}
                    onClick={() => void handleCopyPng()}
                  >
                    {copiedImg ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                    <span>{copiedImg ? 'Đã chép ảnh QR!' : 'Chép ảnh gửi Zalo'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn"
                    disabled={busyAction !== null}
                    onClick={() => void handleDownloadPng()}
                  >
                    <Download size={15} aria-hidden="true" />
                    <span>{busyAction === 'download' ? 'Đang tạo...' : 'Tải ảnh mã QR'}</span>
                  </button>

                  {canWebShare && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busyAction !== null}
                      onClick={() => void handleSharePng()}
                    >
                      <Share2 size={15} aria-hidden="true" />
                      <span>Chia sẻ</span>
                    </button>
                  )}
                </div>

                <div className="vietqr-standee">
                  <div className="vietqr-standee-head">
                    <div className="vietqr-brand-lockup">
                      <span className="vietqr-brand-dot" aria-hidden="true">
                        <ShieldCheck size={15} />
                      </span>
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontWeight: 700, fontSize: '14px', lineHeight: 1.2 }}>{appTitle}</div>
                        <div style={{ fontSize: '12px', color: '#94a3b8' }}>Quét mã chuyển khoản 24/7</div>
                      </div>
                    </div>
                    <span className="vietqr-napas-tag">NAPAS 247</span>
                  </div>

                  <div className="vietqr-standee-body">
                    <div className="vietqr-bank-bar">
                      {activeBank.logo && (
                        <img
                          src={activeBank.logo}
                          alt=""
                          aria-hidden="true"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      )}
                      <span>{activeBank.shortName}</span>
                    </div>

                    <div className="vietqr-frame">
                      {qrPreviewDataUrl && (
                        <img
                          src={qrPreviewDataUrl}
                          alt={`Mã VietQR ${activeBank.shortName}`}
                          width={224}
                          height={224}
                          style={{ display: 'block' }}
                        />
                      )}
                    </div>

                    <div className="vietqr-amount-box mono">
                      {amount > 0 ? formatVND(amount) : 'Khách tự nhập số tiền'}
                    </div>

                    <div className="vietqr-standee-meta">
                      <div className="vietqr-meta-row">
                        <span>Số tài khoản</span>
                        <CopyChip
                          value={accountNumber.trim()}
                          label="số tài khoản"
                          className="code-chip-neutral"
                        />
                      </div>

                      {accountHolder.trim() && (
                        <div className="vietqr-meta-row">
                          <span>Chủ tài khoản</span>
                          <strong style={{ fontSize: '13px' }}>{accountHolder.trim()}</strong>
                        </div>
                      )}

                      {orderCode.trim() && (
                        <div className="vietqr-meta-row">
                          <span>Nội dung CK</span>
                          <CopyChip value={orderCode.trim()} label="nội dung chuyển khoản" />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="vietqr-standee-foot">
                    <span>Chuẩn VietQR ngân hàng</span>
                    <span className="mono">CRC {emvPayload.slice(-4)}</span>
                  </div>
                </div>

                <details className="raw-details" style={{ width: '100%' }}>
                  <summary>
                    <span>Dành cho tích hợp Web: Link nhúng ảnh &amp; Chuỗi EMVCo gốc</span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="field">
                      <span className="field-label">Liên kết ảnh VietQR.io (dùng nhúng vào hoá đơn / website)</span>
                      <div className="copy-row">
                        <input readOnly className="input mono" value={vietQrImgUrl} aria-label="Link ảnh VietQR.io" />
                        <CopyButton value={vietQrImgUrl} label="liên kết ảnh VietQR" text="Chép Link" size="sm" />
                      </div>
                    </div>

                    <div className="field">
                      <span className="field-label">Chuỗi dữ liệu QR EMVCo gốc</span>
                      <div className="copy-row">
                        <input readOnly className="input mono" value={emvPayload} aria-label="Chuỗi EMVCo QR" />
                        <CopyButton value={emvPayload} label="chuỗi EMVCo QR" text="Chép mã" size="sm" />
                      </div>
                    </div>
                  </div>
                </details>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
