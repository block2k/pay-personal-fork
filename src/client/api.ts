import type { StoredMail } from '../shared/mail';
import type {
  AppSettings,
  BankAccountRecord,
  CatalogFieldMapping,
  CatalogItem,
  DashboardSummary,
  EdgeCapabilities,
  HalftonePreset,
  InboundEventRecord,
  McpOauthSessionRecord,
  OrderLineItem,
  ParsedTransactionResult,
  PaymentLinkRecord,
  PublicPaymentCheckout,
  TransactionRecord,
  WebhookDeliveryRecord,
  WebhookRule,
} from '../shared/types';

export class UnauthorizedError extends Error {
  constructor(message = 'Phiên đăng nhập hết hạn') {
    super(message);
  }
}

let onUnauthorizedCallback: (() => void) | null = null;

export function setOnUnauthorized(cb: (() => void) | null) {
  onUnauthorizedCallback = cb;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof ArrayBuffer) && !(init.body instanceof Blob)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    onUnauthorizedCallback?.();
    throw new UnauthorizedError();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Lỗi HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  authMe: () =>
    requestJson<{
      authenticated: boolean;
      access_email?: string | null;
      app_title: string;
      password_configured: boolean;
      generated_admin_password: string | null;
      turnstile_site_key?: string | null;
      edge_capabilities?: EdgeCapabilities;
    }>('/api/auth/me'),

  login: (password: string, turnstileToken?: string) =>
    requestJson<{ ok: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password, turnstile_token: turnstileToken || undefined }),
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  dashboard: () => requestJson<{ data: DashboardSummary }>('/api/dashboard'),

  listTransactions: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    return requestJson<{ data: TransactionRecord[]; total: number; page: number; limit: number }>(
      `/api/transactions?${qs.toString()}`,
    );
  },

  getTransaction: (id: number) =>
    requestJson<{ data: TransactionRecord }>(`/api/transactions/${id}`),

  deleteTransaction: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/transactions/${id}`, { method: 'DELETE' }),

  bulkDeleteTransactions: (ids: number[]) =>
    requestJson<{ ok: boolean; deleted: number }>('/api/transactions/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  retryTransactionWebhook: (id: number) =>
    requestJson<{ ok: boolean; data: TransactionRecord }>(`/api/transactions/${id}/retry`, {
      method: 'POST',
    }),

  exportTransactionsCsv: async (params: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, v);
    }
    const res = await fetch(`/api/transactions/export.csv?${qs.toString()}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) throw new Error('Không thể xuất CSV');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `giao-dich-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  listInboundEvents: (
    params: { channel?: string; status?: string; limit?: number; view?: 'summary' | 'full' } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.channel) qs.set('channel', params.channel);
    if (params.status) qs.set('status', params.status);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.view) qs.set('view', params.view);
    return requestJson<{ data: InboundEventRecord[] }>(`/api/inbound-events?${qs.toString()}`);
  },

  getInboundEvent: (id: number) =>
    requestJson<{ data: InboundEventRecord; mail: StoredMail | null }>(`/api/inbound-events/${id}`),

  dismissInboundEvent: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/inbound-events/${id}/dismiss`, { method: 'POST' }),

  listWebhooks: () => requestJson<{ data: WebhookRule[] }>('/api/webhooks'),

  createWebhook: (payload: Partial<WebhookRule>) =>
    requestJson<{ data: WebhookRule }>('/api/webhooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWebhook: (id: number, payload: Partial<WebhookRule>) =>
    requestJson<{ data: WebhookRule }>(`/api/webhooks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteWebhook: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/webhooks/${id}`, { method: 'DELETE' }),

  testWebhook: (id: number, overrides?: Record<string, unknown>) =>
    requestJson<{
      data: {
        ok: boolean;
        status: number | null;
        response_time_ms: number;
        response_body: string;
        request_headers: Record<string, string>;
        payload: unknown;
        error?: string;
      };
    }>(`/api/webhooks/${id}/test`, {
      method: 'POST',
      body: JSON.stringify(overrides || {}),
    }),

  listDeliveries: (status?: string) =>
    requestJson<{ data: WebhookDeliveryRecord[] }>(
      `/api/deliveries${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),

  retryDelivery: (id: number) =>
    requestJson<{ data: WebhookDeliveryRecord }>(`/api/deliveries/${id}/retry`, {
      method: 'POST',
    }),

  listBankAccounts: () => requestJson<{ data: BankAccountRecord[] }>('/api/bank-accounts'),

  createBankAccount: (payload: {
    bank_code: string;
    account_number: string;
    account_holder: string;
    default_prefix?: string;
    is_default?: boolean;
  }) =>
    requestJson<{ data: BankAccountRecord[] }>('/api/bank-accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setDefaultBankAccount: (id: number) =>
    requestJson<{ data: BankAccountRecord[] }>(`/api/bank-accounts/${id}/default`, { method: 'POST' }),
  deleteBankAccount: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/bank-accounts/${id}`, { method: 'DELETE' }),

  getSettings: () => requestJson<{ data: AppSettings }>('/api/settings'),

  updateSettings: (patch: Partial<AppSettings>) =>
    requestJson<{ data: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  rotateKeys: (target: 'api_key' | 'hmac' | 'both' | 'staff_token' | 'mcp_key') =>
    requestJson<{ data: AppSettings }>('/api/settings/rotate-keys', {
      method: 'POST',
      body: JSON.stringify({ target }),
    }),

  callMcpRpc: (rpcBody: Record<string, unknown>) =>
    requestJson<Record<string, unknown>>('/api/mcp', {
      method: 'POST',
      body: JSON.stringify(rpcBody),
    }),

  listMcpOauthSessions: () =>
    requestJson<{ data: McpOauthSessionRecord[] }>('/api/mcp/oauth/sessions'),

  revokeMcpOauthSession: (id: number) =>
    requestJson<{ ok: boolean; data: McpOauthSessionRecord[] }>(`/api/mcp/oauth/sessions/${id}`, {
      method: 'DELETE',
    }),

  autoBindEmailDomain: (payload: {
    domain: string;
    local_part?: string;
    catch_all?: boolean;
    worker_name?: string;
    api_token?: string;
    backup_forward_to?: string;
  }) =>
    requestJson<{
      data: {
        zone_id: string;
        zone_name: string;
        domain: string;
        email_address: string;
        worker_name: string;
        mode: 'catch_all' | 'created' | 'updated';
        dns_status: string;
        rule_id: string;
        settings: AppSettings;
      };
    }>('/api/email-routing/auto-bind', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listPaymentLinks: (status?: string) =>
    requestJson<{ data: PaymentLinkRecord[] }>(
      `/api/payment-links${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),

  createPaymentLink: (payload: {
    title: string;
    order_code?: string;
    customer_name?: string;
    expected_amount: number;
    discount?: number;
    items?: OrderLineItem[];
    bank_code: string;
    account_number: string;
    account_holder: string;
    expires_in_minutes?: number | null;
  }) =>
    requestJson<{ data: PaymentLinkRecord }>('/api/payment-links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelPaymentLink: (id: number) =>
    requestJson<{ data: PaymentLinkRecord }>(`/api/payment-links/${id}/cancel`, { method: 'POST' }),

  deletePaymentLink: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/payment-links/${id}`, { method: 'DELETE' }),

  saveHalftonePreset: (preset: HalftonePreset) =>
    requestJson<{ ok: boolean; preset: HalftonePreset; presets: HalftonePreset[] }>('/api/halftone/preset', {
      method: 'POST',
      body: JSON.stringify(preset),
    }),

  deleteHalftonePreset: (presetId: string) =>
    requestJson<{ ok: boolean; presets: HalftonePreset[] }>(`/api/halftone/preset/${encodeURIComponent(presetId)}`, {
      method: 'DELETE',
    }),

  getPublicPayLink: (slug: string) =>
    requestJson<{ data: PublicPaymentCheckout }>(`/api/public/pay/${encodeURIComponent(slug)}`),

  getStaffFeed: (staffToken: string) =>
    requestJson<{
      data: {
        app_title: string;
        allowed_banks: string[];
        bank_accounts: BankAccountRecord[];
        transactions: TransactionRecord[];
      };
    }>(`/api/staff/feed?staff_token=${encodeURIComponent(staffToken)}`),

  getCatalogItems: () =>
    requestJson<{
      data: {
        items: CatalogItem[];
        remote_count: number;
        preset_count: number;
        api_configured: boolean;
        catalog_mapping?: CatalogFieldMapping;
        source_error: string | null;
      };
    }>('/api/catalog/items'),

  testCatalogApi: (payload: {
    url?: string;
    api_key?: string;
    mapping?: Partial<CatalogFieldMapping>;
    raw_json?: string;
  }) =>
    requestJson<{
      data: {
        items: CatalogItem[];
        count: number;
        detected_array_paths: string[];
        sample_keys: string[];
        raw_sample: Record<string, unknown>[];
      };
    }>('/api/catalog/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  fetchLogoAsDataUrl: (url: string) =>
    requestJson<{
      data: {
        data_url: string;
      };
    }>('/api/settings/fetch-logo', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  testTelegram: () =>
    requestJson<{ data: { ok: boolean; description?: string } }>('/api/settings/test-telegram', {
      method: 'POST',
    }),

  testAi: (payload?: { text?: string; sender?: string; subject?: string }) =>
    requestJson<{
      data: {
        ok: boolean;
        ai_bound: boolean;
        model: string;
        used_ai: boolean;
        ai_reason?: string;
        parsed: ParsedTransactionResult;
      };
    }>('/api/settings/test-ai', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  simulateJson: (payload: {
    mode: 'email' | 'webhook';
    commit: boolean;
    from?: string;
    subject?: string;
    text?: string;
    html?: string;
    webhook_payload?: Record<string, unknown>;
  }) =>
    requestJson<{
      data: {
        status: string;
        message?: string;
        parsed?: ParsedTransactionResult;
        transaction?: TransactionRecord;
      };
    }>('/api/sandbox/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  simulateRawEml: (buffer: ArrayBuffer, commit: boolean) =>
    requestJson<{
      data: {
        status: string;
        message?: string;
        parsed?: ParsedTransactionResult;
        transaction?: TransactionRecord;
      };
    }>(`/api/sandbox/simulate?commit=${commit ? 'true' : 'false'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'message/rfc822' },
      body: buffer,
    }),
};
