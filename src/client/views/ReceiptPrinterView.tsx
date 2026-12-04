import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Palette,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BankAccountRecord,
  BillSeqMode,
  CatalogItem,
  ReceiptDividerStyle,
  ReceiptFontStyle,
  ReceiptLogoShape,
  ReceiptStyleConfig,
  TransactionRecord,
} from '../../shared/types';
import { findBank, VIETQR_BANKS } from '../../shared/banks';
import { DEFAULT_RECEIPT_STYLE, formatBillCode } from '../../shared/catalog';
import { formatVND, generateVietQRPayload } from '../../shared/vietqr';
import { amountToVietnameseWords } from '../../shared/vn-speech';
import { api } from '../api';
import { useToast } from '../components/Toast';
import {
  downscaleImageToLogoDataUrl,
  generatePresetLogoPngDataUrl,
  PRESET_LOGO_EMBLEMS,
  RECEIPT_ACCENT_SWATCHES,
  RECEIPT_TEMPLATES,
  renderStyledReceiptBlob,
  resolveEffectiveStyle,
  type ReceiptTemplateMeta,
} from '../receipt-templates';
import { formatShortDateTime } from './DashboardView';
import type { SettingsSection } from './SettingsView';

function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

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

  // Custom bill fields + default bill numbering config
  const [billConfig, setBillConfig] = useState<{
    prefix: string;
    mode: BillSeqMode;
    nextSeq: number;
  }>({ prefix: 'HD', mode: 'date_random', nextSeq: 1 });
  const billInitializedRef = useRef(false);
  const [billNumber, setBillNumber] = useState(() => formatBillCode('HD', 'date_random', 1));
  const [customerName, setCustomerName] = useState('Khách lẻ');
  const [items, setItems] = useState<BillItem[]>([
    { id: '1', name: 'Sản phẩm / Dịch vụ 1', qty: 1, price: 150_000 },
  ]);
  const [discount, setDiscount] = useState(0);
  const [includeQrOnBill, setIncludeQrOnBill] = useState(true);
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [selectedAccId, setSelectedAccId] = useState<number | ''>('');
  const [billQrDataUrl, setBillQrDataUrl] = useState('');

  // Product Catalog search & quick picker
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogApiConfigured, setCatalogApiConfigured] = useState(false);
  const [catalogSourceError, setCatalogSourceError] = useState<string | null>(null);
  const [savingMenu, setSavingMenu] = useState(false);

  // PNG Export state
  const [exportBusy, setExportBusy] = useState<'download' | 'copy' | null>(null);
  const [copiedImg, setCopiedImg] = useState(false);

  // Receipt Template, Logo & Custom Style
  const [receiptStyle, setReceiptStyle] = useState<ReceiptStyleConfig>(DEFAULT_RECEIPT_STYLE);
  const [receiptLogo, setReceiptLogo] = useState('');
  const [activePresetEmblem, setActivePresetEmblem] = useState<string | null>(null);
  const [logoUrlInput, setLogoUrlInput] = useState('');
  const [fetchingLogo, setFetchingLogo] = useState(false);
  const [savingStyle, setSavingStyle] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement>(null);

  const { notify } = useToast();

  useEffect(() => {
    if (initialTransaction) {
      setMode('transaction');
      setSelectedTxId(initialTransaction.id);
      setSelectedTx(initialTransaction);
    }
  }, [initialTransaction]);

  const loadCatalog = useCallback(async (showToast = false) => {
    setCatalogLoading(true);
    try {
      const catRes = await api.getCatalogItems();
      setCatalogItems(catRes.data.items);
      setCatalogApiConfigured(catRes.data.api_configured);
      setCatalogSourceError(catRes.data.source_error);
      if (showToast) {
        if (catRes.data.source_error) {
          notify(`Không lấy được sản phẩm từ API: ${catRes.data.source_error}`, 'error');
        } else {
          notify(`Đã tải ${catRes.data.items.length} món / dịch vụ`);
        }
      }
    } catch {
      // non-fatal
    } finally {
      setCatalogLoading(false);
    }
  }, [notify]);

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
        const nextBillCfg = {
          prefix: cfg.bill_prefix || 'HD',
          mode: cfg.bill_seq_mode || 'date_random',
          nextSeq: cfg.bill_next_seq || 1,
        };
        setBillConfig(nextBillCfg);
        if (!billInitializedRef.current) {
          billInitializedRef.current = true;
          setBillNumber(formatBillCode(nextBillCfg.prefix, nextBillCfg.mode, nextBillCfg.nextSeq));
        }
        if (cfg.receipt_style) {
          setReceiptStyle(cfg.receipt_style);
        }
        setReceiptLogo(cfg.receipt_logo || '');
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
    void loadCatalog();
  }, [loadData, loadCatalog, refreshTrigger]);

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

  const generateNextBillCode = async () => {
    if (billConfig.mode === 'counter') {
      const next = billConfig.nextSeq + 1;
      setBillNumber(formatBillCode(billConfig.prefix, 'counter', next));
      setBillConfig((prev) => ({ ...prev, nextSeq: next }));
      try {
        await api.updateSettings({ bill_next_seq: next });
      } catch {
        // non-fatal
      }
      return;
    }
    setBillNumber(formatBillCode(billConfig.prefix, billConfig.mode, billConfig.nextSeq));
  };

  const filteredCatalog = useMemo(() => {
    const q = normalizeSearchText(catalogQuery);
    const list = q
      ? catalogItems.filter((item) => {
          const haystack = normalizeSearchText(`${item.name} ${item.sku || ''} ${item.category || ''} ${item.price}`);
          return haystack.includes(q);
        })
      : catalogItems;
    return list.slice(0, 24);
  }, [catalogItems, catalogQuery]);

  const pickCatalogItem = (chosen: CatalogItem) => {
    setItems((prev) => {
      const isSinglePlaceholder =
        prev.length === 1 &&
        (prev[0].name.trim() === '' || prev[0].name === 'Sản phẩm / Dịch vụ 1');
      if (isSinglePlaceholder) {
        return [{ id: String(Date.now()), name: chosen.name, qty: 1, price: chosen.price }];
      }
      const existingIdx = prev.findIndex(
        (it) => it.name.trim().toLowerCase() === chosen.name.trim().toLowerCase() && it.price === chosen.price,
      );
      if (existingIdx >= 0) {
        return prev.map((it, idx) => (idx === existingIdx ? { ...it, qty: it.qty + 1 } : it));
      }
      return [...prev, { id: String(Date.now()), name: chosen.name, qty: 1, price: chosen.price }];
    });
  };

  const saveCurrentItemsToPreset = async () => {
    const cleanRows = items
      .map((it, idx) => ({
        id: `preset-${Date.now()}-${idx}`,
        name: it.name.trim().slice(0, 120),
        price: Math.max(0, Math.round(Number(it.price) || 0)),
      }))
      .filter((it) => it.name && it.name !== 'Sản phẩm / Dịch vụ 1');
    if (cleanRows.length === 0) {
      notify('Hãy nhập tên ít nhất 1 món / dịch vụ trước khi lưu vào menu', 'error');
      return;
    }
    setSavingMenu(true);
    try {
      const existingSet = await api.getSettings();
      const prevPresets = existingSet.data.catalog_preset_items || [];
      const merged = [...prevPresets];
      const seen = new Set(prevPresets.map((p) => `${p.name.toLowerCase()}::${p.price}`));
      let addedCount = 0;
      for (const row of cleanRows) {
        const key = `${row.name.toLowerCase()}::${row.price}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(row);
          addedCount += 1;
        }
      }
      await api.updateSettings({ catalog_preset_items: merged });
      await loadCatalog();
      notify(addedCount > 0 ? `Đã lưu thêm ${addedCount} món vào menu chọn nhanh` : 'Các món này đã có sẵn trong menu');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không lưu được menu món mẫu', 'error');
    } finally {
      setSavingMenu(false);
    }
  };

  const activeTx =
    selectedTx || recentTxs.find((t) => t.id === Number(selectedTxId)) || null;
  const txDt = activeTx ? formatShortDateTime(activeTx.transaction_date) : null;
  const nowDt = formatShortDateTime(new Date().toISOString());

  const { meta: tplMeta, align: effectiveAlign, divider: effectiveDivider } = useMemo(
    () => resolveEffectiveStyle(receiptStyle),
    [receiptStyle],
  );

  const applyTemplatePreset = (tpl: ReceiptTemplateMeta) => {
    setReceiptStyle((prev) => ({
      ...prev,
      template: tpl.id,
      accent_color: tpl.defaultAccent,
      font_style: tpl.defaultFont,
      header_align: 'auto',
      divider_style: 'auto',
    }));
    if (activePresetEmblem) {
      setReceiptLogo(generatePresetLogoPngDataUrl(activePresetEmblem, tpl.defaultAccent, shop.shopName || appTitle));
    }
  };

  const updateAccentColor = (hex: string) => {
    setReceiptStyle((prev) => ({ ...prev, accent_color: hex }));
    if (activePresetEmblem) {
      setReceiptLogo(generatePresetLogoPngDataUrl(activePresetEmblem, hex, shop.shopName || appTitle));
    }
  };

  const handleSelectPresetEmblem = (key: string) => {
    const png = generatePresetLogoPngDataUrl(key, receiptStyle.accent_color, shop.shopName || appTitle);
    setActivePresetEmblem(key);
    setReceiptLogo(png);
    setReceiptStyle((prev) => ({ ...prev, show_logo: true }));
  };

  const handleUploadLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compactUrl = await downscaleImageToLogoDataUrl(file);
      setActivePresetEmblem(null);
      setReceiptLogo(compactUrl);
      setReceiptStyle((prev) => ({ ...prev, show_logo: true }));
      notify('Đã nạp ảnh logo vào bản xem trước (nhớ bấm Lưu phong cách làm mặc định)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không xử lý được ảnh logo', 'error');
    }
  };

  const handleFetchLogoUrl = async () => {
    const cleanUrl = logoUrlInput.trim();
    if (!cleanUrl) return;
    setFetchingLogo(true);
    try {
      const res = await api.fetchLogoAsDataUrl(cleanUrl);
      const compactUrl = await downscaleImageToLogoDataUrl(res.data.data_url);
      setActivePresetEmblem(null);
      setReceiptLogo(compactUrl);
      setReceiptStyle((prev) => ({ ...prev, show_logo: true }));
      setLogoUrlInput('');
      notify('Đã tải logo từ đường dẫn (nhớ bấm Lưu phong cách làm mặc định)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được ảnh logo từ đường dẫn', 'error');
    } finally {
      setFetchingLogo(false);
    }
  };

  const handleSaveReceiptDesign = async () => {
    setSavingStyle(true);
    try {
      await api.updateSettings({
        receipt_logo: receiptLogo,
        receipt_style: receiptStyle,
      });
      notify('Đã lưu mẫu hoá đơn, logo & phong cách riêng làm mặc định');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không lưu được mẫu hoá đơn mặc định', 'error');
    } finally {
      setSavingStyle(false);
    }
  };

  const renderReceiptImageBlob = async (): Promise<Blob> =>
    renderStyledReceiptBlob({
      mode,
      paperSize,
      appTitle,
      shop,
      style: receiptStyle,
      logoDataUrl: receiptLogo,
      activeTx,
      txFormattedDt: txDt,
      billNumber,
      nowFormattedDt: nowDt,
      customerName,
      items,
      subtotal,
      discount,
      grandTotal,
      includeQrOnBill,
      chosenAccount,
      billQrDataUrl,
    });

  const handleDownloadReceiptImage = async () => {
    setExportBusy('download');
    try {
      const blob = await renderReceiptImageBlob();
      const pngUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const code = mode === 'transaction' && activeTx ? `phieu-thu-${activeTx.id}` : `hoa-don-${billNumber.toLowerCase()}`;
      a.href = pngUrl;
      a.download = `${code}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(pngUrl);
      notify('Đã tải ảnh hoá đơn về máy');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tải ảnh hoá đơn', 'error');
    } finally {
      setExportBusy(null);
    }
  };

  const handleCopyReceiptImage = async () => {
    setExportBusy('copy');
    try {
      const blob = await renderReceiptImageBlob();
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImg(true);
        window.setTimeout(() => setCopiedImg(false), 1800);
        notify('Đã sao chép ảnh hoá đơn — bạn có thể dán thẳng vào Zalo hoặc Messenger');
      } else {
        await handleDownloadReceiptImage();
      }
    } catch {
      notify('Trình duyệt này chưa hỗ trợ chép ảnh trực tiếp, hãy bấm Tải ảnh hoá đơn', 'info');
    } finally {
      setExportBusy(null);
    }
  };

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
          <button
            type="button"
            className="btn"
            disabled={exportBusy !== null || (mode === 'transaction' && !activeTx)}
            onClick={() => void handleDownloadReceiptImage()}
          >
            <Download size={15} aria-hidden="true" />
            <span>{exportBusy === 'download' ? 'Đang tạo ảnh...' : 'Tải ảnh hoá đơn'}</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={exportBusy !== null || (mode === 'transaction' && !activeTx)}
            onClick={() => void handleCopyReceiptImage()}
          >
            {copiedImg ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            <span>{copiedImg ? 'Đã chép ảnh' : 'Chép ảnh'}</span>
          </button>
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
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="field-label">Số hoá đơn / Mã đơn</span>
                        {onOpenSettings && (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => onOpenSettings('accounts')}
                          >
                            <Settings size={11} aria-hidden="true" />
                            <span>Mẫu {billConfig.prefix} · Sửa →</span>
                          </button>
                        )}
                      </div>
                      <div className="copy-row">
                        <input
                          className="input mono"
                          value={billNumber}
                          onChange={(e) => setBillNumber(e.target.value.toUpperCase())}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Tạo số hoá đơn mới theo mẫu đã cài"
                          aria-label="Tạo số hoá đơn mới"
                          onClick={() => void generateNextBillCode()}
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

                  <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <ShoppingBag size={14} aria-hidden="true" />
                        <span>Chọn nhanh sản phẩm / dịch vụ</span>
                      </strong>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => void loadCatalog(true)}
                          disabled={catalogLoading}
                        >
                          <RefreshCw size={12} className={catalogLoading ? 'spin-icon' : ''} aria-hidden="true" />
                          <span>{catalogLoading ? 'Đang tải...' : 'Làm mới SP'}</span>
                        </button>
                        {onOpenSettings && (
                          <button type="button" className="link-btn" onClick={() => onOpenSettings('accounts')}>
                            <Settings size={12} aria-hidden="true" />
                            <span>Gắn nguồn / Sửa menu →</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ position: 'relative' }}>
                      <Search
                        size={14}
                        style={{
                          position: 'absolute',
                          left: 11,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--ink-muted)',
                          pointerEvents: 'none',
                        }}
                        aria-hidden="true"
                      />
                      <input
                        className="input"
                        style={{ paddingLeft: 32 }}
                        placeholder="Gõ tìm tên món / dịch vụ hoặc mã (nhấn Enter để chọn món đầu tiên)..."
                        value={catalogQuery}
                        onChange={(e) => setCatalogQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (filteredCatalog.length > 0) {
                              pickCatalogItem(filteredCatalog[0]);
                              setCatalogQuery('');
                            }
                          }
                        }}
                      />
                    </div>

                    {catalogSourceError && (
                      <div style={{ fontSize: '12px', color: 'var(--danger)' }}>
                        Nguồn API báo lỗi: {catalogSourceError}
                      </div>
                    )}

                    {filteredCatalog.length > 0 ? (
                      <div className="chip-group" role="group" aria-label="Danh sách món chọn nhanh">
                        {filteredCatalog.map((item, idx) => (
                          <button
                            key={`${item.id}-${idx}`}
                            type="button"
                            className="filter-chip"
                            onClick={() => pickCatalogItem(item)}
                            title={item.sku ? `Mã: ${item.sku}` : undefined}
                          >
                            + {item.name} · <strong className="mono">{formatVND(item.price)}</strong>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                        {catalogQuery.trim()
                          ? 'Không tìm thấy món khớp từ khoá. Bạn vẫn có thể gõ trực tiếp ở danh sách bên dưới.'
                          : catalogApiConfigured
                            ? 'Nguồn sản phẩm đang trống.'
                            : 'Chưa có danh sách món sẵn. Bạn có thể gõ các món bên dưới rồi bấm "Lưu vào menu mẫu", hoặc vào Cài đặt để gắn link web / Google Trang tính / dùng câu lệnh AI tạo JSON.'}
                      </div>
                    )}
                  </div>

                  <div className="field">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="field-label">Danh sách món / dịch vụ</span>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => void saveCurrentItemsToPreset()}
                          disabled={savingMenu}
                        >
                          <span>{savingMenu ? 'Đang lưu...' : 'Lưu vào menu mẫu'}</span>
                        </button>
                        <button type="button" className="link-btn" onClick={addBillRow}>
                          <Plus size={13} aria-hidden="true" />
                          <span>Thêm dòng</span>
                        </button>
                      </div>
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
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Palette size={17} aria-hidden="true" />
                  <span>Mẫu hoá đơn (10 kiểu), Logo &amp; Phong cách riêng</span>
                </h2>
                <p className="panel-sub">
                  Chọn 1 trong 10 hình dáng hoá đơn bên dưới, gắn logo cửa hàng và tuỳ chỉnh màu sắc theo thương hiệu của bạn.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={savingStyle}
                onClick={() => void handleSaveReceiptDesign()}
              >
                <Save size={13} aria-hidden="true" />
                <span>{savingStyle ? 'Đang lưu...' : 'Lưu làm mặc định'}</span>
              </button>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="field">
                <span className="field-label">10 Mẫu hoá đơn với hình dáng &amp; phong cách khác nhau</span>
                <div className="template-picker-grid" role="radiogroup" aria-label="Chọn mẫu hoá đơn">
                  {RECEIPT_TEMPLATES.map((tpl) => {
                    const active = receiptStyle.template === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`template-card${active ? ' is-active' : ''}`}
                        onClick={() => applyTemplatePreset(tpl)}
                        style={{ ['--tpl-c' as string]: tpl.defaultAccent }}
                      >
                        <div className={`template-mini-shape shape-${tpl.id}`} aria-hidden="true" />
                        <div className="template-card-title">{tpl.name}</div>
                        <div className="template-card-sub">{tpl.shapeLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <ImageIcon size={15} aria-hidden="true" />
                    <span>Logo cửa hàng trên đầu hoá đơn</span>
                  </strong>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12.5px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={receiptStyle.show_logo}
                      onChange={(e) => setReceiptStyle((p) => ({ ...p, show_logo: e.target.checked }))}
                    />
                    <span>Hiện logo</span>
                  </label>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  {receiptLogo ? (
                    <img
                      src={receiptLogo}
                      alt="Xem trước logo cửa hàng"
                      width={52}
                      height={52}
                      className={`r-logo-img is-${receiptStyle.logo_shape}`}
                      style={{ border: '1px solid var(--border-subtle)' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 10,
                        border: '1px dashed var(--border-strong)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--ink-muted)',
                        fontSize: '11px',
                      }}
                    >
                      Chưa có
                    </div>
                  )}

                  <input
                    ref={logoFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => void handleUploadLogoFile(e)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => logoFileInputRef.current?.click()}
                  >
                    <Upload size={13} aria-hidden="true" />
                    <span>Tải ảnh logo từ máy</span>
                  </button>

                  {receiptLogo && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setActivePresetEmblem(null);
                        setReceiptLogo('');
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                      <span>Xoá logo</span>
                    </button>
                  )}
                </div>

                <div className="field">
                  <span className="field-label">Hoặc chọn nhanh 1 trong 10 biểu tượng ngành nghề</span>
                  <div className="chip-group">
                    {PRESET_LOGO_EMBLEMS.map((em) => (
                      <button
                        key={em.key}
                        type="button"
                        className={`filter-chip${activePresetEmblem === em.key ? ' is-active' : ''}`}
                        onClick={() => handleSelectPresetEmblem(em.key)}
                      >
                        {em.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">Khung &amp; Kích cỡ logo</span>
                    <div className="chip-group">
                      {(
                        [
                          ['rounded', 'Bo góc'],
                          ['circle', 'Hình tròn'],
                          ['square', 'Hình vuông'],
                        ] as Array<[ReceiptLogoShape, string]>
                      ).map(([shape, label]) => (
                        <button
                          key={shape}
                          type="button"
                          className={`filter-chip${receiptStyle.logo_shape === shape ? ' is-active' : ''}`}
                          onClick={() => setReceiptStyle((p) => ({ ...p, logo_shape: shape }))}
                        >
                          {label}
                        </button>
                      ))}
                      {(
                        [
                          [42, 'Nhỏ'],
                          [56, 'Vừa'],
                          [74, 'Lớn'],
                        ] as const
                      ).map(([sz, label]) => (
                        <button
                          key={sz}
                          type="button"
                          className={`filter-chip${receiptStyle.logo_size === sz ? ' is-active' : ''}`}
                          onClick={() => setReceiptStyle((p) => ({ ...p, logo_size: sz }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <span className="field-label">Lấy logo từ đường dẫn ảnh có sẵn</span>
                    <div className="copy-row">
                      <input
                        type="url"
                        className="input mono"
                        placeholder="https://tenmien.vn/logo.png"
                        value={logoUrlInput}
                        onChange={(e) => setLogoUrlInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={fetchingLogo || !logoUrlInput.trim()}
                        onClick={() => void handleFetchLogoUrl()}
                      >
                        <span>{fetchingLogo ? 'Đang tải...' : 'Lấy ảnh'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <span className="field-label">Màu chủ đạo hoá đơn</span>
                  <div className="color-swatch-row">
                    {RECEIPT_ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        aria-label={`Chọn màu ${sw.label}`}
                        title={sw.label}
                        className={`color-swatch-btn${receiptStyle.accent_color.toLowerCase() === sw.hex ? ' is-active' : ''}`}
                        style={{ background: sw.hex }}
                        onClick={() => updateAccentColor(sw.hex)}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Chọn màu tuỳ ý"
                      value={receiptStyle.accent_color}
                      onChange={(e) => updateAccentColor(e.target.value)}
                      style={{ width: 32, height: 28, padding: 1, border: '1px solid var(--border-subtle)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }}
                    />
                  </div>
                </div>

                <div className="field">
                  <span className="field-label">Kiểu chữ &amp; Căn lề tiêu đề</span>
                  <div className="chip-group">
                    {(
                      [
                        ['sans', 'Hiện đại'],
                        ['mono', 'Máy in bill'],
                        ['serif', 'Thanh lịch'],
                      ] as Array<[ReceiptFontStyle, string]>
                    ).map(([f, label]) => (
                      <button
                        key={f}
                        type="button"
                        className={`filter-chip${receiptStyle.font_style === f ? ' is-active' : ''}`}
                        onClick={() => setReceiptStyle((p) => ({ ...p, font_style: f }))}
                      >
                        {label}
                      </button>
                    ))}
                    {(
                      [
                        ['center', 'Căn giữa'],
                        ['left', 'Căn trái'],
                      ] as const
                    ).map(([al, label]) => (
                      <button
                        key={al}
                        type="button"
                        className={`filter-chip${effectiveAlign === al ? ' is-active' : ''}`}
                        onClick={() => setReceiptStyle((p) => ({ ...p, header_align: al }))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Đường kẻ phân tách</span>
                  <select
                    className="select"
                    value={receiptStyle.divider_style}
                    onChange={(e) =>
                      setReceiptStyle((p) => ({ ...p, divider_style: e.target.value as 'auto' | ReceiptDividerStyle }))
                    }
                  >
                    <option value="auto">Tự động theo mẫu ({tplMeta.defaultDivider})</option>
                    <option value="dashed">Nét đứt (- - - -)</option>
                    <option value="dotted">Chấm tròn (. . . .)</option>
                    <option value="solid">Nét liền (————)</option>
                    <option value="double">Kẻ đôi trang trọng (════)</option>
                    <option value="ornament">Hoa văn ở giữa (— ❖ —)</option>
                  </select>
                </label>

                <label className="field">
                  <span className="field-label">Khẩu hiệu dưới tên cửa hàng (tuỳ chọn)</span>
                  <input
                    className="input"
                    placeholder="VD: Cà phê rang xay nguyên chất · Open 7h-22h"
                    value={receiptStyle.custom_tagline}
                    onChange={(e) => setReceiptStyle((p) => ({ ...p, custom_tagline: e.target.value }))}
                  />
                </label>
              </div>

              <div className="field">
                <span className="field-label">Con dấu đóng trên hoá đơn (tuỳ chọn)</span>
                <div className="chip-group" style={{ alignItems: 'center' }}>
                  {['', 'ĐÃ THANH TOÁN', 'CHỜ THANH TOÁN', 'KHÁCH VIP'].map((st) => (
                    <button
                      key={st || 'none'}
                      type="button"
                      className={`filter-chip${receiptStyle.stamp_label === st ? ' is-active' : ''}`}
                      onClick={() => setReceiptStyle((p) => ({ ...p, stamp_label: st }))}
                    >
                      {st || 'Không đóng dấu'}
                    </button>
                  ))}
                  <input
                    className="input mono"
                    style={{ maxWidth: 190 }}
                    placeholder="Hoặc tự gõ chữ dấu..."
                    value={receiptStyle.stamp_label}
                    onChange={(e) => setReceiptStyle((p) => ({ ...p, stamp_label: e.target.value.toUpperCase().slice(0, 36) }))}
                  />
                </div>
              </div>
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
              <p className="panel-sub">{tplMeta.name} · {tplMeta.shapeLabel}</p>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={exportBusy !== null || (mode === 'transaction' && !activeTx)}
                onClick={() => void handleDownloadReceiptImage()}
              >
                <Download size={13} aria-hidden="true" />
                <span>Tải ảnh</span>
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => window.print()}>
                <Printer size={13} aria-hidden="true" />
                <span>In ngay</span>
              </button>
            </div>
          </div>

          <div className="receipt-canvas">
            <article
              className={`printable-receipt-sheet paper-${paperSize} tpl-${receiptStyle.template} font-${receiptStyle.font_style} header-${effectiveAlign}`}
              style={{ ['--r-accent' as string]: receiptStyle.accent_color }}
            >
              <div className="r-header">
                {receiptStyle.show_logo && receiptLogo && (
                  <div className="r-logo-wrap">
                    <img
                      src={receiptLogo}
                      alt={`Logo ${shop.shopName || appTitle}`}
                      width={receiptStyle.logo_size}
                      height={receiptStyle.logo_size}
                      className={`r-logo-img is-${receiptStyle.logo_shape}`}
                    />
                  </div>
                )}
                <div className="r-shop">{shop.shopName || appTitle}</div>
                {receiptStyle.custom_tagline && <div className="r-tagline">{receiptStyle.custom_tagline}</div>}
                {shop.address && <div className="r-sub">{shop.address}</div>}
                {shop.phone && <div className="r-sub">ĐT: {shop.phone}</div>}
              </div>

              {effectiveDivider === 'ornament' ? (
                <div className="r-divider-ornament" aria-hidden="true">❖</div>
              ) : (
                <div className={`r-divider div-${effectiveDivider}`} />
              )}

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

                    <div className={receiptStyle.template === 'ticket_stub' ? 'r-ticket-perf' : `r-divider div-${effectiveDivider}`} />

                    <div className="r-total-box">
                      <div className="r-total-label">
                        {activeTx.transaction_type === 'debit' ? 'SỐ TIỀN ĐÃ CHI' : 'ĐÃ THANH TOÁN'}
                      </div>
                      <div className="r-total-val mono">{formatVND(activeTx.amount)}</div>
                      <div className="r-words">({amountToVietnameseWords(activeTx.amount)})</div>
                      {receiptStyle.stamp_label && (
                        <div className="r-stamp-wrap">
                          <span className="r-stamp-badge">{receiptStyle.stamp_label}</span>
                        </div>
                      )}
                    </div>

                    {activeTx.description && (
                      <>
                        <div className={`r-divider div-${effectiveDivider}`} />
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

                  <div className={`r-divider div-${effectiveDivider}`} />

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

                  <div className={receiptStyle.template === 'ticket_stub' ? 'r-ticket-perf' : `r-divider div-${effectiveDivider}`} />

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
                    {receiptStyle.stamp_label && (
                      <div className="r-stamp-wrap">
                        <span className="r-stamp-badge">{receiptStyle.stamp_label}</span>
                      </div>
                    )}
                  </div>

                  {includeQrOnBill && chosenAccount && billQrDataUrl && (
                    <>
                      <div className={`r-divider div-${effectiveDivider}`} />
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

              {effectiveDivider === 'ornament' ? (
                <div className="r-divider-ornament" aria-hidden="true">❖</div>
              ) : (
                <div className={`r-divider div-${effectiveDivider}`} />
              )}
              <div className="r-footer">{shop.footerNote || 'Cảm ơn Quý khách!'}</div>
            </article>
          </div>
        </section>
      </div>
    </div>
  );
}
