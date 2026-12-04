import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  Landmark,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  Send,
  Shield,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  BankAccountRecord,
  BillSeqMode,
  CatalogFieldMapping,
  CatalogItem,
  CatalogMappingPreset,
  EdgeCapabilities,
  ParsedTransactionResult,
} from '../../shared/types';
import { DEFAULT_AUTHORIZED_EMAIL_SENDERS, VIETQR_BANKS } from '../../shared/banks';
import {
  buildCatalogAiPrompts,
  CATALOG_MAPPING_PRESETS,
  DEFAULT_CATALOG_MAPPING,
  formatBillCode,
  parseQuickMenuLines,
  sanitizeBillPrefix,
  sanitizeCatalogMapping,
} from '../../shared/catalog';
import { getReceiptTemplateMeta } from '../receipt-templates';
import { formatVND } from '../../shared/vietqr';
import { buildTransactionTtsPrompt } from '../../shared/vn-speech';
import { api } from '../api';
import {
  getVietnameseVoices,
  playTingTingSound,
  speakVietnamese,
  subscribeVietnameseVoices,
  unlockAudioEngine,
  type NativeVoiceOption,
} from '../audio';
import { CopyButton, useToast } from '../components/Toast';
import {
  VOICE_PREFS_EVENT,
  loadVoicePrefs,
  saveVoicePrefs,
  type SpeechEngineMode,
  type VoicePrefs,
} from '../realtime';

export type SettingsSection = 'accounts' | 'alerts' | 'parser' | 'security';

const AI_MODEL_OPTIONS = [
  { value: '@cf/meta/llama-3.1-8b-instruct-fp8', label: 'Tiêu chuẩn (Nhanh, nhẹ)' },
  { value: '@cf/meta/llama-3.2-3b-instruct', label: 'Gọn nhẹ (Tốc độ cao)' },
  { value: '@cf/google/gemma-3-12b-it', label: 'Hiểu tiếng Việt chi tiết' },
  { value: '@cf/qwen/qwen3-30b-a3b-fp8', label: 'Độ chính xác cao nhất' },
] as const;

const DEFAULT_QR_TAGS = ['THANH TOAN', 'BAN 01', 'BAN 02', 'MANG VE'];

export function SettingsView({
  refreshTrigger = 0,
  edgeCapabilities,
  accessEmail,
  initialSection = 'accounts',
  onSettingsSaved,
  onNavigate,
}: {
  refreshTrigger?: number;
  edgeCapabilities?: EdgeCapabilities;
  accessEmail?: string | null;
  initialSection?: SettingsSection;
  onSettingsSaved?: () => void;
  onNavigate?: (tab: string) => void;
}) {
  const [subTab, setSubTab] = useState<SettingsSection>(initialSection);

  useEffect(() => {
    setSubTab(initialSection);
  }, [initialSection]);

  // D1 Settings state
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [shopName, setShopName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('Cảm ơn Quý khách và hẹn gặp lại!');
  const [qrSubtitle, setQrSubtitle] = useState('Quét mã VietQR để thanh toán');
  const [qrPresetTags, setQrPresetTags] = useState<string[]>(DEFAULT_QR_TAGS);
  const [newQrTagInput, setNewQrTagInput] = useState('');

  // Bill Numbering & Product Catalog
  const [billPrefix, setBillPrefix] = useState('HD');
  const [billSeqMode, setBillSeqMode] = useState<BillSeqMode>('date_random');
  const [billNextSeq, setBillNextSeq] = useState(1);
  const [catalogApiUrl, setCatalogApiUrl] = useState('');
  const [catalogApiKey, setCatalogApiKey] = useState('');
  const [catalogMapping, setCatalogMapping] = useState<CatalogFieldMapping>(DEFAULT_CATALOG_MAPPING);
  const [showCatalogKey, setShowCatalogKey] = useState(false);
  const [catalogSourceMode, setCatalogSourceMode] = useState<'url' | 'paste_json'>('url');
  const [pastedAiJson, setPastedAiJson] = useState('');
  const [showMapperFields, setShowMapperFields] = useState(false);
  const [activeAiPromptTab, setActiveAiPromptTab] = useState<'api_endpoint' | 'google_sheets' | 'extract_or_mcp'>('api_endpoint');
  const [catalogPresetItems, setCatalogPresetItems] = useState<CatalogItem[]>([]);
  const [newMenuItemName, setNewMenuItemName] = useState('');
  const [newMenuItemPrice, setNewMenuItemPrice] = useState('');
  const [bulkMenuText, setBulkMenuText] = useState('');
  const [testingCatalog, setTestingCatalog] = useState(false);
  const [catalogTestResult, setCatalogTestResult] = useState<{
    count: number;
    sample: CatalogItem[];
    allItems: CatalogItem[];
    detectedArrayPaths: string[];
    sampleKeys: string[];
    rawSample: Record<string, unknown>[];
  } | null>(null);

  const [prefixes, setPrefixes] = useState<string[]>(['DH', 'ORD', 'PAY']);
  const [newPrefixInput, setNewPrefixInput] = useState('');
  const [strictWhitelist, setStrictWhitelist] = useState(true);
  const [allowedSendersText, setAllowedSendersText] = useState('');
  const [teleEnabled, setTeleEnabled] = useState(false);
  const [teleToken, setTeleToken] = useState('');
  const [teleChatId, setTeleChatId] = useState('');
  const [aiFallbackEnabled, setAiFallbackEnabled] = useState(true);
  const [aiModel, setAiModel] = useState('@cf/meta/llama-3.1-8b-instruct-fp8');
  const [staffViewerEnabled, setStaffViewerEnabled] = useState(false);
  const [staffAllowedBanks, setStaffAllowedBanks] = useState<string[]>([]);

  // Bank Accounts CRUD state
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [newBankCode, setNewBankCode] = useState('VCB');
  const [newAccNum, setNewAccNum] = useState('');
  const [newHolder, setNewHolder] = useState('');
  const [newAccPrefix, setNewAccPrefix] = useState('DH');
  const [newMakeDefault, setNewMakeDefault] = useState(true);
  const [savingAcc, setSavingAcc] = useState(false);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);

  // Voice Announcer (device-local preferences synced across tabs via VOICE_PREFS_EVENT)
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [nativeVoices, setNativeVoices] = useState<NativeVoiceOption[]>(() => getVietnameseVoices());
  const [testingVoice, setTestingVoice] = useState(false);

  // Workers AI Test state
  const [aiTestText, setAiTestText] = useState(
    'Hóa đơn đã đến kỳ thanh toán Hóa đơn CTĐL Lâm Đồng (PC13EE0307424) tháng này của bạn là 284.416đ. Nếu chưa thanh toán, chạm để thanh toán ngay nhé!',
  );
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    ai_bound: boolean;
    model: string;
    used_ai: boolean;
    ai_reason?: string;
    parsed: ParsedTransactionResult;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [testingTele, setTestingTele] = useState(false);

  const [showApiKey, setShowApiKey] = useState(false);
  const [showHmac, setShowHmac] = useState(false);
  const [showTeleToken, setShowTeleToken] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState<'api_key' | 'hmac' | 'staff_token' | null>(null);
  const [rotating, setRotating] = useState(false);

  const { notify } = useToast();

  const applyLoaded = (s: AppSettings) => {
    setSettings(s);
    setShopName(s.shop_name || '');
    setShopPhone(s.shop_phone || '');
    setShopAddress(s.shop_address || '');
    setReceiptFooter(s.receipt_footer || 'Cảm ơn Quý khách và hẹn gặp lại!');
    setQrSubtitle(s.qr_subtitle || 'Quét mã VietQR để thanh toán');
    setQrPresetTags(s.qr_preset_tags?.length ? s.qr_preset_tags : DEFAULT_QR_TAGS);
    setBillPrefix(s.bill_prefix || 'HD');
    setBillSeqMode(s.bill_seq_mode || 'date_random');
    setBillNextSeq(s.bill_next_seq || 1);
    setCatalogApiUrl(s.catalog_api_url || '');
    setCatalogApiKey(s.catalog_api_key || '');
    const loadedMap = s.catalog_mapping ? sanitizeCatalogMapping(s.catalog_mapping) : DEFAULT_CATALOG_MAPPING;
    setCatalogMapping(loadedMap);
    if (loadedMap.preset !== 'auto' || loadedMap.name_path || loadedMap.price_path || loadedMap.items_path) {
      setShowMapperFields(true);
    }
    setCatalogPresetItems(Array.isArray(s.catalog_preset_items) ? s.catalog_preset_items : []);
    setPrefixes(s.order_prefixes);
    setStrictWhitelist(s.strict_email_whitelist);
    setAllowedSendersText(s.allowed_email_senders.join('\n'));
    setTeleEnabled(s.telegram_enabled);
    setTeleToken(s.telegram_bot_token);
    setTeleChatId(s.telegram_chat_id);
    setAiFallbackEnabled(s.ai_fallback_enabled);
    setAiModel(s.ai_model || '@cf/meta/llama-3.1-8b-instruct-fp8');
    setStaffViewerEnabled(s.staff_viewer_enabled);
    setStaffAllowedBanks(s.staff_allowed_banks || []);
  };

  const load = useCallback(async () => {
    try {
      const [settingsRes, accountsRes] = await Promise.all([
        api.getSettings(),
        api.listBankAccounts(),
      ]);
      applyLoaded(settingsRes.data);
      setAccounts(accountsRes.data);
      if (accountsRes.data.length > 0) {
        setNewMakeDefault(false);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tải trang cài đặt', 'error');
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  useEffect(() => {
    const syncVoice = (e: Event) => {
      const custom = e as CustomEvent<VoicePrefs>;
      setVoicePrefs(custom.detail ?? loadVoicePrefs());
    };
    window.addEventListener(VOICE_PREFS_EVENT, syncVoice);
    const unsubVoices = subscribeVietnameseVoices(setNativeVoices);
    return () => {
      window.removeEventListener(VOICE_PREFS_EVENT, syncVoice);
      unsubVoices();
    };
  }, []);

  const updateVoicePrefs = (patch: Partial<VoicePrefs>) => {
    setVoicePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  };

  const parsedSenders = useMemo(
    () =>
      allowedSendersText
        .split(/\r?\n|,/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    [allowedSendersText],
  );

  const isDirty = useMemo(() => {
    if (!settings) return false;
    return (
      shopName.trim() !== (settings.shop_name || '') ||
      shopPhone.trim() !== (settings.shop_phone || '') ||
      shopAddress.trim() !== (settings.shop_address || '') ||
      receiptFooter.trim() !== (settings.receipt_footer || '') ||
      qrSubtitle.trim() !== (settings.qr_subtitle || '') ||
      qrPresetTags.join(',') !== (settings.qr_preset_tags || []).join(',') ||
      sanitizeBillPrefix(billPrefix, 'HD') !== (settings.bill_prefix || 'HD') ||
      billSeqMode !== (settings.bill_seq_mode || 'date_random') ||
      billNextSeq !== (settings.bill_next_seq || 1) ||
      catalogApiUrl.trim() !== (settings.catalog_api_url || '') ||
      catalogApiKey.trim() !== (settings.catalog_api_key || '') ||
      JSON.stringify(sanitizeCatalogMapping(catalogMapping)) !==
        JSON.stringify(sanitizeCatalogMapping(settings.catalog_mapping || DEFAULT_CATALOG_MAPPING)) ||
      JSON.stringify(catalogPresetItems) !== JSON.stringify(settings.catalog_preset_items || []) ||
      prefixes.join(',') !== settings.order_prefixes.join(',') ||
      strictWhitelist !== settings.strict_email_whitelist ||
      parsedSenders.join('\n') !== settings.allowed_email_senders.join('\n') ||
      teleEnabled !== settings.telegram_enabled ||
      teleToken.trim() !== settings.telegram_bot_token ||
      teleChatId.trim() !== settings.telegram_chat_id ||
      aiFallbackEnabled !== settings.ai_fallback_enabled ||
      aiModel.trim() !== settings.ai_model ||
      staffViewerEnabled !== settings.staff_viewer_enabled ||
      staffAllowedBanks.join(',') !== (settings.staff_allowed_banks || []).join(',')
    );
  }, [
    settings,
    shopName,
    shopPhone,
    shopAddress,
    receiptFooter,
    qrSubtitle,
    qrPresetTags,
    billPrefix,
    billSeqMode,
    billNextSeq,
    catalogApiUrl,
    catalogApiKey,
    catalogMapping,
    catalogPresetItems,
    prefixes,
    strictWhitelist,
    parsedSenders,
    teleEnabled,
    teleToken,
    teleChatId,
    aiFallbackEnabled,
    aiModel,
    staffViewerEnabled,
    staffAllowedBanks,
  ]);

  const addQrTag = () => {
    const cleaned = newQrTagInput.trim().toUpperCase().slice(0, 32);
    if (!cleaned) return;
    if (!qrPresetTags.includes(cleaned)) {
      setQrPresetTags((prev) => [...prev, cleaned].slice(0, 20));
    }
    setNewQrTagInput('');
  };

  const addPrefixTag = () => {
    const cleaned = newPrefixInput.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase().trim();
    if (!cleaned) return;
    if (!prefixes.includes(cleaned)) {
      setPrefixes((prev) => [...prev, cleaned]);
    }
    setNewPrefixInput('');
  };

  const removePrefixTag = (target: string) => {
    setPrefixes((prev) => prev.filter((p) => p !== target));
  };

  const addMenuItem = () => {
    const cleanName = newMenuItemName.trim().slice(0, 120);
    if (!cleanName) return;
    const price = Math.max(0, Math.round(Number(newMenuItemPrice.replace(/\D/g, '')) || 0));
    setCatalogPresetItems((prev) => [
      ...prev.filter((it) => !(it.name.toLowerCase() === cleanName.toLowerCase() && it.price === price)),
      { id: `preset-${Date.now()}`, name: cleanName, price },
    ].slice(0, 300));
    setNewMenuItemName('');
    setNewMenuItemPrice('');
  };

  const importBulkMenu = () => {
    const parsed = parseQuickMenuLines(bulkMenuText);
    if (parsed.length === 0) {
      notify('Chưa nhận diện được dòng món nào (VD: Cà phê sữa - 29k)', 'error');
      return;
    }
    setCatalogPresetItems((prev) => {
      const merged = [...prev];
      const seen = new Set(prev.map((it) => `${it.name.toLowerCase()}::${it.price}`));
      for (const item of parsed) {
        const key = `${item.name.toLowerCase()}::${item.price}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      return merged.slice(0, 300);
    });
    setBulkMenuText('');
    notify(`Đã thêm ${parsed.length} món / dịch vụ vào danh sách`);
  };

  const selectCatalogPreset = (preset: CatalogMappingPreset) => {
    if (preset === 'custom') {
      setCatalogMapping((prev) => ({ ...prev, preset: 'custom' }));
      setShowMapperFields(true);
      return;
    }
    setCatalogMapping({ ...CATALOG_MAPPING_PRESETS[preset] });
    setShowMapperFields(preset !== 'auto');
  };

  const updateMappingField = <K extends keyof CatalogFieldMapping>(key: K, value: CatalogFieldMapping[K]) => {
    setCatalogMapping((prev) => ({
      ...prev,
      preset: prev.preset === 'auto' ? 'custom' : prev.preset,
      [key]: value,
    }));
  };

  const handleTestCatalogApi = async () => {
    const isPasteMode = catalogSourceMode === 'paste_json';
    if (isPasteMode) {
      if (!pastedAiJson.trim()) {
        notify('Hãy dán đoạn dữ liệu JSON do AI xuất vào ô bên trên trước', 'error');
        return;
      }
    } else if (!catalogApiUrl.trim()) {
      notify('Hãy nhập đường dẫn lấy danh sách sản phẩm trước khi kiểm tra', 'error');
      return;
    }
    setTestingCatalog(true);
    setCatalogTestResult(null);
    try {
      const res = await api.testCatalogApi(
        isPasteMode
          ? { raw_json: pastedAiJson.trim(), mapping: catalogMapping }
          : {
              url: catalogApiUrl.trim(),
              api_key: catalogApiKey.trim() || undefined,
              mapping: catalogMapping,
            },
      );
      const data = res.data;
      setCatalogTestResult({
        count: data.count,
        sample: data.items.slice(0, 6),
        allItems: data.items,
        detectedArrayPaths: data.detected_array_paths,
        sampleKeys: data.sample_keys,
        rawSample: data.raw_sample,
      });
      if (data.count === 0 && (data.sample_keys.length > 0 || data.detected_array_paths.length > 0)) {
        setShowMapperFields(true);
        notify('Đã đọc được dữ liệu nhưng chưa khớp cột Tên món / Giá. Hãy chọn lại tên cột ở khung Ghép cột bên dưới!', 'info');
      } else {
        notify(`Đọc thành công: nhận diện được ${data.count} món / sản phẩm`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không kết nối được nguồn sản phẩm', 'error');
    } finally {
      setTestingCatalog(false);
    }
  };

  const importTestedItemsToPreset = () => {
    if (!catalogTestResult || catalogTestResult.allItems.length === 0) return;
    setCatalogPresetItems((prev) => {
      const merged = [...prev];
      const seen = new Set(prev.map((it) => `${it.name.toLowerCase()}::${it.price}`));
      for (const item of catalogTestResult.allItems) {
        const key = `${item.name.toLowerCase()}::${item.price}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      return merged.slice(0, 300);
    });
    notify(`Đã nạp ${catalogTestResult.allItems.length} món vào Danh sách lưu sẵn. Nhớ bấm "Lưu toàn bộ Cài đặt" bên dưới!`);
  };

  const aiPrompts = useMemo(
    () => buildCatalogAiPrompts(typeof window !== 'undefined' ? window.location.origin : ''),
    [],
  );
  const selectedAiPrompt = useMemo(
    () => aiPrompts.find((p) => p.id === activeAiPromptTab) || aiPrompts[0],
    [aiPrompts, activeAiPromptTab],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateSettings({
        shop_name: shopName.trim(),
        shop_phone: shopPhone.trim(),
        shop_address: shopAddress.trim(),
        receipt_footer: receiptFooter.trim(),
        qr_subtitle: qrSubtitle.trim(),
        qr_preset_tags: qrPresetTags,
        bill_prefix: sanitizeBillPrefix(billPrefix, 'HD'),
        bill_seq_mode: billSeqMode,
        bill_next_seq: Math.max(1, Math.floor(Number(billNextSeq) || 1)),
        catalog_api_url: catalogApiUrl.trim(),
        catalog_api_key: catalogApiKey.trim(),
        catalog_mapping: sanitizeCatalogMapping(catalogMapping),
        catalog_preset_items: catalogPresetItems,
        order_prefixes: prefixes,
        strict_email_whitelist: strictWhitelist,
        allowed_email_senders: parsedSenders,
        telegram_enabled: teleEnabled,
        telegram_bot_token: teleToken.trim(),
        telegram_chat_id: teleChatId.trim(),
        ai_fallback_enabled: aiFallbackEnabled,
        ai_model: aiModel.trim(),
        staff_viewer_enabled: staffViewerEnabled,
        staff_allowed_banks: staffAllowedBanks,
      });
      applyLoaded(res.data);
      onSettingsSaved?.();
      notify('Đã lưu cài đặt đồng bộ cho toàn bộ quầy thu ngân');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cài đặt thất bại', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAccNum.trim() || !newHolder.trim()) return;
    setSavingAcc(true);
    try {
      const cleanPrefix = newAccPrefix.trim().toUpperCase() || 'DH';
      const res = await api.createBankAccount({
        bank_code: newBankCode,
        account_number: newAccNum.trim(),
        account_holder: newHolder.trim().toUpperCase(),
        default_prefix: cleanPrefix,
        is_default: accounts.length === 0 || newMakeDefault,
      });
      setAccounts(res.data);
      setNewAccNum('');
      setNewHolder('');
      setNewMakeDefault(false);
      onSettingsSaved?.();
      notify('Đã lưu tài khoản ngân hàng — toàn bộ màn hình QR & Thu tiền sẽ tự dùng ngay');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể lưu tài khoản ngân hàng', 'error');
    } finally {
      setSavingAcc(false);
    }
  };

  const handleSetDefaultAcc = async (id: number) => {
    try {
      const res = await api.setDefaultBankAccount(id);
      setAccounts(res.data);
      onSettingsSaved?.();
      notify('Đã đặt làm tài khoản nhận tiền mặc định');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể đổi tài khoản mặc định', 'error');
    }
  };

  const handleDeleteAcc = async (id: number) => {
    try {
      await api.deleteBankAccount(id);
      setConfirmDelId(null);
      const refreshed = await api.listBankAccounts();
      setAccounts(refreshed.data);
      onSettingsSaved?.();
      notify('Đã xoá tài khoản khỏi danh bạ');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá tài khoản thất bại', 'error');
    }
  };

  const handleTestVoice = async () => {
    setTestingVoice(true);
    try {
      await unlockAudioEngine();
      if (voicePrefs.voiceEnabled) {
        const ttsPrompt = buildTransactionTtsPrompt(
          {
            amount: 250000,
            transaction_type: 'credit',
            bank_name: 'Vietcombank',
            order_id: 'DH1024',
          },
          {
            includeBank: voicePrefs.includeBank,
            includeOrder: voicePrefs.includeOrder,
          },
        );
        speakVietnamese(ttsPrompt, {
          rate: voicePrefs.rate,
          pitch: voicePrefs.pitch,
          volume: voicePrefs.volume,
          voicePreset: voicePrefs.voicePreset,
          engineMode: voicePrefs.engineMode,
          nativeVoiceURI: voicePrefs.nativeVoiceURI,
          playChimeFirst: voicePrefs.chimeEnabled,
          interruptCurrent: true,
        });
      } else if (voicePrefs.chimeEnabled) {
        playTingTingSound(voicePrefs.volume);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể phát âm thanh thử', 'error');
    } finally {
      setTestingVoice(false);
    }
  };

  const handleRotate = async (target: 'api_key' | 'hmac' | 'staff_token') => {
    setRotating(true);
    try {
      const res = await api.rotateKeys(target);
      applyLoaded(res.data);
      setConfirmRotate(null);
      notify(
        target === 'api_key'
          ? 'Đã tạo mã kết nối điện thoại mới (nhớ dán lại vào iPhone / Android)'
          : target === 'staff_token'
            ? 'Đã đổi đường dẫn chia sẻ cho Thu ngân (link cũ không còn hiệu lực)'
            : 'Đã tạo mã chữ ký bảo mật mới',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Đổi khoá thất bại', 'error');
    } finally {
      setRotating(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await api.testAi({ text: aiTestText, sender: 'MoMo' });
      setAiTestResult(res.data);
      notify(res.data.ai_bound ? 'Đã chạy kiểm tra bằng bộ lọc thông minh AI' : 'Bộ lọc thông minh AI chưa được bật ở máy chủ này', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi kiểm tra phân loại tin nhắn', 'error');
    } finally {
      setTestingAi(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTele(true);
    try {
      const saved = await api.updateSettings({
        telegram_enabled: true,
        telegram_bot_token: teleToken.trim(),
        telegram_chat_id: teleChatId.trim(),
      });
      applyLoaded(saved.data);
      const res = await api.testTelegram();
      if (res.data.ok) notify('Đã gửi tin nhắn mẫu tới Telegram của bạn!');
      else notify(res.data.description || 'Gửi Telegram thất bại — hãy kiểm tra lại mã bot và Chat ID', 'error');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi kết nối Telegram', 'error');
    } finally {
      setTestingTele(false);
    }
  };

  const displayApiKey = settings?.ingest_api_key
    ? showApiKey
      ? settings.ingest_api_key
      : `${settings.ingest_api_key.slice(0, 8)}••••••••••••••••••••`
    : '';

  const displayHmac = settings?.ingest_hmac_secret
    ? showHmac
      ? settings.ingest_hmac_secret
      : `${settings.ingest_hmac_secret.slice(0, 8)}••••••••••••••••••••`
    : '';

  const defaultAcc = accounts.find((a) => a.is_default) ?? accounts[0] ?? null;

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>Cài đặt cửa hàng</h1>
          <p>
            Thiết lập 1 lần duy nhất tài khoản ngân hàng, thông tin quán, loa đọc tiền và bảo mật — tự động áp dụng cho mọi màn hình thu tiền.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {defaultAcc && (
            <span className="badge badge-success mono">
              TK mặc định: {defaultAcc.bank_code} · {defaultAcc.account_number}
            </span>
          )}
          <span className={teleEnabled ? 'badge badge-brand' : 'badge badge-neutral'}>
            {teleEnabled ? 'Telegram Bật' : 'Telegram Tắt'}
          </span>
        </div>
      </header>

      {/* 4 Sub-tabs navigation */}
      <div style={{ marginBottom: 18 }}>
        <div className="segmented" role="tablist" aria-label="Nhóm cấu hình">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'accounts'}
            className={subTab === 'accounts' ? 'is-active' : ''}
            onClick={() => setSubTab('accounts')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Landmark size={14} aria-hidden="true" />
            <span>Tài khoản NH &amp; Cửa hàng ({accounts.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'alerts'}
            className={subTab === 'alerts' ? 'is-active' : ''}
            onClick={() => setSubTab('alerts')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Volume2 size={14} aria-hidden="true" />
            <span>Telegram &amp; Loa đọc tiền</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'parser'}
            className={subTab === 'parser' ? 'is-active' : ''}
            onClick={() => setSubTab('parser')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>Mã đơn, Email &amp; Lọc tin thông minh</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'security'}
            className={subTab === 'security' ? 'is-active' : ''}
            onClick={() => setSubTab('security')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Shield size={14} aria-hidden="true" />
            <span>Thu ngân &amp; Bảo mật</span>
          </button>
        </div>
      </div>

      {/* Sub-tab 1 (outside settings form to avoid nested <form>): Bank Accounts CRUD */}
      {subTab === 'accounts' && (
        <section className="panel" style={{ marginBottom: 18 }}>
          <div className="panel-header">
            <div>
              <h2>Tài khoản ngân hàng nhận tiền (Dùng chung toàn hệ thống)</h2>
              <p className="panel-sub">
                Thiết lập 1 lần tại đây. Màn hình QR Quầy, Link thanh toán, Tạo mã VietQR và In hoá đơn sẽ tự chọn tài khoản mặc định mà không cần nhập lại.
              </p>
            </div>
            <span className="badge badge-neutral mono">{accounts.length} tài khoản</span>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {accounts.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {accounts.map((a) => {
                  const isDefault = Boolean(a.is_default) || (accounts.every((x) => !x.is_default) && accounts[0]?.id === a.id);
                  return (
                    <div
                      key={a.id}
                      className="flat-well"
                      style={{
                        padding: '11px 14px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                        border: isDefault ? '1px solid var(--brand)' : undefined,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                          <strong>{a.bank_name}</strong>
                          <span className="mono" style={{ fontSize: '13.5px', fontWeight: 600 }}>
                            {a.account_number}
                          </span>
                          <span className="badge badge-brand mono">{a.default_prefix}*</span>
                          {isDefault && (
                            <span className="badge badge-success">
                              <CheckCircle2 size={11} aria-hidden="true" />
                              <span>Mặc định</span>
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginTop: 3 }}>
                          Chủ TK: <strong>{a.account_holder}</strong>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        {!isDefault && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void handleSetDefaultAcc(a.id)}
                          >
                            <Star size={13} aria-hidden="true" />
                            <span>Đặt mặc định</span>
                          </button>
                        )}
                        {confirmDelId !== a.id ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setConfirmDelId(a.id)}
                            aria-label={`Xoá tài khoản ${a.account_number}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => void handleDeleteAcc(a.id)}
                            >
                              Xoá?
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setConfirmDelId(null)}
                            >
                              Huỷ
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flat-well" style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                Chưa có tài khoản nào được lưu. Thêm tài khoản đầu tiên bên dưới để dùng ngay ở các màn hình thu tiền.
              </div>
            )}

            <hr className="section-divider" />

            <form onSubmit={handleAddAccount} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: '13.5px', fontWeight: 600 }}>Thêm tài khoản ngân hàng mới</div>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Ngân hàng</span>
                  <select
                    className="select"
                    value={newBankCode}
                    onChange={(e) => setNewBankCode(e.target.value)}
                  >
                    {VIETQR_BANKS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.shortName} ({b.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Số tài khoản</span>
                  <input
                    className="input mono"
                    placeholder="Nhập số tài khoản..."
                    value={newAccNum}
                    onChange={(e) => setNewAccNum(e.target.value)}
                    required
                  />
                </label>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Chủ tài khoản (viết hoa không dấu)</span>
                  <input
                    className="input"
                    placeholder="PHAM THANH NAM"
                    value={newHolder}
                    onChange={(e) => setNewHolder(e.target.value.toUpperCase())}
                    required
                  />
                </label>
                <label className="field">
                  <span className="field-label">Tiền tố mã đơn mặc định</span>
                  <input
                    className="input mono"
                    placeholder="DH"
                    value={newAccPrefix}
                    onChange={(e) => setNewAccPrefix(e.target.value.toUpperCase())}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '13px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={accounts.length === 0 || newMakeDefault}
                    onChange={(e) => setNewMakeDefault(e.target.checked)}
                  />
                  <span>Đặt làm tài khoản mặc định ngay khi thêm</span>
                </label>
                <button type="submit" className="btn btn-primary" disabled={savingAcc}>
                  <Plus size={14} aria-hidden="true" />
                  <span>{savingAcc ? 'Đang lưu...' : 'Thêm tài khoản ngân hàng'}</span>
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {/* Centralized D1 Settings Form */}
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {subTab === 'accounts' && (
          <>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Store size={17} aria-hidden="true" />
                  <span>Thông tin cửa hàng, Hoá đơn &amp; Màn hình QR Quầy</span>
                </h2>
                <p className="panel-sub">
                  Hiển thị tự động trên đầu bill in K58/K80/A5, trang Link thanh toán công khai (<code className="mono">/pay/...</code>) và Màn hình QR đặt tại quầy.
                </p>
              </div>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Tên cửa hàng / Shop</span>
                  <input
                    className="input"
                    placeholder="VD: Cà phê Mộc / Shop Thành Nam"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Số điện thoại / Hotline (in trên bill)</span>
                  <input
                    className="input mono"
                    placeholder="VD: 0909 123 456"
                    value={shopPhone}
                    onChange={(e) => setShopPhone(e.target.value)}
                  />
                </label>
              </div>

              <label className="field">
                <span className="field-label">Địa chỉ cửa hàng (in trên đầu bill)</span>
                <input
                  className="input"
                  placeholder="VD: 123 Nguyễn Trãi, Q.1, TP.HCM"
                  value={shopAddress}
                  onChange={(e) => setShopAddress(e.target.value)}
                />
              </label>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Câu ghi chú cuối hoá đơn</span>
                  <input
                    className="input"
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Lời nhắc dưới mã QR tại quầy</span>
                  <input
                    className="input"
                    value={qrSubtitle}
                    onChange={(e) => setQrSubtitle(e.target.value)}
                  />
                </label>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="field-label">Mẫu nội dung chuyển khoản nhanh trên Màn hình QR Quầy</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setQrPresetTags(DEFAULT_QR_TAGS)}
                  >
                    Đặt lại mặc định
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {qrPresetTags.map((tag) => (
                    <span
                      key={tag}
                      className="badge badge-neutral mono"
                      style={{ padding: '4px 8px 4px 10px', gap: 6, fontSize: '12.5px' }}
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => setQrPresetTags((prev) => prev.filter((t) => t !== tag))}
                        aria-label={`Xoá mẫu ${tag}`}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          padding: 0,
                          display: 'inline-flex',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="copy-row" style={{ maxWidth: 460, marginTop: 4 }}>
                  <input
                    className="input mono"
                    placeholder="Thêm mẫu nhanh (VD: BAN 03, SHIP COD)..."
                    value={newQrTagInput}
                    onChange={(e) => setNewQrTagInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addQrTag();
                      }
                    }}
                  />
                  <button type="button" className="btn" onClick={addQrTag}>
                    <Plus size={14} aria-hidden="true" />
                    <span>Thêm</span>
                  </button>
                </div>
              </div>

              {settings && (
                <div className="flat-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {settings.receipt_logo && (
                      <img
                        src={settings.receipt_logo}
                        alt="Logo hoá đơn hiện tại"
                        width={38}
                        height={38}
                        style={{ borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border-subtle)' }}
                      />
                    )}
                    <div style={{ fontSize: '13px', lineHeight: 1.45 }}>
                      <div>
                        <strong>Mẫu hoá đơn mặc định:</strong> {getReceiptTemplateMeta(settings.receipt_style.template).name}
                      </div>
                      <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>
                        {settings.receipt_logo ? 'Đã gắn logo riêng cho hoá đơn.' : 'Chưa gắn logo riêng — có thể tự tải lên hoặc chọn từ 10 biểu tượng sẵn.'}
                      </span>
                    </div>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onNavigate('billing')}
                    >
                      <Sparkles size={13} aria-hidden="true" />
                      <span>Mở trình thiết kế 10 mẫu &amp; Logo →</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="panel" style={{ marginTop: 18 }}>
            <div className="panel-header">
              <div>
                <h2>Số hoá đơn / Mã đơn mặc định</h2>
                <p className="panel-sub">
                  Cấu hình cách hệ thống tự tạo Số hoá đơn mới trong mục In hoá đơn. Chữ đầu này cũng tự động được nhận diện khi khách chuyển khoản kèm mã đơn.
                </p>
              </div>
              <span className="badge badge-brand mono">
                Mẫu: {formatBillCode(billPrefix, billSeqMode, billNextSeq)}
              </span>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-grid-3">
                <label className="field">
                  <span className="field-label">Chữ đầu mã hoá đơn</span>
                  <input
                    className="input mono"
                    placeholder="VD: HD, BILL, CAFE"
                    value={billPrefix}
                    onChange={(e) => setBillPrefix(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10))}
                  />
                </label>

                <label className="field">
                  <span className="field-label">Kiểu tạo số hoá đơn</span>
                  <select
                    className="select"
                    value={billSeqMode}
                    onChange={(e) => setBillSeqMode(e.target.value as BillSeqMode)}
                  >
                    <option value="date_random">Theo ngày + 3 số (VD: HD0412839)</option>
                    <option value="counter">Số thứ tự tăng dần (VD: HD0001, HD0002)</option>
                    <option value="random">5 chữ số ngẫu nhiên (VD: HD48291)</option>
                  </select>
                </label>

                {billSeqMode === 'counter' ? (
                  <label className="field">
                    <span className="field-label">Số thứ tự kế tiếp</span>
                    <input
                      type="number"
                      min={1}
                      max={9999999}
                      className="input mono"
                      value={billNextSeq}
                      onChange={(e) => setBillNextSeq(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                    />
                  </label>
                ) : (
                  <div className="field">
                    <span className="field-label">Ví dụ mã sẽ tạo</span>
                    <div className="flat-well mono" style={{ padding: '9px 12px', fontSize: '13.5px', fontWeight: 700 }}>
                      {formatBillCode(billPrefix, billSeqMode, billNextSeq)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="panel" style={{ marginTop: 18 }}>
            <div className="panel-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <ShoppingBag size={17} aria-hidden="true" />
                  <span>Danh sách món / dịch vụ &amp; Kết nối nguồn hàng có sẵn</span>
                </h2>
                <p className="panel-sub">
                  Nhân viên chỉ cần gõ tìm và bấm chọn món trong lúc tạo hoá đơn, không phải gõ lại tên và giá thủ công.
                </p>
              </div>
              <span className="badge badge-neutral">
                {catalogPresetItems.length} món đã lưu
              </span>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '13.5px' }}>
                    1. Nối nguồn hàng có sẵn &amp; Ghép cột dữ liệu (Web / Google Trang tính / AI)
                  </strong>
                  <div className="segmented" role="tablist" aria-label="Cách lấy danh sách món">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={catalogSourceMode === 'url'}
                      className={catalogSourceMode === 'url' ? 'is-active' : ''}
                      onClick={() => setCatalogSourceMode('url')}
                    >
                      Từ đường dẫn (URL)
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={catalogSourceMode === 'paste_json'}
                      className={catalogSourceMode === 'paste_json' ? 'is-active' : ''}
                      onClick={() => setCatalogSourceMode('paste_json')}
                    >
                      Dán JSON từ AI
                    </button>
                  </div>
                </div>

                {catalogSourceMode === 'url' ? (
                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Đường dẫn lấy danh sách sản phẩm (catalog_api_url)</span>
                      <input
                        type="url"
                        className="input mono"
                        placeholder="https://shopcuaban.vn/api/products hoặc https://script.google.com/macros/s/.../exec"
                        value={catalogApiUrl}
                        onChange={(e) => setCatalogApiUrl(e.target.value)}
                      />
                    </label>

                    <div className="field">
                      <label htmlFor="catalog-api-key-input" className="field-label">
                        Mã khoá bảo mật (nếu web của bạn có yêu cầu)
                      </label>
                      <div className="input-with-action">
                        <input
                          id="catalog-api-key-input"
                          type={showCatalogKey ? 'text' : 'password'}
                          className="input mono"
                          style={{ paddingRight: 36 }}
                          placeholder="Bỏ trống nếu đường dẫn mở công khai"
                          value={catalogApiKey}
                          onChange={(e) => setCatalogApiKey(e.target.value)}
                        />
                        <button
                          type="button"
                          className="input-trailing-btn"
                          onClick={() => setShowCatalogKey((v) => !v)}
                          aria-label={showCatalogKey ? 'Ẩn mã khoá' : 'Hiện mã khoá'}
                        >
                          {showCatalogKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <label className="field">
                    <span className="field-label">Dán đoạn dữ liệu JSON mà ChatGPT / Claude / Gemini xuất ra</span>
                    <textarea
                      className="textarea mono"
                      rows={5}
                      placeholder={'[\n  { "name": "Cà phê sữa đá", "price": 29000, "sku": "CF01", "unit": "Ly" },\n  { "name": "Trà đào cam sả", "price": 35000, "sku": "TD02", "unit": "Ly" }\n]'}
                      value={pastedAiJson}
                      onChange={(e) => setPastedAiJson(e.target.value)}
                    />
                  </label>
                )}

                <div className="field">
                  <span className="field-label">Kiểu dữ liệu nguồn (chọn nhanh hoặc tự ghép cột)</span>
                  <div className="chip-group">
                    {(
                      [
                        ['auto', 'Tự nhận diện'],
                        ['sheets', 'Google Trang tính'],
                        ['woocommerce', 'WordPress / Woo'],
                        ['shopify', 'Shopify / Haravan'],
                        ['airtable', 'Airtable'],
                        ['custom', 'Tự ghép cột (JSON Map)'],
                      ] as const
                    ).map(([presetKey, label]) => (
                      <button
                        key={presetKey}
                        type="button"
                        className={`filter-chip${catalogMapping.preset === presetKey ? ' is-active' : ''}`}
                        onClick={() => selectCatalogPreset(presetKey)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void handleTestCatalogApi()}
                    disabled={
                      testingCatalog ||
                      (catalogSourceMode === 'url' ? !catalogApiUrl.trim() : !pastedAiJson.trim())
                    }
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>
                      {testingCatalog
                        ? 'Đang đọc cấu trúc...'
                        : catalogSourceMode === 'url'
                          ? 'Kiểm tra & Đọc cấu trúc'
                          : 'Đọc thử dữ liệu JSON'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setShowMapperFields((v) => !v)}
                  >
                    <span>{showMapperFields ? 'Thu gọn ghép cột' : 'Ghép cột dữ liệu (JSON Map)'}</span>
                  </button>
                  {catalogSourceMode === 'paste_json' && catalogTestResult && catalogTestResult.allItems.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={importTestedItemsToPreset}
                    >
                      <Plus size={13} aria-hidden="true" />
                      <span>Nạp {catalogTestResult.allItems.length} món vào Menu của quán</span>
                    </button>
                  )}
                  {catalogTestResult && (
                    <span className={catalogTestResult.count > 0 ? 'badge badge-success' : 'badge badge-neutral'}>
                      Đọc được {catalogTestResult.count} sản phẩm
                    </span>
                  )}
                </div>

                {showMapperFields && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      paddingTop: 10,
                      borderTop: '1px solid var(--border-subtle)',
                    }}
                  >
                    <datalist id="catalog-array-paths">
                      {(catalogTestResult?.detectedArrayPaths || []).map((p) => (
                        <option key={p || '__root__'} value={p}>
                          {p || '(Mảng ở ngoài cùng)'}
                        </option>
                      ))}
                    </datalist>
                    <datalist id="catalog-sample-keys">
                      {(catalogTestResult?.sampleKeys || []).map((k) => (
                        <option key={k} value={k} />
                      ))}
                    </datalist>

                    <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                      Nếu web của bạn đặt tên cột khác (ví dụ <code className="mono">TenMon</code>,{' '}
                      <code className="mono">GiaBan</code> hoặc lồng trong{' '}
                      <code className="mono">variants.0.price</code>), hãy chọn tên cột tương ứng dưới đây. Bỏ trống = hệ thống tự tìm.
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span className="field-label">Vị trí danh sách món (items_path)</span>
                        <input
                          className="input mono"
                          list="catalog-array-paths"
                          placeholder="Tự tìm (VD: data.items, products, records)"
                          value={catalogMapping.items_path}
                          onChange={(e) => updateMappingField('items_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Đơn vị giá trong dữ liệu</span>
                        <select
                          className="select"
                          value={String(catalogMapping.price_multiplier)}
                          onChange={(e) => updateMappingField('price_multiplier', Number(e.target.value) || 1)}
                        >
                          <option value="1">Đúng số tiền VND (VD: 29000 → 29.000 đ)</option>
                          <option value="1000">Viết tắt nghìn đồng (VD: 29 → 29.000 đ)</option>
                        </select>
                      </label>
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span className="field-label">Cột Tên món (name_path)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: name, title, TenMon)"
                          value={catalogMapping.name_path}
                          onChange={(e) => updateMappingField('name_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Cột Giá bán (price_path)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: price, variants.0.price, Gia)"
                          value={catalogMapping.price_path}
                          onChange={(e) => updateMappingField('price_path', e.target.value)}
                        />
                      </label>
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span className="field-label">Cột Mã món / SKU (tuỳ chọn)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: sku, code, MaSP)"
                          value={catalogMapping.sku_path}
                          onChange={(e) => updateMappingField('sku_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Cột Nhóm hàng (tuỳ chọn)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: category, product_type)"
                          value={catalogMapping.category_path}
                          onChange={(e) => updateMappingField('category_path', e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Cột Đơn vị tính (tuỳ chọn)</span>
                        <input
                          className="input mono"
                          list="catalog-sample-keys"
                          placeholder="Tự tìm (VD: unit, DVT)"
                          value={catalogMapping.unit_path}
                          onChange={(e) => updateMappingField('unit_path', e.target.value)}
                        />
                      </label>
                    </div>

                    {catalogTestResult && catalogTestResult.sampleKeys.length > 0 && (
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        <strong>Các cột vừa tìm thấy:</strong>{' '}
                        {catalogTestResult.sampleKeys.slice(0, 14).map((k) => (
                          <code key={k} className="mono" style={{ marginRight: 8 }}>
                            {k}
                          </code>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {catalogTestResult && catalogTestResult.sample.length > 0 && (
                  <div className="chip-group">
                    {catalogTestResult.sample.map((item) => (
                      <span key={item.id} className="badge badge-neutral">
                        {item.name} · {formatVND(item.price)}
                      </span>
                    ))}
                  </div>
                )}

                {catalogTestResult && catalogTestResult.rawSample.length > 0 && (
                  <details className="raw-details">
                    <summary>
                      <span>Xem dữ liệu gốc đọc được từ nguồn (2 sản phẩm đầu)</span>
                    </summary>
                    <div className="raw-details-body">
                      <pre className="code-block">{JSON.stringify(catalogTestResult.rawSample, null, 2)}</pre>
                    </div>
                  </details>
                )}

                <details className="raw-details">
                  <summary>
                    <span>
                      Câu lệnh mẫu giao cho AI xuất JSON / Tự sửa qua MCP (Bấm chép 1 chạm)
                    </span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div className="segmented" role="tablist" aria-label="Chọn mẫu câu lệnh AI">
                        {aiPrompts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            role="tab"
                            aria-selected={activeAiPromptTab === p.id}
                            className={activeAiPromptTab === p.id ? 'is-active' : ''}
                            onClick={() => setActiveAiPromptTab(p.id)}
                          >
                            {p.title}
                          </button>
                        ))}
                      </div>
                      {onNavigate && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onNavigate('mcp')}
                        >
                          <Bot size={13} aria-hidden="true" />
                          <span>Mở cấu hình MCP cho AI →</span>
                        </button>
                      )}
                    </div>

                    <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                      {selectedAiPrompt.subtitle}
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: '12.5px' }}>Câu lệnh gửi cho AI (ChatGPT / Claude / Cursor / Antigravity):</strong>
                        <CopyButton value={selectedAiPrompt.prompt} label="Chép câu lệnh AI" />
                      </div>
                      <pre className="code-block" style={{ whiteSpace: 'pre-wrap' }}>{selectedAiPrompt.prompt}</pre>
                    </div>

                    {selectedAiPrompt.script && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: '12.5px' }}>Mã Google Apps Script (dán thẳng vào Extensions → Apps Script):</strong>
                          <CopyButton value={selectedAiPrompt.script} label="Chép mã Google Script" />
                        </div>
                        <pre className="code-block">{selectedAiPrompt.script}</pre>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              <div className="field">
                <span className="field-label">2. Hoặc lưu sẵn danh sách món / dịch vụ trực tiếp tại đây</span>
                <div className="form-grid" style={{ alignItems: 'end' }}>
                  <label className="field">
                    <span className="field-label">Tên món / dịch vụ</span>
                    <input
                      className="input"
                      placeholder="VD: Cà phê muối"
                      value={newMenuItemName}
                      onChange={(e) => setNewMenuItemName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addMenuItem();
                        }
                      }}
                    />
                  </label>
                  <div className="copy-row" style={{ alignItems: 'flex-end' }}>
                    <label className="field" style={{ flex: 1 }}>
                      <span className="field-label">Đơn giá (VND)</span>
                      <input
                        className="input mono"
                        inputMode="numeric"
                        placeholder="VD: 35000"
                        value={newMenuItemPrice}
                        onChange={(e) => setNewMenuItemPrice(e.target.value.replace(/\D/g, ''))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addMenuItem();
                          }
                        }}
                      />
                    </label>
                    <button type="button" className="btn" onClick={addMenuItem}>
                      <Plus size={14} aria-hidden="true" />
                      <span>Thêm món</span>
                    </button>
                  </div>
                </div>

                {catalogPresetItems.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {catalogPresetItems.map((item, idx) => (
                      <span
                        key={`${item.id}-${idx}`}
                        className="badge badge-neutral"
                        style={{ padding: '4px 8px 4px 10px', gap: 6, fontSize: '12.5px' }}
                      >
                        <span>
                          {item.name} · <strong className="mono">{formatVND(item.price)}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCatalogPresetItems((prev) => prev.filter((_, pIdx) => pIdx !== idx))
                          }
                          aria-label={`Xoá ${item.name}`}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'inherit',
                            padding: 0,
                            display: 'inline-flex',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <details className="raw-details" style={{ marginTop: 8 }}>
                  <summary>
                    <span>Nhập nhanh nhiều món cùng lúc (mỗi dòng 1 món)</span>
                  </summary>
                  <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <textarea
                      className="textarea"
                      rows={4}
                      placeholder={'Cà phê sữa đá - 29k\nTrà đào cam sả - 35.000\nBánh mì pate | 25000'}
                      value={bulkMenuText}
                      onChange={(e) => setBulkMenuText(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={importBulkMenu}
                        disabled={!bulkMenuText.trim()}
                      >
                        <Plus size={13} aria-hidden="true" />
                        <span>Nạp danh sách vào menu</span>
                      </button>
                      <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        Nhớ bấm <strong>Lưu toàn bộ Cài đặt</strong> bên dưới sau khi thêm món.
                      </span>
                    </div>
                  </div>
                </details>
              </div>
            </div>
          </section>
          </>
        )}

        {subTab === 'alerts' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Nhận tin báo thu chi qua Telegram</h2>
                  <p className="panel-sub">
                    Mỗi khi có tiền vào hoặc tiền ra, Bot sẽ nhắn ngay vào Telegram cá nhân hoặc nhóm làm việc của bạn.
                  </p>
                </div>
                <span className={teleEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                  {teleEnabled ? 'Đang bật' : 'Đang tắt'}
                </span>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
                <div className="flat-well" style={{ fontSize: '13px', color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                  <strong>Cách lấy thông số trong 1 phút:</strong> Mở Telegram tìm{' '}
                  <code className="mono">@BotFather</code> → gõ <code className="mono">/newbot</code> để nhận{' '}
                  <strong>Mã bot (Bot Token)</strong> (nhớ bấm <em>Start</em> với bot vừa tạo). Sau đó mở{' '}
                  <code className="mono">@userinfobot</code> để lấy dãy số <strong>Chat ID</strong> của bạn.
                </div>

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Bật gửi tin nhắn báo biến động qua Telegram</strong>
                    <span>Tự động gửi tóm tắt số tiền, ngân hàng, mã đơn và nội dung ngay khi ghi sổ.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={teleEnabled}
                    onChange={(e) => setTeleEnabled(e.target.checked)}
                  />
                </label>

                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="tele-token-input" className="field-label">
                      Mã bot Telegram (Bot Token lấy từ @BotFather)
                    </label>
                    <div className="input-with-action">
                      <input
                        id="tele-token-input"
                        type={showTeleToken ? 'text' : 'password'}
                        className="input mono"
                        style={{ paddingRight: 36 }}
                        placeholder="VD: 7123456789:AAH..."
                        value={teleToken}
                        onChange={(e) => setTeleToken(e.target.value)}
                      />
                      <button
                        type="button"
                        className="input-trailing-btn"
                        onClick={() => setShowTeleToken((v) => !v)}
                        aria-label={showTeleToken ? 'Ẩn mã bot' : 'Hiện mã bot'}
                      >
                        {showTeleToken ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      </button>
                    </div>
                  </div>

                  <label className="field">
                    <span className="field-label">Chat ID người nhận (hoặc ID nhóm có dấu trừ -)</span>
                    <input
                      className="input mono"
                      placeholder="VD: 987654321 hoặc -100123456789"
                      value={teleChatId}
                      onChange={(e) => setTeleChatId(e.target.value)}
                    />
                  </label>
                </div>

                <div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={testingTele || !teleToken.trim() || !teleChatId.trim()}
                    onClick={() => void handleTestTelegram()}
                  >
                    <Send size={13} aria-hidden="true" />
                    <span>{testingTele ? 'Đang gửi thử...' : 'Lưu & Gửi tin nhắn thử vào Telegram'}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Voice Announcer Settings (per-device, synced live) */}
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Cấu hình Loa đọc tiền về &amp; Chuông Ting Ting (Trên thiết bị này)</h2>
                  <p className="panel-sub">
                    Thay đổi có hiệu lực ngay lập tức trên tab Loa đọc tiền về, Màn hình QR Quầy và Cổng Thu Ngân trên thiết bị đang mở.
                  </p>
                </div>
                <span className="badge badge-brand">Lưu tự động</span>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Phát chuông "Ting ting" khi có tiền về</strong>
                    <span>Âm báo ngân hàng rõ ràng, không cần file MP3 ngoài.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={voicePrefs.chimeEnabled}
                    onChange={(e) => updateVoicePrefs({ chimeEnabled: e.target.checked })}
                  />
                </label>

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Đọc thành tiếng số tiền bằng giọng Google Tiếng Việt</strong>
                    <span>Ví dụ: "Đã nhận hai trăm năm mươi nghìn đồng".</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={voicePrefs.voiceEnabled}
                    onChange={(e) => updateVoicePrefs({ voiceEnabled: e.target.checked })}
                  />
                </label>

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Chỉ đọc giao dịch tiền vào (+)</strong>
                    <span>Bỏ qua tiếng báo với các khoản chuyển đi / thanh toán ra.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={voicePrefs.creditOnly}
                    onChange={(e) => updateVoicePrefs({ creditOnly: e.target.checked })}
                  />
                </label>

                <div className="form-grid">
                  <label className="switch-row" style={{ cursor: 'pointer' }}>
                    <div className="switch-copy">
                      <strong>Đọc tên ngân hàng</strong>
                      <span>VD: "...vào Vietcombank"</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={voicePrefs.includeBank}
                      onChange={(e) => updateVoicePrefs({ includeBank: e.target.checked })}
                    />
                  </label>

                  <label className="switch-row" style={{ cursor: 'pointer' }}>
                    <div className="switch-copy">
                      <strong>Đọc mã đơn hàng</strong>
                      <span>VD: "...mã đơn DH1024"</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={voicePrefs.includeOrder}
                      onChange={(e) => updateVoicePrefs({ includeOrder: e.target.checked })}
                    />
                  </label>
                </div>

                <label className="field">
                  <span className="field-label">Cách phát giọng đọc</span>
                  <select
                    className="select"
                    value={voicePrefs.engineMode}
                    onChange={(e) => updateVoicePrefs({ engineMode: e.target.value as SpeechEngineMode })}
                  >
                    <option value="hybrid">
                      Tự động kết hợp (ưu tiên giọng rõ nhất, mất mạng vẫn đọc được)
                    </option>
                    <option value="native">
                      Giọng có sẵn trên máy (phát ngay, không cần mạng)
                    </option>
                    <option value="cloud">
                      Giọng đọc Google trực tuyến (đồng nhất mọi thiết bị)
                    </option>
                  </select>
                </label>

                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Kiểu giọng đọc Google</span>
                    <select
                      className="select"
                      value={voicePrefs.voicePreset}
                      onChange={(e) => updateVoicePrefs({ voicePreset: e.target.value })}
                    >
                      <option value="google-vi">Giọng Nữ Google chuẩn (Mặc định · Miễn phí)</option>
                      <option value="google-vi-slow">Giọng Nữ đọc chậm rõ từng số (Miễn phí)</option>
                      {edgeCapabilities?.google_tts_configured && (
                        <>
                          <option value="vi-VN-Neural2-A">Giọng Nữ tự nhiên cao cấp 1</option>
                          <option value="vi-VN-Neural2-D">Giọng Nam tự nhiên cao cấp 1</option>
                          <option value="vi-VN-Wavenet-A">Giọng Nữ truyền cảm 2</option>
                          <option value="vi-VN-Wavenet-B">Giọng Nam truyền cảm 2</option>
                        </>
                      )}
                    </select>
                  </label>

                  {(voicePrefs.engineMode === 'native' || voicePrefs.engineMode === 'hybrid') && (
                    <label className="field">
                      <span className="field-label">
                        Giọng đọc có sẵn trên máy này ({nativeVoices.length} giọng tiếng Việt)
                      </span>
                      <select
                        className="select"
                        value={voicePrefs.nativeVoiceURI}
                        onChange={(e) => updateVoicePrefs({ nativeVoiceURI: e.target.value })}
                        disabled={nativeVoices.length === 0}
                      >
                        {nativeVoices.length === 0 ? (
                          <option value="">Không tìm thấy giọng trên máy (tự dùng giọng Google)</option>
                        ) : (
                          <>
                            <option value="">Tự chọn giọng rõ nhất ({nativeVoices[0].name})</option>
                            {nativeVoices.map((v) => (
                              <option key={v.voiceURI} value={v.voiceURI}>
                                {v.name} {v.isNatural ? '★ Tự nhiên' : ''}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </label>
                  )}
                </div>

                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Tốc độ đọc ({voicePrefs.rate.toFixed(2)}x)</span>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={voicePrefs.rate}
                      onChange={(e) => updateVoicePrefs({ rate: Number(e.target.value) })}
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">Cao độ giọng ({voicePrefs.pitch.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0.7}
                      max={1.3}
                      step={0.05}
                      value={voicePrefs.pitch}
                      onChange={(e) => updateVoicePrefs({ pitch: Number(e.target.value) })}
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">Âm lượng ({Math.round(voicePrefs.volume * 100)}%)</span>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={voicePrefs.volume}
                      onChange={(e) => updateVoicePrefs({ volume: Number(e.target.value) })}
                    />
                  </label>
                </div>

                <div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={testingVoice}
                    onClick={() => void handleTestVoice()}
                  >
                    <Play size={13} aria-hidden="true" />
                    <span>{testingVoice ? 'Đang phát...' : 'Nghe thử giọng đọc hiện tại'}</span>
                  </button>
                </div>
              </div>
            </section>
          </>
        )}

        {subTab === 'parser' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Từ khoá nhận diện mã đơn hàng &amp; Lọc Email</h2>
                  <p className="panel-sub">
                    Giúp hệ thống tự tách đúng mã đơn (như <code className="mono">DH1024</code>, <code className="mono">NAP88</code>) từ nội dung chuyển khoản của khách.
                  </p>
                </div>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
                <div className="field">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="field-label">Các tiền tố mã đơn đang nhận diện</span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setPrefixes(['DH', 'ORD', 'PAY', 'TT'])}
                    >
                      Đặt lại mặc định
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {prefixes.map((p) => (
                      <span
                        key={p}
                        className="badge badge-brand mono"
                        style={{ padding: '4px 8px 4px 10px', gap: 6, fontSize: '12.5px' }}
                      >
                        <span>{p}*</span>
                        <button
                          type="button"
                          onClick={() => removePrefixTag(p)}
                          aria-label={`Xoá tiền tố ${p}`}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'inherit',
                            padding: 0,
                            display: 'inline-flex',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="copy-row" style={{ maxWidth: 460, marginTop: 4 }}>
                    <input
                      className="input mono"
                      placeholder="Thêm tiền tố mới (VD: NAP, SHOP)..."
                      value={newPrefixInput}
                      onChange={(e) => setNewPrefixInput(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addPrefixTag();
                        }
                      }}
                    />
                    <button type="button" className="btn" onClick={addPrefixTag}>
                      <Plus size={14} aria-hidden="true" />
                      <span>Thêm</span>
                    </button>
                  </div>
                </div>

                <hr className="section-divider" />

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Chỉ nhận Email gửi từ các địa chỉ ngân hàng chính thức bên dưới</strong>
                    <span>Nên bật nếu bạn dùng tính năng chuyển tiếp Gmail để chặn thư rác hoặc thư giả mạo.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={strictWhitelist}
                    onChange={(e) => setStrictWhitelist(e.target.checked)}
                  />
                </label>

                {strictWhitelist && (
                  <div className="field">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <label htmlFor="allowed-senders-textarea" className="field-label">
                        Danh sách Email ngân hàng cho phép ({parsedSenders.length} địa chỉ)
                      </label>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => setAllowedSendersText(DEFAULT_AUTHORIZED_EMAIL_SENDERS.join('\n'))}
                      >
                        Khôi phục danh sách chuẩn
                      </button>
                    </div>
                    <textarea
                      id="allowed-senders-textarea"
                      className="textarea mono"
                      rows={5}
                      value={allowedSendersText}
                      onChange={(e) => setAllowedSendersText(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Lọc tin nhắn lạ &amp; Chống báo nhầm tự động</h2>
                  <p className="panel-sub">
                    Khi gặp tin nhắn từ ngân hàng mới hoặc câu chữ dễ nhầm, trí tuệ nhân tạo sẽ đọc ngữ cảnh để tránh ghi nhầm tin nhắc đóng tiền, quảng cáo thành tiền đã về.
                  </p>
                </div>
                <span className={aiFallbackEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                  {aiFallbackEnabled ? 'Đang bật' : 'Đang tắt'}
                </span>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Bật AI chống nhận nhầm thông báo rác / nhắc hoá đơn</strong>
                    <span>Hoạt động miễn phí trong hạn mức hàng ngày, chỉ kích hoạt khi gặp tin nhắn mẫu mới.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={aiFallbackEnabled}
                    onChange={(e) => setAiFallbackEnabled(e.target.checked)}
                  />
                </label>

                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Bộ đọc hiểu tiếng Việt</span>
                    <select
                      className="select"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                    >
                      {AI_MODEL_OPTIONS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                      {!AI_MODEL_OPTIONS.some((m) => m.value === aiModel) && (
                        <option value={aiModel}>{aiModel}</option>
                      )}
                    </select>
                  </label>

                  <div className="field">
                    <span className="field-label">Trạng thái bộ lọc AI</span>
                    <div className="flat-well" style={{ padding: '9px 12px', fontSize: '13px' }}>
                      {edgeCapabilities?.ai_bound
                        ? 'Đã sẵn sàng (miễn phí mỗi ngày)'
                        : 'Đang dùng chế độ lọc tiêu chuẩn'}
                    </div>
                  </div>
                </div>

                <div className="field">
                  <span className="field-label">Dán thử tin nhắn dễ nhầm (như nhắc tiền điện, quảng cáo) để kiểm tra</span>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={aiTestText}
                    onChange={(e) => setAiTestText(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={testingAi || !aiTestText.trim()}
                      onClick={() => void handleTestAi()}
                    >
                      <Sparkles size={13} aria-hidden="true" />
                      <span>{testingAi ? 'Đang phân tích...' : 'Chạy thử AI ngay'}</span>
                    </button>
                  </div>
                  {aiTestResult && (
                    <div className="flat-well" style={{ marginTop: 8, fontSize: '13px', lineHeight: 1.55 }}>
                      <div>
                        <strong>Kết quả:</strong>{' '}
                        {aiTestResult.parsed.is_transaction ? (
                          <span className="amount-credit">
                            Giao dịch ({aiTestResult.parsed.transaction_type}) · {formatVND(aiTestResult.parsed.amount)} ·{' '}
                            {aiTestResult.parsed.bank_name}
                          </span>
                        ) : (
                          <span className="badge badge-neutral">Bỏ qua (không phải biến động số dư)</span>
                        )}
                      </div>
                      {aiTestResult.ai_reason && (
                        <div style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
                          Giải thích AI: {aiTestResult.ai_reason}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </>
        )}

        {subTab === 'security' && (
          <>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Chia sẻ biến động cho Nhân viên / Thu ngân (Ẩn số dư gốc)</h2>
                  <p className="panel-sub">
                    Cấp riêng 1 link cho nhân viên xem tiền vào (+) theo thời gian thực, bật loa đọc tiền và tạo QR quầy mà không lộ số dư tài khoản hay chi tiêu cá nhân.
                  </p>
                </div>
                <span className={staffViewerEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                  {staffViewerEnabled ? 'Đang bật' : 'Đang tắt'}
                </span>
              </div>

              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Bật cổng Thu Ngân riêng (/staff/...)</strong>
                    <span>Chống giả mạo bill chuyển khoản: thu ngân chỉ thấy tiền vào và không thể sửa hay xoá sổ.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={staffViewerEnabled}
                    onChange={(e) => setStaffViewerEnabled(e.target.checked)}
                  />
                </label>

                <div className="field">
                  <span className="field-label">Đường dẫn mở trên máy Thu ngân / Quầy</span>
                  <div className="copy-row">
                    <input
                      readOnly
                      className="input mono"
                      value={
                        settings?.staff_viewer_token
                          ? `${typeof window !== 'undefined' ? window.location.origin : ''}/staff/${settings.staff_viewer_token}`
                          : ''
                      }
                    />
                    <CopyButton
                      value={
                        settings?.staff_viewer_token
                          ? `${typeof window !== 'undefined' ? window.location.origin : ''}/staff/${settings.staff_viewer_token}`
                          : ''
                      }
                      label="Link Thu Ngân"
                      text="Chép Link"
                    />
                    {confirmRotate !== 'staff_token' ? (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setConfirmRotate('staff_token')}
                        title="Đổi link thu ngân mới"
                      >
                        <RotateCw size={14} aria-hidden="true" />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={rotating}
                          onClick={() => void handleRotate('staff_token')}
                        >
                          Đổi link?
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => setConfirmRotate(null)}>
                          Huỷ
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="field">
                  <span className="field-label">
                    Lọc ngân hàng cho Thu ngân xem (bỏ chọn hết = xem tất cả ngân hàng)
                  </span>
                  <div className="chip-group">
                    {VIETQR_BANKS.slice(0, 12).map((b) => {
                      const active = staffAllowedBanks.includes(b.code);
                      return (
                        <button
                          key={b.code}
                          type="button"
                          className={`filter-chip${active ? ' is-active' : ''}`}
                          onClick={() =>
                            setStaffAllowedBanks((prev) =>
                              prev.includes(b.code) ? prev.filter((c) => c !== b.code) : [...prev, b.code],
                            )
                          }
                        >
                          <Users size={11} aria-hidden="true" />
                          <span>{b.shortName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Khoá bảo mật kết nối điện thoại</h2>
                  <p className="panel-sub">
                    Nếu nghi ngờ bị lộ mã kết nối, bạn có thể bấm nút tạo mã mới bất kỳ lúc nào.
                  </p>
                </div>
              </div>

              <div className="panel-body">
                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">Mã kết nối điện thoại (dùng cho iPhone / Android)</span>
                    <div className="copy-row">
                      <div className="input-with-action" style={{ flex: 1 }}>
                        <input
                          readOnly
                          className="input mono"
                          style={{ paddingRight: 34 }}
                          value={displayApiKey}
                          aria-label="Mã kết nối điện thoại"
                        />
                        <button
                          type="button"
                          className="input-trailing-btn"
                          onClick={() => setShowApiKey((v) => !v)}
                          aria-label={showApiKey ? 'Ẩn mã kết nối' : 'Hiện mã kết nối'}
                        >
                          {showApiKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        </button>
                      </div>
                      <CopyButton value={settings?.ingest_api_key || ''} label="mã kết nối điện thoại" text="Chép" />
                      {confirmRotate !== 'api_key' ? (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setConfirmRotate('api_key')}
                          title="Đổi mã kết nối mới"
                        >
                          <RotateCw size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={rotating}
                            onClick={() => void handleRotate('api_key')}
                          >
                            Đổi mã mới?
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setConfirmRotate(null)}
                          >
                            Huỷ
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="field">
                    <span className="field-label">Mã chữ ký bảo mật (dành cho phần mềm riêng)</span>
                    <div className="copy-row">
                      <div className="input-with-action" style={{ flex: 1 }}>
                        <input
                          readOnly
                          className="input mono"
                          style={{ paddingRight: 34 }}
                          value={displayHmac}
                          aria-label="Mã chữ ký bảo mật"
                        />
                        <button
                          type="button"
                          className="input-trailing-btn"
                          onClick={() => setShowHmac((v) => !v)}
                          aria-label={showHmac ? 'Ẩn mã chữ ký bảo mật' : 'Hiện mã chữ ký bảo mật'}
                        >
                          {showHmac ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                        </button>
                      </div>
                      <CopyButton value={settings?.ingest_hmac_secret || ''} label="mã chữ ký bảo mật" text="Chép" />
                      {confirmRotate !== 'hmac' ? (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setConfirmRotate('hmac')}
                          title="Đổi sang mã bảo mật mới"
                        >
                          <RotateCw size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={rotating}
                            onClick={() => void handleRotate('hmac')}
                          >
                            Đổi mã mới?
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setConfirmRotate(null)}
                          >
                            Huỷ
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Trạng thái bảo vệ &amp; Hoạt động</h2>
                  <p className="panel-sub">
                    Theo dõi tốc độ xử lý, nhận thông báo trực tiếp và lớp bảo vệ tài khoản của bạn.
                  </p>
                </div>
                <span className="badge badge-brand">
                  <Shield size={12} aria-hidden="true" />
                  <span>Đang bảo vệ</span>
                </span>
              </div>
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="flat-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Bot size={18} aria-hidden="true" />
                    <div>
                      <strong style={{ fontSize: '13.5px' }}>Trợ lý AI quản lý cửa hàng</strong>
                      <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                        Quản lý mã kết nối, phân quyền xem/tạo đơn và dùng thử các lệnh AI cho Claude, Cursor, Antigravity.
                      </div>
                    </div>
                  </div>
                  {onNavigate && (
                    <button type="button" className="btn btn-sm" onClick={() => onNavigate('mcp')}>
                      <Bot size={13} aria-hidden="true" />
                      <span>Mở Trợ lý AI quản lý →</span>
                    </button>
                  )}
                </div>

                <div className="ledger-table">
                  <div className="ledger-cell">
                    <span className="ledger-label">Tối ưu tốc độ phản hồi</span>
                    <div className="ledger-val">
                      <span className="badge badge-success">Đã bật</span>
                    </div>
                  </div>
                  <div className="ledger-cell">
                    <span className="ledger-label">Nhận thông báo tiền về tức thì</span>
                    <div className="ledger-val">
                      <span className={edgeCapabilities?.realtime_bound ? 'badge badge-success' : 'badge badge-neutral'}>
                        {edgeCapabilities?.realtime_bound ? 'Đang hoạt động' : 'Chưa bật'}
                      </span>
                    </div>
                  </div>
                  <div className="ledger-cell">
                    <span className="ledger-label">Chống dò mật khẩu tự động</span>
                    <div className="ledger-val">
                      <span className={edgeCapabilities?.turnstile_configured ? 'badge badge-success' : 'badge badge-neutral'}>
                        {edgeCapabilities?.turnstile_configured
                          ? 'Đang bật ô xác minh'
                          : 'Chưa bật xác minh bổ sung'}
                      </span>
                    </div>
                  </div>
                  <div className="ledger-cell">
                    <span className="ledger-label">Bảo vệ đăng nhập hai lớp</span>
                    <div className="ledger-val">
                      <span className={edgeCapabilities?.access_configured ? 'badge badge-success' : 'badge badge-neutral'}>
                        {edgeCapabilities?.access_configured
                          ? accessEmail
                            ? `Đang bật (${accessEmail})`
                            : 'Đang bật'
                          : 'Dùng mật khẩu quản lý'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {/* Save Bar (Sticky when dirty, works across all D1 settings tabs!) */}
        <div
          className={isDirty ? 'sticky-save-bar' : 'panel'}
          style={
            isDirty
              ? undefined
              : {
                  padding: '13px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }
          }
        >
          <span
            style={{
              fontSize: '13px',
              color: isDirty ? 'var(--brand-ink)' : 'var(--ink-muted)',
              fontWeight: isDirty ? 600 : 500,
            }}
          >
            {isDirty
              ? 'Bạn có thay đổi chưa lưu — bấm Lưu cài đặt để đồng bộ ngay.'
              : 'Tất cả cài đặt hệ thống đã được lưu đồng bộ.'}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {isDirty && settings && (
              <button
                type="button"
                className="btn"
                onClick={() => applyLoaded(settings)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Hoàn tác</span>
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} aria-hidden="true" />
              <span>{saving ? 'Đang lưu...' : 'Lưu cài đặt'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
