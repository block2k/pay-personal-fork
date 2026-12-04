import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  AlertTriangle,
  Clock,
  Download,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { PublicPaymentCheckout } from '../../shared/types';
import { findBank } from '../../shared/banks';
import { formatVND, generateVietQRPayload } from '../../shared/vietqr';
import { amountToVietnameseWords } from '../../shared/vn-speech';
import { api } from '../api';
import { CopyChip, useToast } from '../components/Toast';

export function PublicCheckoutView({ slug }: { slug: string }) {
  const [checkout, setCheckout] = useState<PublicPaymentCheckout | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [countdownLabel, setCountdownLabel] = useState('');
  const { notify } = useToast();

  const loadCheckout = useCallback(async () => {
    try {
      const res = await api.getPublicPayLink(slug);
      setCheckout(res.data);
      setNotFound(false);
    } catch {
      if (!checkout) setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [slug, checkout]);

  useEffect(() => {
    void loadCheckout();
  }, [slug]);

  useEffect(() => {
    document.title = checkout
      ? `${checkout.title} — ${checkout.app_title}`
      : 'Thanh toán chuyển khoản — Pay Personal';
  }, [checkout]);

  const isTerminal =
    checkout?.status === 'paid' ||
    checkout?.status === 'overpaid' ||
    checkout?.status === 'expired' ||
    checkout?.status === 'cancelled';

  useEffect(() => {
    if (!checkout || isTerminal) return;
    const timer = window.setInterval(() => {
      void loadCheckout();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [checkout, isTerminal, loadCheckout]);

  useEffect(() => {
    if (!checkout?.expires_at || isTerminal) {
      setCountdownLabel('');
      return;
    }
    const updateTimer = () => {
      const diffSec = Math.max(0, Math.floor((new Date(checkout.expires_at!).getTime() - Date.now()) / 1000));
      if (diffSec <= 0) {
        setCountdownLabel('Đã hết hạn');
        void loadCheckout();
        return;
      }
      const m = Math.floor(diffSec / 60);
      const s = diffSec % 60;
      setCountdownLabel(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    };
    updateTimer();
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [checkout?.expires_at, isTerminal, loadCheckout]);

  const amountToTransfer = useMemo(() => {
    if (!checkout) return 0;
    if (checkout.expected_amount <= 0) return 0;
    return checkout.status === 'underpaid' ? checkout.remaining_amount : checkout.expected_amount;
  }, [checkout]);

  const emvPayload = useMemo(() => {
    if (!checkout) return '';
    try {
      return generateVietQRPayload({
        bin: checkout.bank_bin,
        accountNumber: checkout.account_number,
        amount: amountToTransfer > 0 ? amountToTransfer : undefined,
        addInfo: checkout.order_code,
      });
    } catch {
      return '';
    }
  }, [checkout, amountToTransfer]);

  useEffect(() => {
    if (!emvPayload) {
      setQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(emvPayload, {
      margin: 1,
      width: 280,
      color: { dark: '#0b1426', light: '#ffffff' },
    }).then((url) => {
      if (!cancelled) setQrUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [emvPayload]);

  const handleDownloadQr = () => {
    if (!qrUrl || !checkout) return;
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `vietqr-${checkout.order_code.toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    notify('Đã tải ảnh QR về máy');
  };

  if (loading) {
    return (
      <main className="public-shell">
        <div className="public-card">
          <div className="skeleton" style={{ height: 32, width: '60%', marginBottom: 16 }} />
          <div className="skeleton" style={{ height: 280, width: '100%' }} />
        </div>
      </main>
    );
  }

  if (notFound || !checkout) {
    return (
      <main className="public-shell">
        <div className="public-card" style={{ textAlign: 'center', padding: 36 }}>
          <XCircle size={40} style={{ color: 'var(--danger)', marginBottom: 10 }} aria-hidden="true" />
          <h1 style={{ margin: '0 0 8px', fontSize: '20px' }}>Liên kết thanh toán không tồn tại</h1>
          <p style={{ color: 'var(--ink-secondary)', margin: 0 }}>
            Link thanh toán này đã bị xoá hoặc đường dẫn không chính xác. Vui lòng liên hệ người bán để nhận lại mã mới.
          </p>
        </div>
      </main>
    );
  }

  const bankInfo = findBank(checkout.bank_code);

  return (
    <main className="public-shell">
      <div className="public-card">
        <div className="public-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="brand-mark" aria-hidden="true">
              <ShieldCheck size={18} />
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '15px', color: '#ffffff' }}>{checkout.app_title}</div>
              <div style={{ fontSize: '12px', color: '#94a3b8' }}>Quét mã ngân hàng — xác nhận tự động 24/7</div>
            </div>
          </div>
          {countdownLabel && (
            <span className="badge badge-warning mono">
              <Clock size={12} aria-hidden="true" />
              <span>{countdownLabel}</span>
            </span>
          )}
        </div>

        <div className="public-body">
          <div style={{ textAlign: 'center', marginBottom: 14 }}>
            <h1 style={{ margin: 0, fontSize: '19px', fontWeight: 700 }}>{checkout.title}</h1>
            <div style={{ fontSize: '13px', color: 'var(--ink-muted)', marginTop: 4 }}>
              Mã đơn: <strong className="mono">{checkout.order_code}</strong>
              {checkout.customer_name ? ` · Khách hàng: ${checkout.customer_name}` : ''}
            </div>
          </div>

          {(checkout.status === 'paid' || checkout.status === 'overpaid') && (
            <div className="kiosk-paid-banner" style={{ borderRadius: 12 }}>
              <div className="kiosk-paid-icon">
                <CheckCircle2 size={46} aria-hidden="true" />
              </div>
              <div className="kiosk-paid-title">
                {checkout.status === 'overpaid' ? 'ĐÃ THANH TOÁN (CHUYỂN DƯ)' : 'THANH TOÁN THÀNH CÔNG'}
              </div>
              <div className="kiosk-paid-amount mono">+{formatVND(checkout.paid_amount)}</div>
              <div className="kiosk-paid-words">{amountToVietnameseWords(checkout.paid_amount)}</div>
              {checkout.status === 'overpaid' && checkout.expected_amount > 0 && (
                <div className="badge badge-info">
                  Số tiền đơn: {formatVND(checkout.expected_amount)} · Chuyển dư:{' '}
                  {formatVND(checkout.paid_amount - checkout.expected_amount)}
                </div>
              )}
            </div>
          )}

          {(checkout.status === 'expired' || checkout.status === 'cancelled') && (
            <div className="notice notice-danger" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
              <XCircle size={28} aria-hidden="true" />
              <strong>
                {checkout.status === 'expired' ? 'Đơn thanh toán đã hết hạn' : 'Đơn thanh toán đã bị huỷ'}
              </strong>
              <span style={{ fontSize: '13px' }}>Vui lòng liên hệ cửa hàng nếu bạn vẫn muốn hoàn tất thanh toán.</span>
            </div>
          )}

          {(checkout.status === 'pending' || checkout.status === 'underpaid') && (
            <>
              {checkout.status === 'underpaid' && (
                <div className="notice notice-warning" style={{ marginBottom: 14 }}>
                  <AlertTriangle size={18} style={{ flexShrink: 0 }} aria-hidden="true" />
                  <div style={{ fontSize: '13px' }}>
                    <strong>Đã nhận một phần: {formatVND(checkout.paid_amount)}</strong>
                    <div>
                      Vui lòng chuyển bổ sung đúng số tiền còn thiếu{' '}
                      <strong className="mono">{formatVND(checkout.remaining_amount)}</strong> bên dưới để hoàn tất đơn.
                    </div>
                  </div>
                </div>
              )}

              <div className="public-qr-center">
                <div className="vietqr-bank-bar" style={{ marginBottom: 10 }}>
                  {bankInfo?.logo && (
                    <img
                      src={bankInfo.logo}
                      alt=""
                      aria-hidden="true"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  )}
                  <span>{checkout.bank_name}</span>
                </div>

                <div className="kiosk-qr-box">
                  {qrUrl && (
                    <img
                      src={qrUrl}
                      alt={`Mã VietQR ${checkout.order_code}`}
                      width={240}
                      height={240}
                      style={{ display: 'block' }}
                    />
                  )}
                </div>

                <div style={{ marginTop: 12 }}>
                  <div className="kiosk-amount-num mono" style={{ fontSize: '26px' }}>
                    {amountToTransfer > 0 ? formatVND(amountToTransfer) : 'Nhập số tiền tuỳ ý'}
                  </div>
                  {amountToTransfer > 0 && (
                    <div className="kiosk-amount-words">({amountToVietnameseWords(amountToTransfer)})</div>
                  )}
                </div>
              </div>

              <div className="kiosk-meta-grid" style={{ maxWidth: 'none', marginTop: 14 }}>
                <div className="kiosk-meta-item">
                  <span>Ngân hàng</span>
                  <strong>{checkout.bank_name}</strong>
                </div>
                <div className="kiosk-meta-item">
                  <span>Số tài khoản</span>
                  <CopyChip value={checkout.account_number} label="số tài khoản" className="code-chip-neutral" />
                </div>
                <div className="kiosk-meta-item">
                  <span>Chủ tài khoản</span>
                  <strong>{checkout.account_holder}</strong>
                </div>
                {amountToTransfer > 0 && (
                  <div className="kiosk-meta-item">
                    <span>Số tiền</span>
                    <CopyChip value={String(amountToTransfer)} label="số tiền" className="code-chip-neutral" />
                  </div>
                )}
                <div className="kiosk-meta-item">
                  <span>Nội dung CK (bắt buộc)</span>
                  <CopyChip value={checkout.order_code} label="nội dung chuyển khoản" />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
                <span className="kiosk-wait-foot">
                  <span className="pulse-dot" aria-hidden="true" />
                  <span>Đang tự động kiểm tra giao dịch...</span>
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-sm" onClick={() => void loadCheckout()}>
                    <RefreshCw size={13} aria-hidden="true" />
                    <span>Kiểm tra ngay</span>
                  </button>
                  <button type="button" className="btn btn-sm btn-primary" onClick={handleDownloadQr}>
                    <Download size={13} aria-hidden="true" />
                    <span>Tải ảnh QR</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
