import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Play,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { AppSettings } from '../../shared/types';
import { api } from '../api';
import { CopyButton, useToast } from '../components/Toast';

interface McpToolItem {
  name: string;
  title?: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
  };
}

interface McpResourceItem {
  uri: string;
  name: string;
  description?: string;
}

interface McpPromptItem {
  name: string;
  title?: string;
  description?: string;
}

const QUICK_AI_PROMPTS = [
  {
    id: 'full-setup',
    label: 'Cấu hình trọn gói A-Z',
    text: 'Hãy kiểm tra và cấu hình trọn gói cửa hàng giúp tôi',
  },
  {
    id: 'receipt-qr',
    label: 'Đổi mẫu bill & QR quầy',
    text: 'Hãy kiểm tra các mẫu hoá đơn trong pay://receipt/templates, chọn mẫu phù hợp với quán của tôi rồi cấu hình bằng configure_receipt_style và sinh mã QR quầy đẹp bằng generate_vietqr.',
  },
  {
    id: 'menu-link',
    label: 'Nhập menu & tạo link thử',
    text: 'Hãy nhập thực đơn sau vào bảng giá bằng manage_product_catalog rồi tạo 1 link thanh toán mẫu có chi tiết món bằng create_payment_link.',
  },
  {
    id: 'audit-mail',
    label: 'Soát doanh thu & hộp thư',
    text: 'Hãy tổng hợp doanh thu hôm nay, kiểm tra các đơn đang chờ và rà soát hộp thư đến (list_inbound_events) xem có mail xác nhận Gmail hoặc mail lỗi nào không.',
  },
] as const;

const SAMPLE_ARGS_BY_TOOL: Record<string, Record<string, unknown>> = {
  get_dashboard_summary: {},
  list_transactions: { page: 1, limit: 10 },
  get_transaction_detail: { id: 1 },
  check_order_payment: { order_code: 'DH1024' },
  list_bank_accounts: { include_supported_banks: false },
  generate_vietqr: {
    amount: 150000,
    content: 'DH1024',
    template: 'standee',
    badge: 'PAY',
  },
  list_payment_links: { limit: 20 },
  list_webhooks_and_deliveries: { include_deliveries: true, limit: 10 },
  parse_bank_message: {
    sender: 'TPBank',
    text: 'TPBank: +150.000 VND vao TK 69238686888. Noi dung: DH1024 thanh toan don hang.',
    use_ai: false,
  },
  get_shop_settings: {},
  list_inbound_events: { channel: 'email', limit: 10 },
  create_payment_link: {
    title: 'Đơn hàng tạo qua AI',
    items: [
      { name: 'Cà phê sữa đá', qty: 2, price: 29000 },
      { name: 'Bánh sừng bò', qty: 1, price: 32000 },
    ],
    discount: 5000,
    customer_name: 'Khách đặt qua AI',
    expires_in_minutes: 60,
  },
  cancel_payment_link: { order_code: 'PAY123456' },
  delete_payment_link: { order_code: 'PAY123456' },
  upsert_bank_account: {
    bank_code: 'TPB',
    account_number: '69238686888',
    account_holder: 'PHAM THANH NAM',
    default_prefix: 'DH',
    is_default: true,
  },
  set_default_bank_account: { id: 1 },
  delete_bank_account: { id: 999 },
  update_shop_settings: {
    qr_subtitle: 'Quét mã VietQR để thanh toán',
  },
  configure_receipt_style: {
    template: 'ticket_stub',
    accent_color: '#047857',
    font_style: 'sans',
    header_align: 'center',
    divider_style: 'dashed',
    show_logo: true,
    logo_shape: 'rounded',
    logo_size: 56,
    custom_tagline: 'Pha chế thủ công mỗi ngày',
    stamp_label: 'ĐÃ THANH TOÁN',
    receipt_footer: 'Cảm ơn Quý khách và hẹn gặp lại!',
    bill_prefix: 'HD',
    bill_seq_mode: 'date_random',
  },
  configure_alerts_and_security: {
    telegram_enabled: false,
    ai_fallback_enabled: true,
    strict_email_whitelist: true,
    senders_action: 'add',
    senders: ['no-reply@tpb.vn'],
    staff_viewer_enabled: false,
    staff_allowed_banks: ['TPB'],
  },
  manage_halftone_presets: {
    action: 'create_procedural',
    name: 'Sóng xanh cửa hàng',
    dither: 'floyd',
    contrast: 1.3,
    brightness: 0,
    color_mode: 'custom',
    fg: '#1d4ed8',
    bg: '#ffffff',
  },
  manage_webhook: { action: 'test', id: 1 },
  record_manual_transaction: {
    amount: 150000,
    transaction_type: 'credit',
    order_code: 'DH1024',
    sender_name: 'KHACH TEST MCP',
    description: 'DH1024 thanh toan qua AI MCP',
  },
  get_product_catalog: {},
  configure_catalog_api: {
    save: false,
    sample_json: {
      products: [
        { title: 'Cà phê sữa đá', variants: [{ price: 29, sku: 'CF01' }], product_type: 'Đồ uống' },
      ],
    },
    mapping: {
      preset: 'custom',
      items_path: 'products',
      name_path: 'title',
      price_path: 'variants.0.price',
      sku_path: 'variants.0.sku',
      category_path: 'product_type',
      price_multiplier: 1000,
    },
  },
  manage_product_catalog: {
    action: 'import_lines',
    lines_text: 'Cà phê muối - 35k\nTrà đào cam sả | 39.000',
  },
};

export function McpControlView({
  refreshTrigger = 0,
  onMutated,
}: {
  refreshTrigger?: number;
  onMutated?: () => void;
}) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);

  const [clientTab, setClientTab] = useState<'antigravity' | 'claude'>('antigravity');
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);
  const [tools, setTools] = useState<McpToolItem[]>([]);
  const [resources, setResources] = useState<McpResourceItem[]>([]);
  const [prompts, setPrompts] = useState<McpPromptItem[]>([]);
  const [loadingRegistry, setLoadingRegistry] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'read' | 'write'>('all');
  const [toolSearch, setToolSearch] = useState('');

  const [selectedTool, setSelectedTool] = useState<string>('get_dashboard_summary');
  const [argsJsonText, setArgsJsonText] = useState('{}');
  const [runningTool, setRunningTool] = useState(false);
  const [toolLatencyMs, setToolLatencyMs] = useState<number | null>(null);
  const [toolOutput, setToolOutput] = useState<string>('');
  const [toolFailed, setToolFailed] = useState(false);
  const [showRawWorkbench, setShowRawWorkbench] = useState(false);

  const { notify, copyText } = useToast();

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-worker.workers.dev';
  const mcpUrl = `${origin}/mcp`;

  const loadAll = useCallback(async () => {
    setLoadingRegistry(true);
    try {
      const [setRes, toolsRes, resRes, promptsRes] = await Promise.all([
        api.getSettings(),
        api.callMcpRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        api.callMcpRpc({ jsonrpc: '2.0', id: 2, method: 'resources/list' }),
        api.callMcpRpc({ jsonrpc: '2.0', id: 3, method: 'prompts/list' }),
      ]);
      setSettings(setRes.data);
      const tResult = (toolsRes.result || {}) as { tools?: McpToolItem[] };
      const rResult = (resRes.result || {}) as { resources?: McpResourceItem[] };
      const pResult = (promptsRes.result || {}) as { prompts?: McpPromptItem[] };
      setTools(Array.isArray(tResult.tools) ? tResult.tools : []);
      setResources(Array.isArray(rResult.resources) ? rResult.resources : []);
      setPrompts(Array.isArray(pResult.prompts) ? pResult.prompts : []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được cài đặt Trợ lý AI', 'error');
    } finally {
      setLoadingRegistry(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshTrigger]);

  const handleToggleSetting = async (patch: Partial<Pick<AppSettings, 'mcp_enabled' | 'mcp_allow_write'>>) => {
    setSavingToggle(true);
    try {
      const res = await api.updateSettings(patch);
      setSettings(res.data);
      notify('Đã cập nhật quyền cho trợ lý AI');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật thất bại', 'error');
    } finally {
      setSavingToggle(false);
    }
  };

  const handleRotateKey = async () => {
    setRotating(true);
    try {
      const res = await api.rotateKeys('mcp_key');
      setSettings(res.data);
      setConfirmRotate(false);
      notify('Đã tạo mã kết nối AI mới (mã cũ không còn hiệu lực)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Đổi mã kết nối AI thất bại', 'error');
    } finally {
      setRotating(false);
    }
  };

  const handleCopyQuickPrompt = (id: string, text: string) => {
    copyText(text, 'câu lệnh mẫu AI');
    setCopiedPromptId(id);
    window.setTimeout(() => {
      setCopiedPromptId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const selectTool = (toolName: string) => {
    setSelectedTool(toolName);
    const sample = SAMPLE_ARGS_BY_TOOL[toolName] ?? {};
    setArgsJsonText(JSON.stringify(sample, null, 2));
    setToolOutput('');
    setToolLatencyMs(null);
    setToolFailed(false);
  };

  const handleRunTool = async () => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      const raw = argsJsonText.trim() ? JSON.parse(argsJsonText) : {};
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Nội dung tuỳ chọn phải nằm trong cặp dấu ngoặc nhọn { ... }');
      }
      parsedArgs = raw as Record<string, unknown>;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Nội dung tuỳ chọn chưa đúng định dạng', 'error');
      return;
    }

    setRunningTool(true);
    setShowRawWorkbench(true);
    const started = performance.now();
    try {
      const rpcRes = await api.callMcpRpc({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: selectedTool,
          arguments: parsedArgs,
        },
      });
      setToolLatencyMs(Math.round(performance.now() - started));
      const resultObj = rpcRes.result as { isError?: boolean; structuredContent?: unknown } | undefined;
      const hasErr = Boolean(rpcRes.error || resultObj?.isError);
      setToolFailed(hasErr);
      setToolOutput(JSON.stringify(rpcRes.result ?? rpcRes.error ?? rpcRes, null, 2));
      const toolDef = tools.find((t) => t.name === selectedTool);
      if (!hasErr && toolDef && !toolDef.annotations?.readOnlyHint) {
        onMutated?.();
      }
    } catch (err) {
      setToolLatencyMs(Math.round(performance.now() - started));
      setToolFailed(true);
      setToolOutput(JSON.stringify({ error: err instanceof Error ? err.message : 'Không chạy được lệnh thử' }, null, 2));
    } finally {
      setRunningTool(false);
    }
  };

  const handleReadResource = async (uri: string) => {
    setRunningTool(true);
    setShowRawWorkbench(true);
    const started = performance.now();
    try {
      const rpcRes = await api.callMcpRpc({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'resources/read',
        params: { uri },
      });
      setToolLatencyMs(Math.round(performance.now() - started));
      setToolFailed(Boolean(rpcRes.error));
      setToolOutput(JSON.stringify(rpcRes.result ?? rpcRes.error, null, 2));
    } catch (err) {
      setToolFailed(true);
      setToolOutput(JSON.stringify({ error: err instanceof Error ? err.message : 'Không đọc được dữ liệu' }, null, 2));
    } finally {
      setRunningTool(false);
    }
  };

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return tools.filter((t) => {
      const isRead = Boolean(t.annotations?.readOnlyHint);
      if (filterMode === 'read' && !isRead) return false;
      if (filterMode === 'write' && isRead) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        (t.title || '').toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [tools, filterMode, toolSearch]);

  const activeToolDef = useMemo(
    () => tools.find((t) => t.name === selectedTool) || null,
    [tools, selectedTool],
  );

  const mcpKey = settings?.mcp_api_key || '';
  const maskedKey = mcpKey
    ? showKey
      ? mcpKey
      : `${mcpKey.slice(0, 10)}••••••••••••••••••••`
    : '';

  const configSnippet = useMemo(() => {
    const tokenDisplay = mcpKey || 'mcp_live_your_key';
    if (clientTab === 'antigravity') {
      return JSON.stringify(
        {
          mcpServers: {
            'pay-personal': {
              serverUrl: mcpUrl,
              headers: {
                Authorization: `Bearer ${tokenDisplay}`,
              },
            },
          },
        },
        null,
        2,
      );
    }
    return JSON.stringify(
      {
        mcpServers: {
          'pay-personal': {
            command: 'node',
            args: ['scripts/mcp-stdio.mjs'],
            env: {
              PAY_PERSONAL_URL: mcpUrl,
              PAY_PERSONAL_MCP_KEY: tokenDisplay,
            },
          },
        },
      },
      null,
      2,
    );
  }, [clientTab, mcpUrl, mcpKey]);

  const curlSnippet = useMemo(() => {
    const tokenDisplay = mcpKey || 'mcp_live_your_key';
    return `curl -X POST "${mcpUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -H "Authorization: Bearer ${tokenDisplay}" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;
  }, [mcpUrl, mcpKey]);

  const readCount = tools.filter((t) => t.annotations?.readOnlyHint).length;
  const writeCount = tools.length - readCount;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <header className="page-header">
        <div>
          <h1>Trợ lý AI quản lý cửa hàng (MCP)</h1>
          <p>
            Kết nối Antigravity, Claude hoặc Cursor để AI tự thiết lập thông tin cửa hàng, mẫu hoá đơn, mã QR quầy, bảng giá và tạo đơn thu tiền an toàn.
          </p>
        </div>
        <div className="header-actions">
          <span className={settings?.mcp_enabled ? 'badge badge-success' : 'badge badge-neutral'}>
            <Bot size={13} aria-hidden="true" />
            <span>{settings?.mcp_enabled ? 'Đang bật MCP' : 'Đang tắt MCP'}</span>
          </span>
          <span className={settings?.mcp_allow_write ? 'badge badge-brand' : 'badge badge-neutral'}>
            {settings?.mcp_allow_write ? 'Cho phép AI ghi' : 'Chỉ xem sổ'}
          </span>
        </div>
      </header>

      {/* Top Grid: Quick Connection + Client Config & 1-Tap Prompts */}
      <div className="grid-2">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Kết nối nhanh &amp; Quyền trợ lý AI</h2>
              <p className="panel-sub">Bật 2 công tắc dưới đây để AI có thể đọc sổ hoặc cấu hình cửa hàng thay bạn.</p>
            </div>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="switch-row" style={{ cursor: 'pointer' }}>
              <div className="switch-copy">
                <strong>Bật MCP</strong>
                <span>Mở cổng kết nối cho trợ lý AI từ ứng dụng bên ngoài. Tắt đi sẽ chặn toàn bộ kết nối ngay lập tức.</span>
              </div>
              <input
                type="checkbox"
                disabled={savingToggle || !settings}
                checked={settings?.mcp_enabled ?? true}
                onChange={(e) => void handleToggleSetting({ mcp_enabled: e.target.checked })}
              />
            </label>

            <label className="switch-row" style={{ cursor: 'pointer' }}>
              <div className="switch-copy">
                <strong>Cho phép AI ghi/cấu hình</strong>
                <span>Tạo link thu tiền, chỉnh mẫu hoá đơn, QR Halftone, bảng giá và cảnh báo. Tắt nếu chỉ muốn AI xem báo cáo.</span>
              </div>
              <input
                type="checkbox"
                disabled={savingToggle || !settings}
                checked={settings?.mcp_allow_write ?? true}
                onChange={(e) => void handleToggleSetting({ mcp_allow_write: e.target.checked })}
              />
            </label>

            <div className="field">
              <span className="field-label">Đường dẫn MCP</span>
              <div className="copy-row">
                <input readOnly className="input mono" value={mcpUrl} aria-label="Đường dẫn kết nối MCP" />
                <CopyButton value={mcpUrl} label="đường dẫn MCP" text="Chép link" />
              </div>
            </div>

            <div className="field">
              <span className="field-label">Mã kết nối bí mật</span>
              <div className="copy-row">
                <div className="input-with-action" style={{ flex: 1 }}>
                  <input
                    readOnly
                    className="input mono"
                    style={{ paddingRight: 34 }}
                    value={maskedKey}
                    aria-label="Mã kết nối AI"
                  />
                  <button
                    type="button"
                    className="input-trailing-btn"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Ẩn mã kết nối AI' : 'Hiện mã kết nối AI'}
                  >
                    {showKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                  </button>
                </div>
                <CopyButton value={mcpKey} label="mã kết nối AI" text="Chép mã" />
                {!confirmRotate ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setConfirmRotate(true)}
                    title="Đổi mã kết nối AI mới"
                    aria-label="Đổi mã kết nối AI mới"
                  >
                    <RotateCw size={14} aria-hidden="true" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={rotating}
                      onClick={() => void handleRotateKey()}
                    >
                      Đổi mã?
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setConfirmRotate(false)}>
                      Huỷ
                    </button>
                  </>
                )}
              </div>
            </div>

            <div
              className="flat-well"
              style={{
                fontSize: '12.5px',
                color: 'var(--ink-secondary)',
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
                padding: '10px 12px',
              }}
            >
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--emerald-ink)' }} aria-hidden="true" />
              <span>
                Bảo mật: AI không bao giờ đọc được mật khẩu quản trị, Bot Token Telegram hay các khoá bí mật gốc của cửa hàng.
              </span>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Gắn vào ứng dụng AI &amp; Lệnh mẫu</h2>
              <p className="panel-sub">Chép cấu hình dán vào phần mềm AI, rồi bấm chép câu lệnh mẫu bên dưới.</p>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={clientTab === 'antigravity' ? 'is-active' : ''}
                onClick={() => setClientTab('antigravity')}
              >
                Antigravity / Cursor
              </button>
              <button
                type="button"
                className={clientTab === 'claude' ? 'is-active' : ''}
                onClick={() => setClientTab('claude')}
              >
                Claude Desktop
              </button>
            </div>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              {clientTab === 'antigravity' ? (
                <>
                  Dán vào <code className="mono">mcp_config.json</code> (Antigravity / Windsurf) hoặc <code className="mono">.cursor/mcp.json</code> (Cursor).
                </>
              ) : (
                <>Dán vào file cấu hình MCP của ứng dụng Claude Desktop trên máy tính.</>
              )}
            </div>

            <pre
              className="flat-well mono"
              style={{
                margin: 0,
                padding: '10px 12px',
                fontSize: '11.5px',
                lineHeight: 1.45,
                overflowX: 'auto',
                whiteSpace: 'pre',
              }}
            >
              {configSnippet}
            </pre>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                Sẵn sàng: {tools.length} lệnh ({readCount} xem · {writeCount} cấu hình) · {resources.length} dữ liệu · {prompts.length} hướng dẫn
              </span>
              <CopyButton value={configSnippet} label="cấu hình kết nối AI" text="Chép cấu hình" />
            </div>

            <hr className="section-divider" />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={14} style={{ color: 'var(--brand-ink)' }} aria-hidden="true" />
                <span>Câu lệnh mẫu cho chủ quán (bấm để chép gửi AI)</span>
              </div>
              <div className="chip-group">
                {QUICK_AI_PROMPTS.map((item) => {
                  const isCopied = copiedPromptId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`filter-chip${isCopied ? ' is-active' : ''}`}
                      onClick={() => handleCopyQuickPrompt(item.id, item.text)}
                      title={item.text}
                    >
                      {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                      <span>{isCopied ? 'Đã chép lệnh' : item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                Mẹo: Chép câu <strong style={{ color: 'var(--ink-secondary)' }}>&ldquo;Hãy kiểm tra và cấu hình trọn gói cửa hàng giúp tôi&rdquo;</strong> để AI tự rà soát từ A-Z.
              </div>
            </div>

            <details className="raw-details">
              <summary>
                <span>Lệnh cURL / n8n (Dành cho lập trình viên)</span>
                <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>HTTP POST JSON-RPC</span>
              </summary>
              <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <pre
                  className="flat-well mono"
                  style={{
                    margin: 0,
                    padding: 10,
                    fontSize: '11.5px',
                    lineHeight: 1.45,
                    overflowX: 'auto',
                    whiteSpace: 'pre',
                  }}
                >
                  {curlSnippet}
                </pre>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <CopyButton value={curlSnippet} label="lệnh cURL MCP" text="Chép cURL" />
                </div>
              </div>
            </details>
          </div>
        </section>
      </div>

      {/* Interactive MCP Tool Explorer & Calm Testbench */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Danh sách lệnh AI &amp; Dùng thử ({tools.length})</h2>
            <p className="panel-sub">
              Chọn một lệnh để xem AI có thể làm gì hoặc bấm chạy thử nhanh trực tiếp.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="segmented">
              <button
                type="button"
                className={filterMode === 'all' ? 'is-active' : ''}
                onClick={() => setFilterMode('all')}
              >
                Tất cả ({tools.length})
              </button>
              <button
                type="button"
                className={filterMode === 'read' ? 'is-active' : ''}
                onClick={() => setFilterMode('read')}
              >
                Chỉ xem ({readCount})
              </button>
              <button
                type="button"
                className={filterMode === 'write' ? 'is-active' : ''}
                onClick={() => setFilterMode('write')}
              >
                Cấu hình &amp; Tạo ({writeCount})
              </button>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void loadAll()}
              disabled={loadingRegistry}
            >
              <RefreshCw size={13} className={loadingRegistry ? 'spin-icon' : ''} aria-hidden="true" />
              <span>Tải lại</span>
            </button>
          </div>
        </div>

        <div className="panel-body">
          <div className="grid-2" style={{ alignItems: 'start' }}>
            {/* Left: Tools & Resources Picker */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input"
                placeholder="Tìm lệnh AI (VD: receipt, halftone, alerts, vietqr, đơn hàng)..."
                value={toolSearch}
                onChange={(e) => setToolSearch(e.target.value)}
                aria-label="Tìm lệnh AI"
              />

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  maxHeight: 380,
                  overflowY: 'auto',
                  paddingRight: 4,
                }}
              >
                {filteredTools.map((t) => {
                  const active = selectedTool === t.name;
                  const isRead = Boolean(t.annotations?.readOnlyHint);
                  return (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => selectTool(t.name)}
                      className="flat-well"
                      style={{
                        textAlign: 'left',
                        cursor: 'pointer',
                        padding: '9px 12px',
                        border: active ? '1.5px solid var(--brand)' : '1px solid var(--border-subtle)',
                        background: active ? 'var(--brand-soft)' : undefined,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong className="mono" style={{ fontSize: '12.5px', color: active ? 'var(--brand-ink)' : 'var(--ink-primary)' }}>
                          {t.name}
                        </strong>
                        <span className={isRead ? 'badge badge-success' : 'badge badge-brand'}>
                          {isRead ? 'Chỉ xem' : 'Thao tác'}
                        </span>
                      </div>
                      {t.title && (
                        <div style={{ fontSize: '12.5px', fontWeight: 600, marginTop: 3 }}>{t.title}</div>
                      )}
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: 2, lineHeight: 1.4 }}>
                        {t.description}
                      </div>
                    </button>
                  );
                })}
              </div>

              {resources.length > 0 && (
                <div style={{ marginTop: 4 }}>
                  <div className="field-label" style={{ marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
                    <BookOpen size={13} aria-hidden="true" />
                    <span>Tài nguyên đọc nhanh (bấm để xem)</span>
                  </div>
                  <div className="chip-group">
                    {resources.map((r) => (
                      <button
                        key={r.uri}
                        type="button"
                        className="filter-chip mono"
                        style={{ fontSize: '11.5px' }}
                        onClick={() => void handleReadResource(r.uri)}
                        title={r.description}
                      >
                        {r.uri}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Streamlined Runner + Collapsible Raw JSON-RPC Testbench */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="flat-well" style={{ padding: '12px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Terminal size={15} aria-hidden="true" />
                    <strong className="mono" style={{ fontSize: '13.5px' }}>{selectedTool}</strong>
                  </div>
                  {activeToolDef && !activeToolDef.annotations?.readOnlyHint && !settings?.mcp_allow_write && (
                    <span className="badge badge-neutral">
                      <Lock size={11} aria-hidden="true" />
                      <span>Đang bị khoá bởi chế độ Chỉ đọc</span>
                    </span>
                  )}
                </div>
                {activeToolDef?.title && (
                  <div style={{ fontSize: '13px', fontWeight: 600, marginTop: 6 }}>{activeToolDef.title}</div>
                )}
                {activeToolDef && (
                  <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                    {activeToolDef.description}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={runningTool}
                  onClick={() => void handleRunTool()}
                >
                  <Play size={14} aria-hidden="true" />
                  <span>{runningTool ? 'Đang chạy thử...' : 'Chạy thử lệnh này'}</span>
                </button>
                {toolLatencyMs !== null && (
                  <span className={toolFailed ? 'badge badge-danger' : 'badge badge-success'}>
                    {toolFailed ? <AlertTriangle size={12} aria-hidden="true" /> : <CheckCircle2 size={12} aria-hidden="true" />}
                    <span>{toolFailed ? 'Lỗi / Bị chặn' : 'Thành công'} · {toolLatencyMs}ms</span>
                  </span>
                )}
              </div>

              <details
                className="raw-details"
                open={showRawWorkbench}
                onToggle={(e) => setShowRawWorkbench(e.currentTarget.open)}
              >
                <summary>
                  <span>Tham số JSON-RPC &amp; Kết quả kỹ thuật</span>
                  <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                    {toolOutput ? 'Có kết quả' : 'Mở để chỉnh JSON'}
                  </span>
                </summary>
                <div className="raw-details-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <label className="field">
                    <span className="field-label">Dữ liệu đầu vào (JSON arguments)</span>
                    <textarea
                      className="textarea mono"
                      rows={7}
                      value={argsJsonText}
                      onChange={(e) => setArgsJsonText(e.target.value)}
                    />
                  </label>

                  {toolOutput && (
                    <div className="field">
                      <span className="field-label">Kết quả trả về cho trợ lý AI</span>
                      <pre
                        className="flat-well mono"
                        style={{
                          margin: 0,
                          padding: 12,
                          fontSize: '12px',
                          lineHeight: 1.5,
                          maxHeight: 300,
                          overflow: 'auto',
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {toolOutput}
                      </pre>
                    </div>
                  )}
                </div>
              </details>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
