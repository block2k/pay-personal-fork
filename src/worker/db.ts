import type {
  AccountBalanceSummary,
  AdminAuthMethod,
  AdminPasswordSource,
  AdminSessionRecord,
  AppSettings,
  BankAccountRecord,
  BillSeqMode,
  CatalogItem,
  DashboardSummary,
  HalftonePreset,
  InboundEventRecord,
  McpOauthClientRecord,
  McpToolGroupId,
  OrderLineItem,
  PaymentLinkRecord,
  PaymentLinkStatus,
  PublicPaymentCheckout,
  TransactionRecord,
  WebhookDeliveryRecord,
  WebhookRule,
} from '../shared/types';
import { DEFAULT_AUTHORIZED_EMAIL_SENDERS, findBank } from '../shared/banks';
import { sanitizeHalftonePreset } from '../shared/halftone';
import {
  DEFAULT_CATALOG_MAPPING,
  DEFAULT_RECEIPT_STYLE,
  normalizeCatalogPayload,
  sanitizeBillPrefix,
  sanitizeCatalogMapping,
  sanitizeReceiptLogoDataUrl,
  sanitizeReceiptStyle,
} from '../shared/catalog';
import {
  generateRandomSecret,
  hashPasswordPbkdf2,
  sha256Hex,
  timingSafeEqualStr,
  verifyPasswordPbkdf2,
} from './crypto';
import { assertAllowedWebhookUrl } from './dispatcher';
import type { Env } from './env';

const initializedDbs = new WeakSet<object>();

const BOOTSTRAP_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS inbound_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL,
    external_event_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    sender TEXT,
    recipient TEXT,
    subject TEXT,
    preview TEXT,
    payload_json TEXT,
    error_message TEXT,
    transaction_id INTEGER,
    received_at TEXT NOT NULL,
    processed_at TEXT,
    UNIQUE(channel, external_event_id)
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT,
    reference_code TEXT,
    amount INTEGER NOT NULL,
    bank_code TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_number TEXT,
    sender_name TEXT,
    transaction_type TEXT NOT NULL DEFAULT 'credit',
    transaction_date TEXT NOT NULL,
    description TEXT,
    balance_after INTEGER,
    source TEXT NOT NULL DEFAULT 'email',
    webhook_status TEXT NOT NULL DEFAULT 'pending',
    raw_data TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS webhooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    http_method TEXT NOT NULL DEFAULT 'POST',
    payload_format TEXT NOT NULL DEFAULT 'sepay',
    auth_type TEXT NOT NULL DEFAULT 'hmac',
    secret_key TEXT,
    api_key TEXT,
    extra_headers TEXT,
    custom_template TEXT,
    filter_type TEXT NOT NULL DEFAULT 'credit',
    filter_banks TEXT NOT NULL DEFAULT '[]',
    filter_account TEXT,
    code_prefixes TEXT NOT NULL DEFAULT '[]',
    only_with_code INTEGER NOT NULL DEFAULT 0,
    min_amount INTEGER NOT NULL DEFAULT 0,
    require_sepay_ack INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER,
    webhook_id INTEGER NOT NULL,
    webhook_name TEXT NOT NULL,
    url TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    request_headers_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    response_code INTEGER,
    response_body TEXT,
    response_time_ms INTEGER,
    error_code TEXT,
    error_message TEXT,
    attempt_number INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT NOT NULL,
    last_attempt_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bank_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_code TEXT NOT NULL,
    bank_bin TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    account_holder TEXT NOT NULL,
    default_prefix TEXT NOT NULL DEFAULT 'DH',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS auth_rate_limits (
    ip TEXT PRIMARY KEY,
    fail_count INTEGER NOT NULL DEFAULT 0,
    window_start INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS payment_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    order_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    customer_name TEXT,
    expected_amount INTEGER NOT NULL DEFAULT 0,
    paid_amount INTEGER NOT NULL DEFAULT 0,
    discount INTEGER NOT NULL DEFAULT 0,
    items_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending',
    bank_code TEXT NOT NULL,
    bank_bin TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    account_holder TEXT NOT NULL,
    matched_tx_id INTEGER,
    expires_at TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payment_links_order_code ON payment_links(order_code)`,
  `CREATE INDEX IF NOT EXISTS idx_payment_links_status ON payment_links(status)`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_secret_hash TEXT,
    client_name TEXT NOT NULL,
    redirect_uris_json TEXT NOT NULL,
    token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
    code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    client_name TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    scope TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    resource TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    access_token_hash TEXT NOT NULL UNIQUE,
    refresh_token_hash TEXT UNIQUE,
    client_id TEXT NOT NULL,
    client_name TEXT NOT NULL,
    scope TEXT NOT NULL,
    resource TEXT,
    expires_at TEXT NOT NULL,
    refresh_expires_at TEXT,
    last_used_at TEXT,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_oauth_codes_expires ON mcp_oauth_codes(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_active ON mcp_oauth_tokens(revoked_at, expires_at)`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL UNIQUE,
    session_token_hash TEXT NOT NULL UNIQUE,
    auth_method TEXT NOT NULL DEFAULT 'password',
    user_email TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_sessions_active ON admin_sessions(revoked_at, expires_at)`,
];

const LOGIN_WINDOW_SEC = 15 * 60;
const LOGIN_MAX_FAILS = 8;

export async function checkLoginRateLimit(
  db: D1Database,
  ip: string,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  await ensureSchema(db);
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare('SELECT fail_count, window_start FROM auth_rate_limits WHERE ip = ?')
    .bind(ip)
    .first<{ fail_count: number; window_start: number }>();
  if (!row) return { allowed: true, retryAfterSec: 0 };
  const elapsed = nowSec - Number(row.window_start || 0);
  if (elapsed >= LOGIN_WINDOW_SEC) return { allowed: true, retryAfterSec: 0 };
  if (Number(row.fail_count || 0) >= LOGIN_MAX_FAILS) {
    return { allowed: false, retryAfterSec: Math.max(1, LOGIN_WINDOW_SEC - elapsed) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export async function recordLoginFailure(db: D1Database, ip: string): Promise<void> {
  await ensureSchema(db);
  const nowSec = Math.floor(Date.now() / 1000);
  await db
    .prepare(
      `INSERT INTO auth_rate_limits (ip, fail_count, window_start)
       VALUES (?, 1, ?)
       ON CONFLICT(ip) DO UPDATE SET
         fail_count = CASE
           WHEN excluded.window_start - auth_rate_limits.window_start >= ? THEN 1
           ELSE auth_rate_limits.fail_count + 1
         END,
         window_start = CASE
           WHEN excluded.window_start - auth_rate_limits.window_start >= ? THEN excluded.window_start
           ELSE auth_rate_limits.window_start
         END`,
    )
    .bind(ip, nowSec, LOGIN_WINDOW_SEC, LOGIN_WINDOW_SEC)
    .run();

  await db
    .prepare('DELETE FROM auth_rate_limits WHERE window_start < ?')
    .bind(nowSec - LOGIN_WINDOW_SEC * 2)
    .run();
}

export async function clearLoginFailures(db: D1Database, ip: string): Promise<void> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM auth_rate_limits WHERE ip = ?').bind(ip).run();
}

export async function ensureSchema(db: D1Database): Promise<void> {
  if (initializedDbs.has(db as unknown as object)) return;
  await db.batch(BOOTSTRAP_STATEMENTS.map((sql) => db.prepare(sql)));
  // Migrate older databases that created payment_links prior to 0004
  const { results } = await db.prepare('PRAGMA table_info(payment_links)').all<{ name: string }>();
  const cols = new Set(results.map((r) => String(r.name)));
  if (!cols.has('discount')) {
    await db.prepare('ALTER TABLE payment_links ADD COLUMN discount INTEGER NOT NULL DEFAULT 0').run();
  }
  if (!cols.has('items_json')) {
    await db.prepare("ALTER TABLE payment_links ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]'").run();
  }
  initializedDbs.add(db as unknown as object);
}

function parseOrderItems(raw: unknown): OrderLineItem[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  }
  return list
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const name = String(obj.name || '').trim().slice(0, 120);
      const qty = Math.max(1, Math.min(9999, Math.floor(Number(obj.qty) || 1)));
      const price = Math.max(0, Math.round(Number(obj.price) || 0));
      if (!name) return null;
      return { name, qty, price };
    })
    .filter((v): v is OrderLineItem => v !== null)
    .slice(0, 100);
}

function parseHalftonePresets(raw: unknown): HalftonePreset[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  }
  return list
    .map((p) => sanitizeHalftonePreset(p))
    .filter((p): p is HalftonePreset => p !== null)
    .slice(0, 20);
}

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapWebhookRow(row: Record<string, unknown>): WebhookRule {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    url: String(row.url || ''),
    http_method: String(row.http_method || 'POST'),
    payload_format: (row.payload_format as WebhookRule['payload_format']) || 'sepay',
    auth_type: (row.auth_type as WebhookRule['auth_type']) || 'hmac',
    secret_key: row.secret_key ? String(row.secret_key) : null,
    api_key: row.api_key ? String(row.api_key) : null,
    extra_headers: row.extra_headers ? String(row.extra_headers) : null,
    custom_template: row.custom_template ? String(row.custom_template) : null,
    filter_type: (row.filter_type as WebhookRule['filter_type']) || 'credit',
    filter_banks: parseJsonArray(row.filter_banks),
    filter_account: row.filter_account ? String(row.filter_account) : null,
    code_prefixes: parseJsonArray(row.code_prefixes),
    only_with_code: Boolean(Number(row.only_with_code)),
    min_amount: Number(row.min_amount || 0),
    require_sepay_ack: Boolean(Number(row.require_sepay_ack)),
    is_active: Boolean(Number(row.is_active)),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function mapTransactionRow(row: Record<string, unknown>): TransactionRecord {
  return {
    id: Number(row.id),
    order_id: row.order_id ? String(row.order_id) : null,
    reference_code: row.reference_code ? String(row.reference_code) : null,
    amount: Number(row.amount || 0),
    bank_code: String(row.bank_code || 'OTHER'),
    bank_name: String(row.bank_name || 'Ngân hàng'),
    account_number: row.account_number ? String(row.account_number) : null,
    sender_name: row.sender_name ? String(row.sender_name) : null,
    transaction_type: row.transaction_type === 'debit' ? 'debit' : 'credit',
    transaction_date: String(row.transaction_date || ''),
    description: row.description ? String(row.description) : null,
    balance_after: row.balance_after !== null && row.balance_after !== undefined ? Number(row.balance_after) : null,
    source: String(row.source || 'email'),
    webhook_status: String(row.webhook_status || 'pending'),
    raw_data: row.raw_data ? String(row.raw_data) : null,
    created_at: String(row.created_at || ''),
  };
}

function mapDeliveryRow(row: Record<string, unknown>): WebhookDeliveryRecord {
  return {
    id: Number(row.id),
    transaction_id: row.transaction_id !== null && row.transaction_id !== undefined ? Number(row.transaction_id) : null,
    webhook_id: Number(row.webhook_id),
    webhook_name: String(row.webhook_name || ''),
    url: String(row.url || ''),
    payload_json: String(row.payload_json || '{}'),
    request_headers_json: row.request_headers_json ? String(row.request_headers_json) : null,
    status: (row.status as WebhookDeliveryRecord['status']) || 'pending',
    response_code: row.response_code !== null && row.response_code !== undefined ? Number(row.response_code) : null,
    response_body: row.response_body ? String(row.response_body) : null,
    response_time_ms: row.response_time_ms !== null && row.response_time_ms !== undefined ? Number(row.response_time_ms) : null,
    error_code: row.error_code ? String(row.error_code) : null,
    error_message: row.error_message ? String(row.error_message) : null,
    attempt_number: Number(row.attempt_number || 0),
    next_attempt_at: String(row.next_attempt_at || ''),
    last_attempt_at: row.last_attempt_at ? String(row.last_attempt_at) : null,
    created_at: String(row.created_at || ''),
  };
}

export async function getOrCreateInternalSessionSecret(db: D1Database): Promise<string> {
  await ensureSchema(db);
  const existing = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind('internal_session_secret')
    .first<string>('value');
  if (existing && existing.trim()) return existing.trim();

  const generated = generateRandomSecret('sess_', 32);
  const now = new Date().toISOString();
  await db
    .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('internal_session_secret', generated, now)
    .run();
  const stored = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind('internal_session_secret')
    .first<string>('value');
  return stored?.trim() || generated;
}

export interface RuntimeSecrets {
  adminPassword: string;
  adminPasswordHash: string | null;
  passwordSource: AdminPasswordSource;
  sessionSecret: string;
  adminPasswordGenerated: boolean;
  adminPasswordClaimed: boolean;
}

const VALID_MCP_TOOL_GROUPS = new Set<McpToolGroupId>(['ledger', 'pos_qr', 'studio', 'ops']);
const ADMIN_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmailItems(raw: unknown): { valid: string[]; invalid: string[] } {
  const list = Array.isArray(raw)
    ? raw.map((item) => String(item))
    : typeof raw === 'string'
      ? raw.split(/[\s,;]+/)
      : [];
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const item of list) {
    const clean = item.trim().toLowerCase();
    if (!clean) continue;
    if (!ADMIN_EMAIL_REGEX.test(clean)) {
      invalid.push(clean);
      continue;
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
  }
  return { valid, invalid };
}

async function readOrCreateSetting(db: D1Database, key: string, create: () => string): Promise<string> {
  const existing = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<string>('value');
  if (existing && existing.trim()) return existing.trim();
  const created = create();
  const now = new Date().toISOString();
  await db
    .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(key, created, now)
    .run();
  const stored = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<string>('value');
  return stored?.trim() || created;
}

export async function markGeneratedAdminPasswordClaimed(db: D1Database): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('generated_admin_password_claimed', 'true', new Date().toISOString())
    .run();
}

/** Admin password and session key: env -> custom PBKDF2 hash -> generated once in D1. */
export async function resolveRuntimeSecrets(db: D1Database, env: Env): Promise<RuntimeSecrets> {
  await ensureSchema(db);
  const envAdmin = env.ADMIN_PASSWORD?.trim() || '';
  const envSession = env.SESSION_SECRET?.trim() || '';
  const baseSecret = envSession || (await getOrCreateInternalSessionSecret(db));
  if (envAdmin) {
    const passDigest = await sha256Hex(`admin-pass-bind:${envAdmin}`);
    return {
      adminPassword: envAdmin,
      adminPasswordHash: null,
      passwordSource: 'env',
      sessionSecret: `${baseSecret}:${passDigest}`,
      adminPasswordGenerated: false,
      adminPasswordClaimed: false,
    };
  }

  const customHashRow = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind('admin_password_hash')
    .first<string>('value');
  const customHash = customHashRow?.trim() || '';
  if (customHash) {
    const passDigest = await sha256Hex(`admin-pass-bind:${customHash}`);
    return {
      adminPassword: '__custom_hash__',
      adminPasswordHash: customHash,
      passwordSource: 'custom',
      sessionSecret: `${baseSecret}:${passDigest}`,
      adminPasswordGenerated: false,
      adminPasswordClaimed: true,
    };
  }

  const adminPassword = await readOrCreateSetting(db, 'generated_admin_password', () =>
    generateRandomSecret('pp_', 12),
  );
  const claimedRow = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind('generated_admin_password_claimed')
    .first<string>('value');
  const passDigest = await sha256Hex(`admin-pass-bind:${adminPassword}`);
  return {
    adminPassword,
    adminPasswordHash: null,
    passwordSource: 'generated',
    sessionSecret: `${baseSecret}:${passDigest}`,
    adminPasswordGenerated: true,
    adminPasswordClaimed: claimedRow === 'true',
  };
}

export async function verifyAdminPasswordInput(
  supplied: string,
  secrets: RuntimeSecrets,
): Promise<boolean> {
  if (typeof supplied !== 'string' || !supplied) return false;
  if (secrets.passwordSource === 'custom' && secrets.adminPasswordHash) {
    return verifyPasswordPbkdf2(supplied, secrets.adminPasswordHash);
  }
  if (!secrets.adminPassword || secrets.adminPassword === '__custom_hash__') {
    return false;
  }
  return timingSafeEqualStr(supplied, secrets.adminPassword);
}

export async function updateCustomAdminPassword(
  db: D1Database,
  env: Env,
  newPassword: string,
): Promise<void> {
  await ensureSchema(db);
  if (env.ADMIN_PASSWORD?.trim()) {
    throw new Error('Mật khẩu quản trị đang được khoá bởi biến môi trường ADMIN_PASSWORD');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    throw new Error('Mật khẩu mới phải có độ dài từ 8 đến 128 ký tự');
  }
  const hash = await hashPasswordPbkdf2(newPassword);
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .bind('admin_password_hash', hash, now),
    db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .bind('generated_admin_password_claimed', 'true', now),
    db.prepare('DELETE FROM settings WHERE key = ?').bind('generated_admin_password'),
  ]);
}

export function resolveAllowedAdminEmails(settings: AppSettings, env: Env): string[] {
  const fromSettings = normalizeEmailItems(settings.admin_allowed_emails).valid;
  const fromEnv = normalizeEmailItems(env.ADMIN_ALLOWED_EMAILS || '').valid;
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const email of [...fromSettings, ...fromEnv]) {
    if (!seen.has(email)) {
      seen.add(email);
      merged.push(email);
    }
  }
  return merged;
}

export function resolveGoogleClientId(settings: AppSettings, env: Env): string {
  return settings.google_client_id.trim() || env.GOOGLE_CLIENT_ID?.trim() || '';
}

export async function getSettings(db: D1Database, env: Env): Promise<AppSettings> {
  await ensureSchema(db);
  const { results } = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const r of results) map.set(r.key, r.value);

  const now = new Date().toISOString();
  let apiKey = map.get('ingest_api_key');
  let hmacSecret = map.get('ingest_hmac_secret');

  if (!apiKey) {
    apiKey = env.INGEST_SECRET?.trim() || generateRandomSecret('pp_live_', 16);
    await db
      .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('ingest_api_key', apiKey, now)
      .run();
    const stored = await db.prepare('SELECT value FROM settings WHERE key = ?').bind('ingest_api_key').first<string>('value');
    if (stored) apiKey = stored;
  }

  if (!hmacSecret) {
    hmacSecret = env.INGEST_SECRET?.trim() || generateRandomSecret('whsec_', 16);
    await db
      .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('ingest_hmac_secret', hmacSecret, now)
      .run();
    const stored = await db.prepare('SELECT value FROM settings WHERE key = ?').bind('ingest_hmac_secret').first<string>('value');
    if (stored) hmacSecret = stored;
  }

  const prefixes = map.has('order_prefixes')
    ? parseJsonArray(map.get('order_prefixes'))
    : ['DH', 'HD', 'ORD', 'PAY', 'TT'];

  const allowedSenders = map.has('allowed_email_senders')
    ? parseJsonArray(map.get('allowed_email_senders'))
    : [...DEFAULT_AUTHORIZED_EMAIL_SENDERS];

  let staffToken = map.get('staff_viewer_token');
  if (!staffToken) {
    staffToken = generateRandomSecret('stf_', 16);
    await db
      .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('staff_viewer_token', staffToken, now)
      .run();
    const storedStaff = await db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .bind('staff_viewer_token')
      .first<string>('value');
    if (storedStaff) staffToken = storedStaff;
  }

  const staffAllowedBanks = map.has('staff_allowed_banks')
    ? parseJsonArray(map.get('staff_allowed_banks')).map((s) => s.toUpperCase())
    : [];

  let mcpApiKey = map.get('mcp_api_key');
  if (!mcpApiKey) {
    mcpApiKey = generateRandomSecret('mcp_live_', 16);
    await db
      .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('mcp_api_key', mcpApiKey, now)
      .run();
    const storedMcp = await db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .bind('mcp_api_key')
      .first<string>('value');
    if (storedMcp) mcpApiKey = storedMcp;
  }

  const billPrefix = sanitizeBillPrefix(map.get('bill_prefix'), 'HD');
  const rawBillMode = map.get('bill_seq_mode');
  const billSeqMode: BillSeqMode =
    rawBillMode === 'counter' || rawBillMode === 'random' || rawBillMode === 'date_random'
      ? rawBillMode
      : 'date_random';
  const rawNextSeq = Number(map.get('bill_next_seq') || 1);
  const billNextSeq = Number.isFinite(rawNextSeq) ? Math.max(1, Math.floor(rawNextSeq)) : 1;

  let catalogPresetItems: CatalogItem[] = [];
  if (map.has('catalog_preset_items')) {
    try {
      catalogPresetItems = normalizeCatalogPayload(JSON.parse(map.get('catalog_preset_items') || '[]'));
    } catch {
      catalogPresetItems = [];
    }
  }

  let catalogMapping = DEFAULT_CATALOG_MAPPING;
  if (map.has('catalog_mapping')) {
    try {
      catalogMapping = sanitizeCatalogMapping(JSON.parse(map.get('catalog_mapping') || '{}'));
    } catch {
      catalogMapping = DEFAULT_CATALOG_MAPPING;
    }
  }

  let receiptStyle = DEFAULT_RECEIPT_STYLE;
  if (map.has('receipt_style')) {
    try {
      receiptStyle = sanitizeReceiptStyle(JSON.parse(map.get('receipt_style') || '{}'));
    } catch {
      receiptStyle = DEFAULT_RECEIPT_STYLE;
    }
  }
  const receiptLogo = sanitizeReceiptLogoDataUrl(map.get('receipt_logo'));
  const halftonePresets = map.has('halftone_presets')
    ? parseHalftonePresets(map.get('halftone_presets'))
    : [];
  const mcpDisabledGroups = map.has('mcp_disabled_groups')
    ? Array.from(
        new Set(
          parseJsonArray(map.get('mcp_disabled_groups')).filter((g): g is McpToolGroupId =>
            VALID_MCP_TOOL_GROUPS.has(g as McpToolGroupId),
          ),
        ),
      )
    : [];
  const adminAllowedEmails = map.has('admin_allowed_emails')
    ? normalizeEmailItems(parseJsonArray(map.get('admin_allowed_emails'))).valid
    : [];

  return {
    ingest_api_key: apiKey,
    ingest_hmac_secret: hmacSecret,
    order_prefixes: prefixes.length > 0 ? prefixes : ['DH', billPrefix],
    strict_email_whitelist: map.has('strict_email_whitelist')
      ? map.get('strict_email_whitelist') === 'true'
      : true,
    allowed_email_senders: allowedSenders,
    telegram_bot_token: map.get('telegram_bot_token') || '',
    telegram_chat_id: map.get('telegram_chat_id') || '',
    telegram_enabled: map.get('telegram_enabled') === 'true',
    ai_fallback_enabled: map.has('ai_fallback_enabled')
      ? map.get('ai_fallback_enabled') === 'true'
      : true,
    ai_model: map.get('ai_model')?.trim() || '@cf/meta/llama-3.1-8b-instruct-fp8',
    staff_viewer_enabled: map.get('staff_viewer_enabled') === 'true',
    staff_viewer_token: staffToken,
    staff_allowed_banks: staffAllowedBanks,
    shop_name: map.get('shop_name') ?? '',
    shop_phone: map.get('shop_phone') ?? '',
    shop_address: map.get('shop_address') ?? '',
    receipt_footer: map.get('receipt_footer') ?? 'Cảm ơn Quý khách và hẹn gặp lại!',
    qr_subtitle: map.get('qr_subtitle') ?? 'Quét mã VietQR để thanh toán',
    qr_preset_tags: map.has('qr_preset_tags')
      ? parseJsonArray(map.get('qr_preset_tags'))
      : ['THANH TOAN', 'BAN 01', 'BAN 02', 'MANG VE'],
    bill_prefix: billPrefix,
    bill_seq_mode: billSeqMode,
    bill_next_seq: billNextSeq,
    catalog_api_url: map.get('catalog_api_url') ?? '',
    catalog_api_key: map.get('catalog_api_key') ?? '',
    catalog_mapping: catalogMapping,
    catalog_preset_items: catalogPresetItems,
    receipt_logo: receiptLogo,
    receipt_style: receiptStyle,
    halftone_presets: halftonePresets,
    mcp_enabled: map.has('mcp_enabled') ? map.get('mcp_enabled') === 'true' : true,
    mcp_allow_write: map.has('mcp_allow_write') ? map.get('mcp_allow_write') === 'true' : true,
    mcp_api_key: mcpApiKey,
    mcp_disabled_groups: mcpDisabledGroups,
    google_auth_enabled: map.get('google_auth_enabled') === 'true',
    google_client_id: (map.get('google_client_id') ?? '').trim(),
    admin_allowed_emails: adminAllowedEmails,
    inbound_email_address: map.get('inbound_email_address') ?? '',
    email_backup_forward_to: map.get('email_backup_forward_to') ?? '',
  };
}

export async function updateSettings(
  db: D1Database,
  patch: Partial<AppSettings>,
  env: Env,
): Promise<AppSettings> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const entries: Array<[string, string]> = [];

  if (patch.ingest_api_key !== undefined) {
    if (typeof patch.ingest_api_key !== 'string') {
      throw new Error('Khoá X-Api-Key không hợp lệ');
    }
    const cleanKey = patch.ingest_api_key.trim();
    if (cleanKey.length < 12) {
      throw new Error('Khoá X-Api-Key phải có ít nhất 12 ký tự để đảm bảo an toàn');
    }
    entries.push(['ingest_api_key', cleanKey]);
  }
  if (patch.ingest_hmac_secret !== undefined) {
    if (typeof patch.ingest_hmac_secret !== 'string') {
      throw new Error('Khoá HMAC Secret không hợp lệ');
    }
    const cleanSecret = patch.ingest_hmac_secret.trim();
    if (cleanSecret.length < 12) {
      throw new Error('Khoá HMAC Secret phải có ít nhất 12 ký tự để đảm bảo an toàn');
    }
    entries.push(['ingest_hmac_secret', cleanSecret]);
  }
  if (patch.order_prefixes !== undefined) {
    if (!Array.isArray(patch.order_prefixes)) {
      throw new Error('Danh sách tiền tố mã đơn phải là một mảng');
    }
    const clean = patch.order_prefixes.map((p) => String(p).trim().toUpperCase()).filter(Boolean);
    entries.push(['order_prefixes', JSON.stringify(clean)]);
  }
  if (patch.strict_email_whitelist !== undefined) {
    entries.push(['strict_email_whitelist', patch.strict_email_whitelist ? 'true' : 'false']);
  }
  if (patch.allowed_email_senders !== undefined) {
    if (!Array.isArray(patch.allowed_email_senders)) {
      throw new Error('Danh sách email cho phép phải là một mảng');
    }
    const clean = patch.allowed_email_senders.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
    entries.push(['allowed_email_senders', JSON.stringify(clean)]);
  }
  if (patch.telegram_bot_token !== undefined) {
    if (typeof patch.telegram_bot_token !== 'string') {
      throw new Error('Telegram Bot Token không hợp lệ');
    }
    const cleanToken = patch.telegram_bot_token.trim();
    if (cleanToken && !/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(cleanToken)) {
      throw new Error('Telegram Bot Token không đúng định dạng từ @BotFather');
    }
    entries.push(['telegram_bot_token', cleanToken]);
  }
  if (patch.telegram_chat_id !== undefined) {
    if (typeof patch.telegram_chat_id !== 'string') {
      throw new Error('Telegram Chat ID không hợp lệ');
    }
    entries.push(['telegram_chat_id', patch.telegram_chat_id.trim()]);
  }
  if (patch.telegram_enabled !== undefined) {
    entries.push(['telegram_enabled', patch.telegram_enabled ? 'true' : 'false']);
  }
  if (patch.ai_fallback_enabled !== undefined) {
    entries.push(['ai_fallback_enabled', patch.ai_fallback_enabled ? 'true' : 'false']);
  }
  if (patch.ai_model !== undefined) {
    if (typeof patch.ai_model !== 'string') {
      throw new Error('Tên model Workers AI không hợp lệ');
    }
    const cleanModel = patch.ai_model.trim();
    if (!cleanModel || cleanModel.length > 120 || !/^@(?:cf|hf)\/[a-zA-Z0-9._/-]+$/.test(cleanModel)) {
      throw new Error('Model Workers AI phải bắt đầu bằng @cf/ hoặc @hf/');
    }
    entries.push(['ai_model', cleanModel]);
  }
  if (patch.staff_viewer_enabled !== undefined) {
    entries.push(['staff_viewer_enabled', patch.staff_viewer_enabled ? 'true' : 'false']);
  }
  if (patch.staff_viewer_token !== undefined) {
    if (typeof patch.staff_viewer_token !== 'string' || patch.staff_viewer_token.trim().length < 16) {
      throw new Error('Mã chia sẻ thu ngân phải có ít nhất 16 ký tự');
    }
    entries.push(['staff_viewer_token', patch.staff_viewer_token.trim()]);
  }
  if (patch.staff_allowed_banks !== undefined) {
    if (!Array.isArray(patch.staff_allowed_banks)) {
      throw new Error('Danh sách ngân hàng thu ngân phải là một mảng');
    }
    const cleanBanks = patch.staff_allowed_banks.map((b) => String(b).trim().toUpperCase()).filter(Boolean);
    entries.push(['staff_allowed_banks', JSON.stringify(cleanBanks)]);
  }
  if (patch.shop_name !== undefined) {
    entries.push(['shop_name', String(patch.shop_name).trim().slice(0, 80)]);
  }
  if (patch.shop_phone !== undefined) {
    entries.push(['shop_phone', String(patch.shop_phone).trim().slice(0, 40)]);
  }
  if (patch.shop_address !== undefined) {
    entries.push(['shop_address', String(patch.shop_address).trim().slice(0, 160)]);
  }
  if (patch.receipt_footer !== undefined) {
    entries.push(['receipt_footer', String(patch.receipt_footer).trim().slice(0, 160)]);
  }
  if (patch.qr_subtitle !== undefined) {
    entries.push(['qr_subtitle', String(patch.qr_subtitle).trim().slice(0, 120)]);
  }
  if (patch.qr_preset_tags !== undefined) {
    if (!Array.isArray(patch.qr_preset_tags)) {
      throw new Error('Danh sách mẫu nội dung QR phải là một mảng');
    }
    const cleanTags = Array.from(
      new Set(
        patch.qr_preset_tags
          .map((t) => String(t).trim().toUpperCase().slice(0, 32))
          .filter(Boolean),
      ),
    ).slice(0, 20);
    entries.push(['qr_preset_tags', JSON.stringify(cleanTags)]);
  }
  if (patch.bill_prefix !== undefined) {
    const cleanBillPrefix = sanitizeBillPrefix(patch.bill_prefix, '');
    if (!cleanBillPrefix) {
      throw new Error('Tiền tố số hoá đơn chỉ gồm chữ cái không dấu hoặc số (tối đa 10 ký tự)');
    }
    entries.push(['bill_prefix', cleanBillPrefix]);
    if (patch.order_prefixes === undefined) {
      const current = await getSettings(db, env);
      if (!current.order_prefixes.includes(cleanBillPrefix)) {
        entries.push(['order_prefixes', JSON.stringify([...current.order_prefixes, cleanBillPrefix])]);
      }
    }
  }
  if (patch.bill_seq_mode !== undefined) {
    if (patch.bill_seq_mode !== 'date_random' && patch.bill_seq_mode !== 'counter' && patch.bill_seq_mode !== 'random') {
      throw new Error('Kiểu tạo số hoá đơn không hợp lệ');
    }
    entries.push(['bill_seq_mode', patch.bill_seq_mode]);
  }
  if (patch.bill_next_seq !== undefined) {
    const seq = Math.floor(Number(patch.bill_next_seq));
    if (!Number.isFinite(seq) || seq < 1 || seq > 9_999_999) {
      throw new Error('Số thứ tự hoá đơn tiếp theo phải nằm trong khoảng 1 đến 9.999.999');
    }
    entries.push(['bill_next_seq', String(seq)]);
  }
  if (patch.catalog_api_url !== undefined) {
    const cleanCatalogUrl = String(patch.catalog_api_url || '').trim().slice(0, 500);
    if (cleanCatalogUrl) {
      assertAllowedWebhookUrl(cleanCatalogUrl, env.ALLOW_LOCAL_WEBHOOKS === 'true');
    }
    entries.push(['catalog_api_url', cleanCatalogUrl]);
  }
  if (patch.catalog_api_key !== undefined) {
    entries.push(['catalog_api_key', String(patch.catalog_api_key || '').trim().slice(0, 512)]);
  }
  if (patch.catalog_mapping !== undefined) {
    entries.push(['catalog_mapping', JSON.stringify(sanitizeCatalogMapping(patch.catalog_mapping))]);
  }
  if (patch.catalog_preset_items !== undefined) {
    if (!Array.isArray(patch.catalog_preset_items)) {
      throw new Error('Danh sách món / dịch vụ phải là một mảng');
    }
    const cleanItems = normalizeCatalogPayload(patch.catalog_preset_items).slice(0, 300);
    entries.push(['catalog_preset_items', JSON.stringify(cleanItems)]);
  }
  if (patch.receipt_logo !== undefined) {
    if (typeof patch.receipt_logo !== 'string') {
      throw new Error('Dữ liệu logo hoá đơn không hợp lệ');
    }
    const trimmedLogo = patch.receipt_logo.trim();
    if (!trimmedLogo) {
      entries.push(['receipt_logo', '']);
    } else {
      const cleanLogo = sanitizeReceiptLogoDataUrl(trimmedLogo);
      if (!cleanLogo) {
        throw new Error('Ảnh logo không hợp lệ hoặc vượt quá dung lượng cho phép (tối đa ~100KB PNG/JPG/WebP)');
      }
      entries.push(['receipt_logo', cleanLogo]);
    }
  }
  if (patch.receipt_style !== undefined) {
    const cleanStyle = sanitizeReceiptStyle(patch.receipt_style);
    entries.push(['receipt_style', JSON.stringify(cleanStyle)]);
  }
  if (patch.halftone_presets !== undefined) {
    const cleanPresets = parseHalftonePresets(patch.halftone_presets);
    entries.push(['halftone_presets', JSON.stringify(cleanPresets)]);
  }
  if (patch.mcp_enabled !== undefined) {
    entries.push(['mcp_enabled', patch.mcp_enabled ? 'true' : 'false']);
  }
  if (patch.mcp_allow_write !== undefined) {
    entries.push(['mcp_allow_write', patch.mcp_allow_write ? 'true' : 'false']);
  }
  if (patch.mcp_api_key !== undefined) {
    if (typeof patch.mcp_api_key !== 'string' || patch.mcp_api_key.trim().length < 16) {
      throw new Error('Khoá MCP API Key phải có ít nhất 16 ký tự');
    }
    entries.push(['mcp_api_key', patch.mcp_api_key.trim()]);
  }
  if (patch.mcp_disabled_groups !== undefined) {
    if (!Array.isArray(patch.mcp_disabled_groups)) {
      throw new Error('Danh sách nhóm công cụ MCP bị tắt phải là một mảng');
    }
    const cleanGroups: McpToolGroupId[] = [];
    const seenGroups = new Set<McpToolGroupId>();
    for (const rawGroup of patch.mcp_disabled_groups) {
      const group = String(rawGroup).trim() as McpToolGroupId;
      if (!VALID_MCP_TOOL_GROUPS.has(group)) {
        throw new Error(`Nhóm công cụ MCP không hợp lệ: ${group}`);
      }
      if (!seenGroups.has(group)) {
        seenGroups.add(group);
        cleanGroups.push(group);
      }
    }
    entries.push(['mcp_disabled_groups', JSON.stringify(cleanGroups)]);
  }
  if (patch.google_auth_enabled !== undefined) {
    entries.push(['google_auth_enabled', patch.google_auth_enabled ? 'true' : 'false']);
  }
  if (patch.google_client_id !== undefined) {
    if (typeof patch.google_client_id !== 'string') {
      throw new Error('Google Client ID không hợp lệ');
    }
    const cleanClientId = patch.google_client_id.trim();
    if (cleanClientId && (cleanClientId.length > 256 || /[\s\u0000-\u001f\u007f]/.test(cleanClientId))) {
      throw new Error('Google Client ID không hợp lệ');
    }
    entries.push(['google_client_id', cleanClientId]);
  }
  if (patch.admin_allowed_emails !== undefined) {
    if (!Array.isArray(patch.admin_allowed_emails)) {
      throw new Error('Danh sách email quản trị được phép phải là một mảng');
    }
    const { valid, invalid } = normalizeEmailItems(patch.admin_allowed_emails);
    if (invalid.length > 0) {
      throw new Error(`Email quản trị không hợp lệ: ${invalid[0]}`);
    }
    entries.push(['admin_allowed_emails', JSON.stringify(valid.slice(0, 50))]);
  }
  let nextInboundEmail: string | undefined;
  let nextBackupForward: string | undefined;
  if (patch.inbound_email_address !== undefined) {
    const cleanAddr = String(patch.inbound_email_address).trim().toLowerCase().slice(0, 120);
    if (cleanAddr && !/^(?:\*|[^\s@]+)@[^\s@]+\.[a-z0-9-]{2,}$/i.test(cleanAddr)) {
      throw new Error('Địa chỉ email nhận biến động cố định không hợp lệ');
    }
    nextInboundEmail = cleanAddr;
    entries.push(['inbound_email_address', cleanAddr]);
  }
  if (patch.email_backup_forward_to !== undefined) {
    const cleanFwd = String(patch.email_backup_forward_to).trim().toLowerCase().slice(0, 120);
    if (cleanFwd && !/^[^\s@]+@[^\s@]+\.[a-z0-9-]{2,}$/i.test(cleanFwd)) {
      throw new Error('Địa chỉ email nhận bản sao dự phòng không hợp lệ');
    }
    nextBackupForward = cleanFwd;
    entries.push(['email_backup_forward_to', cleanFwd]);
  }

  if (nextInboundEmail !== undefined || nextBackupForward !== undefined) {
    const currentSettings = await getSettings(db, env);
    const effectiveInbound = (nextInboundEmail ?? currentSettings.inbound_email_address).trim().toLowerCase();
    const effectiveBackup = (nextBackupForward ?? currentSettings.email_backup_forward_to).trim().toLowerCase();
    if (effectiveInbound && effectiveBackup) {
      if (effectiveInbound === effectiveBackup) {
        throw new Error('Email dự phòng không được trùng với địa chỉ nhận biến động cố định (tránh lặp mail)');
      }
      if (effectiveInbound.startsWith('*@')) {
        const catchAllDomain = effectiveInbound.slice(2);
        if (catchAllDomain && effectiveBackup.endsWith(`@${catchAllDomain}`)) {
          throw new Error('Email dự phòng không được thuộc tên miền đang bật Catch-all (tránh lặp mail)');
        }
      }
    }
  }

  if (entries.length > 0) {
    await db.batch(
      entries.map(([k, v]) =>
        db
          .prepare(
            'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          )
          .bind(k, v, now),
      ),
    );
  }

  return getSettings(db, env);
}

export interface TransactionQueryFilters {
  page?: number;
  limit?: number;
  search?: string;
  bank_code?: string;
  type?: string;
  source?: string;
  webhook_status?: string;
  date_from?: string;
  date_to?: string;
}

function vnDateStartUtcIso(ymd: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd.trim())) return null;
  const d = new Date(`${ymd.trim()}T00:00:00.000+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function vnDateEndUtcIso(ymd: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd.trim())) return null;
  const d = new Date(`${ymd.trim()}T23:59:59.999+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function buildTransactionWhere(filters: TransactionQueryFilters): { whereSql: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.bank_code) {
    clauses.push('bank_code = ?');
    params.push(filters.bank_code.toUpperCase());
  }
  if (filters.type === 'credit' || filters.type === 'debit') {
    clauses.push('transaction_type = ?');
    params.push(filters.type);
  }
  if (filters.source) {
    clauses.push('source = ?');
    params.push(filters.source);
  }
  if (filters.webhook_status) {
    clauses.push('webhook_status = ?');
    params.push(filters.webhook_status);
  }
  if (filters.date_from) {
    const startIso = vnDateStartUtcIso(filters.date_from) || `${filters.date_from}T00:00:00.000Z`;
    clauses.push('transaction_date >= ?');
    params.push(startIso);
  }
  if (filters.date_to) {
    const endIso = vnDateEndUtcIso(filters.date_to) || `${filters.date_to}T23:59:59.999Z`;
    clauses.push('transaction_date <= ?');
    params.push(endIso);
  }
  if (filters.search?.trim()) {
    const like = `%${filters.search.trim()}%`;
    clauses.push('(order_id LIKE ? OR description LIKE ? OR account_number LIKE ? OR reference_code LIKE ? OR sender_name LIKE ?)');
    params.push(like, like, like, like, like);
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

export async function listTransactions(
  db: D1Database,
  filters: TransactionQueryFilters,
): Promise<{ data: TransactionRecord[]; total: number; page: number; limit: number }> {
  await ensureSchema(db);
  const page = Math.max(1, Number(filters.page || 1));
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 30)));
  const offset = (page - 1) * limit;
  const { whereSql, params } = buildTransactionWhere(filters);

  const countRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM transactions ${whereSql}`)
    .bind(...params)
    .first<{ cnt: number }>();

  const { results } = await db
    .prepare(`SELECT * FROM transactions ${whereSql} ORDER BY transaction_date DESC, id DESC LIMIT ? OFFSET ?`)
    .bind(...params, limit, offset)
    .all<Record<string, unknown>>();

  return {
    data: results.map(mapTransactionRow),
    total: Number(countRow?.cnt || 0),
    page,
    limit,
  };
}

export async function getTransactionDetail(db: D1Database, id: number): Promise<TransactionRecord | null> {
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!row) return null;
  const tx = mapTransactionRow(row);
  const { results } = await db
    .prepare('SELECT * FROM webhook_deliveries WHERE transaction_id = ? ORDER BY id DESC')
    .bind(id)
    .all<Record<string, unknown>>();
  tx.deliveries = results.map(mapDeliveryRow);
  return tx;
}

export async function exportTransactionsCsv(db: D1Database, filters: TransactionQueryFilters): Promise<string> {
  await ensureSchema(db);
  const { whereSql, params } = buildTransactionWhere(filters);
  const { results } = await db
    .prepare(`SELECT * FROM transactions ${whereSql} ORDER BY transaction_date DESC, id DESC LIMIT 5000`)
    .bind(...params)
    .all<Record<string, unknown>>();

  const escapeCsv = (val: unknown) => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    let str = String(val);
    // Neutralize spreadsheet formula execution (=, +, -, @, leading whitespace/tab/CR/LF) when opened in Excel / Calc
    if (/^[\t\r\n ]*[=+\-@]/.test(str) || /^[\t\r\n]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };

  const headers = [
    'ID',
    'Thời gian',
    'Ngân hàng',
    'Số tài khoản',
    'Loại',
    'Số tiền (VND)',
    'Mã đơn',
    'Mã tham chiếu',
    'Người gửi',
    'Nội dung',
    'Nguồn',
    'Trạng thái Webhook',
  ];

  const lines = [headers.join(',')];
  for (const r of results) {
    const tx = mapTransactionRow(r);
    lines.push(
      [
        tx.id,
        tx.transaction_date,
        tx.bank_code,
        tx.account_number || '',
        tx.transaction_type,
        tx.amount,
        tx.order_id || '',
        tx.reference_code || '',
        tx.sender_name || '',
        tx.description || '',
        tx.source,
        tx.webhook_status,
      ]
        .map(escapeCsv)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

function getVietnamDateString(date: Date): string {
  const vn = new Date(date.getTime() + 7 * 3600 * 1000);
  return vn.toISOString().slice(0, 10);
}

export async function getDashboardSummary(db: D1Database): Promise<DashboardSummary> {
  await ensureSchema(db);
  const now = new Date();
  const todayVn = getVietnamDateString(now);
  const sevenDaysAgo = new Date(now.getTime() - 6 * 24 * 3600 * 1000);
  const sevenDaysYmd = getVietnamDateString(sevenDaysAgo);
  const sevenDaysStartIso = vnDateStartUtcIso(sevenDaysYmd) || `${sevenDaysYmd}T00:00:00.000Z`;

  const [totalRow, activeWhRow, recentRows, weekRows, confirmationRows, savedAccounts, txAccRows] = await Promise.all([
    db
      .prepare(
        `SELECT
          COUNT(*) AS total_count,
          SUM(CASE WHEN webhook_status = 'success' THEN 1 ELSE 0 END) AS wh_ok,
          SUM(CASE WHEN webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END) AS wh_fail
         FROM transactions`,
      )
      .first<Record<string, unknown>>(),
    db.prepare('SELECT COUNT(*) AS cnt FROM webhooks WHERE is_active = 1').first<{ cnt: number }>(),
    db.prepare('SELECT * FROM transactions ORDER BY transaction_date DESC, id DESC LIMIT 10').all<Record<string, unknown>>(),
    db
      .prepare('SELECT amount, transaction_type, transaction_date FROM transactions WHERE transaction_date >= ?')
      .bind(sevenDaysStartIso)
      .all<{ amount: number; transaction_type: string; transaction_date: string }>(),
    db
      .prepare("SELECT * FROM inbound_events WHERE status = 'forward_confirmation' ORDER BY id DESC LIMIT 5")
      .all<InboundEventRecord>(),
    listBankAccounts(db),
    db
      .prepare(
        'SELECT bank_code, bank_name, account_number, balance_after, transaction_date, transaction_type, amount FROM transactions ORDER BY transaction_date DESC, id DESC LIMIT 400',
      )
      .all<{
        bank_code: string;
        bank_name: string;
        account_number: string | null;
        balance_after: number | null;
        transaction_date: string;
        transaction_type: string;
        amount: number;
      }>(),
  ]);

  const seriesMap = new Map<string, { date: string; credit: number; debit: number; count: number }>();
  for (let i = 6; i >= 0; i--) {
    const d = getVietnamDateString(new Date(now.getTime() - i * 24 * 3600 * 1000));
    seriesMap.set(d, { date: d, credit: 0, debit: 0, count: 0 });
  }

  let todayCredit = 0;
  let todayDebit = 0;
  let todayCount = 0;

  for (const r of weekRows.results) {
    const parsedDate = new Date(r.transaction_date);
    const dayStr = Number.isNaN(parsedDate.getTime())
      ? String(r.transaction_date).slice(0, 10)
      : getVietnamDateString(parsedDate);
    const bucket = seriesMap.get(dayStr);
    const amt = Number(r.amount || 0);
    if (bucket) {
      if (r.transaction_type === 'debit') bucket.debit += amt;
      else bucket.credit += amt;
      bucket.count += 1;
    }
    if (dayStr === todayVn) {
      if (r.transaction_type === 'debit') todayDebit += amt;
      else todayCredit += amt;
      todayCount += 1;
    }
  }

  const accSummaryMap = new Map<string, AccountBalanceSummary>();
  for (const acc of savedAccounts) {
    const key = `${acc.bank_code.toUpperCase()}::${acc.account_number.trim()}`;
    accSummaryMap.set(key, {
      bank_code: acc.bank_code,
      bank_name: acc.bank_name,
      account_number: acc.account_number,
      account_holder: acc.account_holder,
      latest_balance: null,
      today_credit: 0,
      today_debit: 0,
      today_count: 0,
      last_tx_at: null,
    });
  }

  for (const r of txAccRows.results) {
    const code = String(r.bank_code || 'OTHER').toUpperCase();
    const rawAcc = (r.account_number || '').trim();
    const maskedSuffix = rawAcc.match(/^[xX*]+(\d{4,})$/)?.[1];

    let targetKey: string | undefined;
    if (rawAcc) {
      const exactKey = `${code}::${rawAcc}`;
      if (accSummaryMap.has(exactKey)) {
        targetKey = exactKey;
      } else if (maskedSuffix) {
        for (const [k, item] of accSummaryMap.entries()) {
          if (item.bank_code.toUpperCase() === code && item.account_number.endsWith(maskedSuffix)) {
            targetKey = k;
            break;
          }
        }
      }
    }

    if (!targetKey) {
      targetKey = `${code}::${rawAcc || 'DEFAULT'}`;
      if (!accSummaryMap.has(targetKey)) {
        accSummaryMap.set(targetKey, {
          bank_code: code,
          bank_name: r.bank_name || code,
          account_number: rawAcc || 'Chưa rõ STK',
          account_holder: null,
          latest_balance: null,
          today_credit: 0,
          today_debit: 0,
          today_count: 0,
          last_tx_at: null,
        });
      }
    }

    const entry = accSummaryMap.get(targetKey)!;
    if (entry.last_tx_at === null) {
      entry.last_tx_at = r.transaction_date;
    }
    if (entry.latest_balance === null && r.balance_after !== null && r.balance_after !== undefined) {
      entry.latest_balance = Number(r.balance_after);
    }

    const parsedDate = new Date(r.transaction_date);
    const dayStr = Number.isNaN(parsedDate.getTime())
      ? String(r.transaction_date).slice(0, 10)
      : getVietnamDateString(parsedDate);
    if (dayStr === todayVn) {
      const amt = Number(r.amount || 0);
      if (r.transaction_type === 'debit') entry.today_debit += amt;
      else entry.today_credit += amt;
      entry.today_count += 1;
    }
  }

  const whOk = Number(totalRow?.wh_ok || 0);
  const whFail = Number(totalRow?.wh_fail || 0);
  const whDenom = whOk + whFail;
  const successRate = whDenom > 0 ? Math.round((whOk / whDenom) * 100) : 100;

  return {
    today_credit: todayCredit,
    today_debit: todayDebit,
    today_count: todayCount,
    total_count: Number(totalRow?.total_count || 0),
    webhook_success_count: whOk,
    webhook_failed_count: whFail,
    webhook_success_rate: successRate,
    active_webhooks_count: Number(activeWhRow?.cnt || 0),
    daily_series: Array.from(seriesMap.values()),
    pending_confirmations: confirmationRows.results,
    recent_transactions: recentRows.results.map(mapTransactionRow),
    account_summaries: Array.from(accSummaryMap.values()),
  };
}

export async function listWebhooks(db: D1Database, onlyActive = false): Promise<WebhookRule[]> {
  await ensureSchema(db);
  const sql = onlyActive
    ? 'SELECT * FROM webhooks WHERE is_active = 1 ORDER BY id ASC'
    : 'SELECT * FROM webhooks ORDER BY id DESC';
  const { results } = await db.prepare(sql).all<Record<string, unknown>>();
  return results.map(mapWebhookRow);
}

export async function getWebhookById(db: D1Database, id: number): Promise<WebhookRule | null> {
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM webhooks WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return row ? mapWebhookRow(row) : null;
}

const VALID_PAYLOAD_FORMATS = new Set(['sepay', 'standard', 'custom']);
const VALID_AUTH_TYPES = new Set(['hmac', 'api_key', 'bearer', 'none']);
const VALID_FILTER_TYPES = new Set(['credit', 'debit', 'both']);

function sanitizeStringArray(val: unknown, fieldName: string): string[] {
  if (val === undefined || val === null) return [];
  if (!Array.isArray(val)) throw new Error(`Trường ${fieldName} phải là một mảng chuỗi`);
  return val.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
}

export async function createWebhook(db: D1Database, input: Partial<WebhookRule>): Promise<WebhookRule> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const payloadFormat = input.payload_format || 'sepay';
  const authType = input.auth_type || 'hmac';
  const filterType = input.filter_type || 'credit';
  if (!VALID_PAYLOAD_FORMATS.has(payloadFormat)) throw new Error('Định dạng payload_format không hợp lệ');
  if (!VALID_AUTH_TYPES.has(authType)) throw new Error('Loại xác thực auth_type không hợp lệ');
  if (!VALID_FILTER_TYPES.has(filterType)) throw new Error('Loại lọc filter_type không hợp lệ');
  const filterBanks = sanitizeStringArray(input.filter_banks, 'filter_banks');
  const codePrefixes = sanitizeStringArray(input.code_prefixes, 'code_prefixes');
  const rawMinAmt = Number(input.min_amount || 0);
  const minAmount = Number.isFinite(rawMinAmt) ? Math.max(0, rawMinAmt) : 0;

  const res = await db
    .prepare(
      `INSERT INTO webhooks (
        name, url, http_method, payload_format, auth_type, secret_key, api_key,
        extra_headers, custom_template, filter_type, filter_banks, filter_account,
        code_prefixes, only_with_code, min_amount, require_sepay_ack, is_active,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      String(input.name || 'Webhook').trim(),
      String(input.url || '').trim(),
      String(input.http_method || 'POST').toUpperCase(),
      payloadFormat,
      authType,
      input.secret_key ?? null,
      input.api_key ?? null,
      input.extra_headers ?? null,
      input.custom_template ?? null,
      filterType,
      JSON.stringify(filterBanks),
      typeof input.filter_account === 'string' ? input.filter_account.trim() || null : null,
      JSON.stringify(codePrefixes),
      input.only_with_code ? 1 : 0,
      minAmount,
      input.require_sepay_ack ? 1 : 0,
      input.is_active === undefined ? 1 : input.is_active ? 1 : 0,
      now,
      now,
    )
    .run();
  const created = await getWebhookById(db, Number(res.meta.last_row_id));
  if (!created) throw new Error('Không thể tạo webhook');
  return created;
}

export async function updateWebhook(
  db: D1Database,
  id: number,
  patch: Partial<WebhookRule>,
): Promise<WebhookRule | null> {
  const existing = await getWebhookById(db, id);
  if (!existing) return null;
  const merged = { ...existing, ...patch };
  if (!VALID_PAYLOAD_FORMATS.has(merged.payload_format)) throw new Error('Định dạng payload_format không hợp lệ');
  if (!VALID_AUTH_TYPES.has(merged.auth_type)) throw new Error('Loại xác thực auth_type không hợp lệ');
  if (!VALID_FILTER_TYPES.has(merged.filter_type)) throw new Error('Loại lọc filter_type không hợp lệ');
  const filterBanks = sanitizeStringArray(merged.filter_banks, 'filter_banks');
  const codePrefixes = sanitizeStringArray(merged.code_prefixes, 'code_prefixes');
  const rawMinAmt = Number(merged.min_amount || 0);
  const minAmount = Number.isFinite(rawMinAmt) ? Math.max(0, rawMinAmt) : 0;
  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE webhooks SET
        name = ?, url = ?, http_method = ?, payload_format = ?, auth_type = ?,
        secret_key = ?, api_key = ?, extra_headers = ?, custom_template = ?,
        filter_type = ?, filter_banks = ?, filter_account = ?, code_prefixes = ?,
        only_with_code = ?, min_amount = ?, require_sepay_ack = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      String(merged.name).trim(),
      String(merged.url).trim(),
      String(merged.http_method || 'POST').toUpperCase(),
      merged.payload_format,
      merged.auth_type,
      merged.secret_key ?? null,
      merged.api_key ?? null,
      merged.extra_headers ?? null,
      merged.custom_template ?? null,
      merged.filter_type,
      JSON.stringify(filterBanks),
      typeof merged.filter_account === 'string' ? merged.filter_account.trim() || null : null,
      JSON.stringify(codePrefixes),
      merged.only_with_code ? 1 : 0,
      minAmount,
      merged.require_sepay_ack ? 1 : 0,
      merged.is_active ? 1 : 0,
      now,
      id,
    )
    .run();

  return getWebhookById(db, id);
}

export async function listDeliveries(
  db: D1Database,
  limit = 50,
  status?: string,
): Promise<WebhookDeliveryRecord[]> {
  await ensureSchema(db);
  const capped = Math.min(200, Math.max(1, limit));
  if (status) {
    const { results } = await db
      .prepare('SELECT * FROM webhook_deliveries WHERE status = ? ORDER BY id DESC LIMIT ?')
      .bind(status, capped)
      .all<Record<string, unknown>>();
    return results.map(mapDeliveryRow);
  }
  const { results } = await db
    .prepare('SELECT * FROM webhook_deliveries ORDER BY id DESC LIMIT ?')
    .bind(capped)
    .all<Record<string, unknown>>();
  return results.map(mapDeliveryRow);
}

function mapInboundRow(row: Record<string, unknown>, includePayload: boolean): InboundEventRecord {
  const payload = row.payload_json == null || row.payload_json === '' ? null : String(row.payload_json);
  const hasBodyFlag = row.has_body == null ? null : Number(row.has_body) === 1;
  return {
    id: Number(row.id),
    channel: String(row.channel || ''),
    external_event_id: String(row.external_event_id || ''),
    status: String(row.status || ''),
    sender: row.sender == null ? null : String(row.sender),
    recipient: row.recipient == null ? null : String(row.recipient),
    subject: row.subject == null ? null : String(row.subject),
    preview: row.preview == null ? null : String(row.preview),
    payload_json: includePayload ? payload : null,
    has_body: hasBodyFlag ?? Boolean(payload && payload.length > 2),
    error_message: row.error_message == null ? null : String(row.error_message),
    transaction_id: row.transaction_id == null ? null : Number(row.transaction_id),
    received_at: String(row.received_at || ''),
    processed_at: row.processed_at == null ? null : String(row.processed_at),
  };
}

export async function listInboundEvents(
  db: D1Database,
  filters: { channel?: string; status?: string; limit?: number; includePayload?: boolean } = {},
): Promise<InboundEventRecord[]> {
  await ensureSchema(db);
  const includePayload = filters.includePayload !== false;
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filters.channel) {
    clauses.push('channel = ?');
    params.push(filters.channel);
  }
  if (filters.status) {
    clauses.push('status = ?');
    params.push(filters.status);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 50)));
  const columns = includePayload
    ? '*'
    : `id, channel, external_event_id, status, sender, recipient, subject, preview, error_message, transaction_id, received_at, processed_at,
       CASE WHEN payload_json IS NOT NULL AND length(payload_json) > 2 THEN 1 ELSE 0 END AS has_body`;
  const { results } = await db
    .prepare(`SELECT ${columns} FROM inbound_events ${whereSql} ORDER BY id DESC LIMIT ?`)
    .bind(...params, limit)
    .all<Record<string, unknown>>();
  return results.map((row) => mapInboundRow(row, includePayload));
}

export async function getInboundEvent(db: D1Database, id: number): Promise<InboundEventRecord | null> {
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM inbound_events WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return row ? mapInboundRow(row, true) : null;
}

export async function listBankAccounts(db: D1Database): Promise<BankAccountRecord[]> {
  await ensureSchema(db);
  const { results } = await db
    .prepare('SELECT * FROM bank_accounts ORDER BY is_default DESC, id ASC')
    .all<Record<string, unknown>>();
  return results.map((r) => ({
    id: Number(r.id),
    bank_code: String(r.bank_code),
    bank_bin: String(r.bank_bin),
    bank_name: String(r.bank_name),
    account_number: String(r.account_number),
    account_holder: String(r.account_holder),
    default_prefix: String(r.default_prefix || 'DH'),
    is_default: Boolean(Number(r.is_default)),
    created_at: String(r.created_at || ''),
  }));
}

export function mapPaymentLinkRow(row: Record<string, unknown>): PaymentLinkRecord {
  return {
    id: Number(row.id),
    slug: String(row.slug || ''),
    order_code: String(row.order_code || ''),
    title: String(row.title || ''),
    customer_name: row.customer_name ? String(row.customer_name) : null,
    expected_amount: Number(row.expected_amount || 0),
    paid_amount: Number(row.paid_amount || 0),
    discount: Math.max(0, Number(row.discount || 0)),
    items: parseOrderItems(row.items_json),
    status: (row.status as PaymentLinkStatus) || 'pending',
    bank_code: String(row.bank_code || ''),
    bank_bin: String(row.bank_bin || ''),
    bank_name: String(row.bank_name || ''),
    account_number: String(row.account_number || ''),
    account_holder: String(row.account_holder || ''),
    matched_tx_id: row.matched_tx_id !== null && row.matched_tx_id !== undefined ? Number(row.matched_tx_id) : null,
    expires_at: row.expires_at ? String(row.expires_at) : null,
    paid_at: row.paid_at ? String(row.paid_at) : null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

async function expireOverduePaymentLinks(db: D1Database): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      "UPDATE payment_links SET status = 'expired', updated_at = ? WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at < ?",
    )
    .bind(nowIso, nowIso)
    .run();
}

export async function createPaymentLink(
  db: D1Database,
  input: {
    title: string;
    order_code?: string;
    customer_name?: string | null;
    expected_amount?: number;
    discount?: number;
    items?: OrderLineItem[];
    bank_code: string;
    account_number: string;
    account_holder: string;
    expires_in_minutes?: number | null;
  },
): Promise<PaymentLinkRecord> {
  await ensureSchema(db);
  const bank = findBank(input.bank_code);
  if (!bank) throw new Error('Ngân hàng không hợp lệ');
  const accNum = input.account_number.trim();
  const accHolder = input.account_holder.trim().toUpperCase();
  if (!accNum || !accHolder) {
    throw new Error('Vui lòng nhập đầy đủ số tài khoản và tên chủ tài khoản');
  }

  const rawCode = (input.order_code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const orderCode = rawCode || `PAY${Math.floor(100000 + Math.random() * 900000)}`;
  const slug = generateRandomSecret('', 7)
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 12)
    .toLowerCase();
  const cleanItems = parseOrderItems(input.items || []);
  const discount = Math.max(0, Math.round(Number(input.discount || 0)));
  const itemsSubtotal = cleanItems.reduce((sum, it) => sum + it.qty * it.price, 0);
  const derivedAmount =
    input.expected_amount !== undefined && Number(input.expected_amount) > 0
      ? Math.round(Number(input.expected_amount))
      : Math.max(0, itemsSubtotal - discount);
  const expectedAmount = Math.max(0, derivedAmount);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresMinutes = Number(input.expires_in_minutes || 0);
  const expiresAt =
    Number.isFinite(expiresMinutes) && expiresMinutes > 0
      ? new Date(now.getTime() + expiresMinutes * 60 * 1000).toISOString()
      : null;

  try {
    const res = await db
      .prepare(
        `INSERT INTO payment_links (
          slug, order_code, title, customer_name, expected_amount, paid_amount, discount, items_json, status,
          bank_code, bank_bin, bank_name, account_number, account_holder,
          expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        slug,
        orderCode,
        input.title.trim() || `Thanh toán ${orderCode}`,
        input.customer_name?.trim() || null,
        expectedAmount,
        discount,
        JSON.stringify(cleanItems),
        bank.code,
        bank.bin,
        bank.shortName,
        accNum,
        accHolder,
        expiresAt,
        nowIso,
        nowIso,
      )
      .run();
    const row = await db
      .prepare('SELECT * FROM payment_links WHERE id = ?')
      .bind(Number(res.meta.last_row_id))
      .first<Record<string, unknown>>();
    if (!row) throw new Error('Không thể tạo link thanh toán');
    return mapPaymentLinkRow(row);
  } catch (err) {
    if (err instanceof Error && /unique/i.test(err.message)) {
      throw new Error(`Mã đơn ${orderCode} đã tồn tại. Vui lòng chọn mã khác.`);
    }
    throw err;
  }
}

export async function listPaymentLinks(
  db: D1Database,
  filters: { status?: string; limit?: number } = {},
): Promise<PaymentLinkRecord[]> {
  await ensureSchema(db);
  await expireOverduePaymentLinks(db);
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 60)));
  if (filters.status) {
    const { results } = await db
      .prepare('SELECT * FROM payment_links WHERE status = ? ORDER BY id DESC LIMIT ?')
      .bind(filters.status, limit)
      .all<Record<string, unknown>>();
    return results.map(mapPaymentLinkRow);
  }
  const { results } = await db
    .prepare('SELECT * FROM payment_links ORDER BY id DESC LIMIT ?')
    .bind(limit)
    .all<Record<string, unknown>>();
  return results.map(mapPaymentLinkRow);
}

export async function getPublicPaymentLinkBySlug(
  db: D1Database,
  slug: string,
  appTitle: string,
  settings?: AppSettings,
): Promise<PublicPaymentCheckout | null> {
  await ensureSchema(db);
  await expireOverduePaymentLinks(db);
  const row = await db
    .prepare('SELECT * FROM payment_links WHERE slug = ?')
    .bind(slug.trim().toLowerCase())
    .first<Record<string, unknown>>();
  if (!row) return null;
  const link = mapPaymentLinkRow(row);
  const remaining =
    link.expected_amount > 0 ? Math.max(0, link.expected_amount - link.paid_amount) : 0;
  return {
    slug: link.slug,
    order_code: link.order_code,
    title: link.title,
    customer_name: link.customer_name,
    expected_amount: link.expected_amount,
    paid_amount: link.paid_amount,
    remaining_amount: remaining,
    discount: link.discount,
    items: link.items,
    status: link.status,
    bank_code: link.bank_code,
    bank_bin: link.bank_bin,
    bank_name: link.bank_name,
    account_number: link.account_number,
    account_holder: link.account_holder,
    expires_at: link.expires_at,
    paid_at: link.paid_at,
    app_title: appTitle,
    ...(settings
      ? {
          shop_phone: settings.shop_phone,
          shop_address: settings.shop_address,
          receipt_footer: settings.receipt_footer,
          receipt_logo: settings.receipt_logo,
          receipt_style: settings.receipt_style,
        }
      : {}),
  };
}

export async function cancelPaymentLink(db: D1Database, id: number): Promise<PaymentLinkRecord | null> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  await db
    .prepare("UPDATE payment_links SET status = 'cancelled', updated_at = ? WHERE id = ? AND status IN ('pending', 'underpaid', 'expired')")
    .bind(nowIso, id)
    .run();
  const row = await db.prepare('SELECT * FROM payment_links WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return row ? mapPaymentLinkRow(row) : null;
}

export async function reconcilePaymentLinkForTransaction(
  db: D1Database,
  tx: TransactionRecord,
): Promise<PaymentLinkRecord | null> {
  if (tx.transaction_type !== 'credit' || tx.amount <= 0) return null;
  await ensureSchema(db);

  let matchedRow: Record<string, unknown> | null = null;
  if (tx.order_id?.trim()) {
    matchedRow = await db
      .prepare(
        "SELECT * FROM payment_links WHERE UPPER(order_code) = UPPER(?) AND status IN ('pending', 'underpaid', 'expired') LIMIT 1",
      )
      .bind(tx.order_id.trim())
      .first<Record<string, unknown>>();
  }

  if (!matchedRow && tx.description?.trim()) {
    const { results } = await db
      .prepare("SELECT * FROM payment_links WHERE status IN ('pending', 'underpaid', 'expired') ORDER BY id DESC LIMIT 100")
      .all<Record<string, unknown>>();
    for (const candidate of results) {
      const code = String(candidate.order_code || '').trim();
      if (!code) continue;
      const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(tx.description)) {
        matchedRow = candidate;
        break;
      }
    }
  }

  if (!matchedRow) return null;
  const linkId = Number(matchedRow.id);
  const roundedAmount = Math.round(tx.amount);
  const nowIso = new Date().toISOString();

  const upd = await db
    .prepare(
      `UPDATE payment_links
       SET paid_amount = paid_amount + ?,
           status = CASE
             WHEN expected_amount <= 0 THEN 'paid'
             WHEN paid_amount + ? < expected_amount THEN 'underpaid'
             WHEN paid_amount + ? > expected_amount THEN 'overpaid'
             ELSE 'paid'
           END,
           matched_tx_id = ?,
           paid_at = CASE
             WHEN expected_amount <= 0 OR paid_amount + ? >= expected_amount THEN COALESCE(paid_at, ?)
             ELSE paid_at
           END,
           updated_at = ?
       WHERE id = ? AND status IN ('pending', 'underpaid', 'expired')`,
    )
    .bind(roundedAmount, roundedAmount, roundedAmount, tx.id, roundedAmount, nowIso, nowIso, linkId)
    .run();

  if (Number(upd.meta.changes || 0) === 0) {
    return null;
  }

  const updated = await db
    .prepare('SELECT * FROM payment_links WHERE id = ?')
    .bind(linkId)
    .first<Record<string, unknown>>();
  return updated ? mapPaymentLinkRow(updated) : null;
}

export async function listSepayApiTransactions(
  db: D1Database,
  params: {
    account_number?: string;
    transaction_date_min?: string;
    transaction_date_max?: string;
    since_id?: number;
    limit?: number;
    reference_number?: string;
    amount_in?: number;
    amount_out?: number;
  },
): Promise<TransactionRecord[]> {
  await ensureSchema(db);
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  if (params.account_number?.trim()) {
    const acc = params.account_number.trim();
    clauses.push('(account_number = ? OR account_number LIKE ?)');
    bindings.push(acc, `%${acc.slice(-6)}`);
  }
  if (params.since_id && Number.isFinite(params.since_id)) {
    clauses.push('id > ?');
    bindings.push(Math.floor(params.since_id));
  }
  if (params.reference_number?.trim()) {
    clauses.push('reference_code = ?');
    bindings.push(params.reference_number.trim());
  }
  if (params.amount_in !== undefined && Number.isFinite(params.amount_in) && params.amount_in > 0) {
    clauses.push("transaction_type = 'credit' AND amount = ?");
    bindings.push(Math.round(params.amount_in));
  }
  if (params.amount_out !== undefined && Number.isFinite(params.amount_out) && params.amount_out > 0) {
    clauses.push("transaction_type = 'debit' AND amount = ?");
    bindings.push(Math.round(params.amount_out));
  }
  if (params.transaction_date_min?.trim()) {
    const dMin = new Date(params.transaction_date_min.trim().replace(' ', 'T') + (params.transaction_date_min.includes('T') || params.transaction_date_min.includes('+') ? '' : '+07:00'));
    if (!Number.isNaN(dMin.getTime())) {
      clauses.push('transaction_date >= ?');
      bindings.push(dMin.toISOString());
    }
  }
  if (params.transaction_date_max?.trim()) {
    const dMax = new Date(params.transaction_date_max.trim().replace(' ', 'T') + (params.transaction_date_max.includes('T') || params.transaction_date_max.includes('+') ? '' : '+07:00'));
    if (!Number.isNaN(dMax.getTime())) {
      clauses.push('transaction_date <= ?');
      bindings.push(dMax.toISOString());
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, Number(params.limit || 50)));
  const { results } = await db
    .prepare(`SELECT * FROM transactions ${whereSql} ORDER BY id DESC LIMIT ?`)
    .bind(...bindings, limit)
    .all<Record<string, unknown>>();
  return results.map(mapTransactionRow);
}

export async function listStaffCreditTransactions(
  db: D1Database,
  allowedBanks: string[],
  limit = 40,
): Promise<TransactionRecord[]> {
  await ensureSchema(db);
  const capped = Math.min(100, Math.max(1, limit));
  const normalizedBanks = allowedBanks.map((b) => b.trim().toUpperCase()).filter(Boolean);
  let sql = "SELECT * FROM transactions WHERE transaction_type = 'credit'";
  const bindings: unknown[] = [];

  if (normalizedBanks.length > 0) {
    sql += ` AND UPPER(bank_code) IN (${normalizedBanks.map(() => '?').join(', ')})`;
    bindings.push(...normalizedBanks);
  }
  sql += ' ORDER BY transaction_date DESC, id DESC LIMIT ?';
  bindings.push(capped);

  const { results } = await db
    .prepare(sql)
    .bind(...bindings)
    .all<Record<string, unknown>>();
  return results.map((r) => ({
    ...mapTransactionRow(r),
    balance_after: null,
    raw_data: null,
  }));
}

export interface McpOauthSessionRow {
  id: number;
  client_id: string;
  client_name: string;
  scope: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
}

export async function listMcpOauthSessions(db: D1Database): Promise<McpOauthSessionRow[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT id, client_id, client_name, scope, created_at, expires_at, last_used_at
       FROM mcp_oauth_tokens
       WHERE revoked_at IS NULL AND expires_at > ?
       ORDER BY id DESC`,
    )
    .bind(nowIso)
    .all<Record<string, unknown>>();
  return results.map((r) => ({
    id: Number(r.id),
    client_id: String(r.client_id || ''),
    client_name: String(r.client_name || ''),
    scope: String(r.scope || 'mcp:read'),
    created_at: String(r.created_at || ''),
    expires_at: String(r.expires_at || ''),
    last_used_at: r.last_used_at ? String(r.last_used_at) : null,
  }));
}

export async function revokeMcpOauthSession(db: D1Database, id: number): Promise<boolean> {
  await ensureSchema(db);
  if (!Number.isInteger(id) || id <= 0) return false;
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare('UPDATE mcp_oauth_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .bind(nowIso, id)
    .run();
  return Number(res.meta.changes || 0) > 0;
}

function mapAdminSessionRow(
  row: Record<string, unknown>,
  currentSessionId?: string | null,
): AdminSessionRecord {
  const sessionId = String(row.session_id || '');
  const rawMethod = String(row.auth_method || 'password');
  const authMethod: AdminAuthMethod =
    rawMethod === 'google' || rawMethod === 'cf_access' ? rawMethod : 'password';
  return {
    id: Number(row.id),
    session_id: sessionId,
    auth_method: authMethod,
    user_email: row.user_email ? String(row.user_email) : null,
    ip_address: row.ip_address ? String(row.ip_address) : null,
    user_agent: row.user_agent ? String(row.user_agent) : null,
    created_at: String(row.created_at || ''),
    last_used_at: String(row.last_used_at || ''),
    expires_at: String(row.expires_at || ''),
    is_current: Boolean(currentSessionId && sessionId === currentSessionId),
  };
}

export async function createAdminSessionRecord(
  db: D1Database,
  input: {
    sessionId: string;
    rawToken: string;
    authMethod: AdminAuthMethod;
    userEmail?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    ttlSeconds?: number;
    expiresAt?: string;
  },
): Promise<AdminSessionRecord> {
  await ensureSchema(db);
  const sessionId = input.sessionId.trim();
  if (!sessionId || !input.rawToken) {
    throw new Error('sessionId và rawToken không được rỗng');
  }
  const tokenHash = await sha256Hex(input.rawToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const ttl = input.ttlSeconds ?? 7 * 24 * 3600;
  const expiresAt = input.expiresAt ?? new Date(now.getTime() + ttl * 1000).toISOString();
  const userEmail = input.userEmail ? input.userEmail.trim().toLowerCase().slice(0, 160) : null;
  const ipAddress = input.ipAddress ? input.ipAddress.trim().slice(0, 128) : null;
  const userAgent = input.userAgent ? input.userAgent.trim().slice(0, 512) : null;

  const res = await db
    .prepare(
      `INSERT INTO admin_sessions (
        session_id, session_token_hash, auth_method, user_email, ip_address, user_agent,
        created_at, last_used_at, expires_at, revoked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    .bind(
      sessionId,
      tokenHash,
      input.authMethod,
      userEmail,
      ipAddress,
      userAgent,
      nowIso,
      nowIso,
      expiresAt,
    )
    .run();

  return {
    id: Number(res.meta.last_row_id || 0),
    session_id: sessionId,
    auth_method: input.authMethod,
    user_email: userEmail,
    ip_address: ipAddress,
    user_agent: userAgent,
    created_at: nowIso,
    last_used_at: nowIso,
    expires_at: expiresAt,
    is_current: true,
  };
}

export async function validateTrackedAdminSession(
  db: D1Database,
  sessionId: string,
  rawToken: string,
): Promise<boolean> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId || !rawToken) return false;
  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();
  const row = await db
    .prepare(
      `SELECT id FROM admin_sessions
       WHERE session_id = ? AND session_token_hash = ? AND revoked_at IS NULL AND expires_at > ?
       LIMIT 1`,
    )
    .bind(cleanId, tokenHash, nowIso)
    .first<{ id: number }>();
  return Boolean(row);
}

export async function touchAdminSession(db: D1Database, sessionId: string): Promise<void> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId) return;
  await db
    .prepare('UPDATE admin_sessions SET last_used_at = ? WHERE session_id = ? AND revoked_at IS NULL')
    .bind(new Date().toISOString(), cleanId)
    .run();
}

export async function listActiveAdminSessions(
  db: D1Database,
  currentSessionId?: string | null,
): Promise<AdminSessionRecord[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT id, session_id, auth_method, user_email, ip_address, user_agent, created_at, last_used_at, expires_at
       FROM admin_sessions
       WHERE revoked_at IS NULL AND expires_at > ?
       ORDER BY last_used_at DESC, id DESC`,
    )
    .bind(nowIso)
    .all<Record<string, unknown>>();
  return results.map((row) => mapAdminSessionRow(row, currentSessionId));
}

export async function revokeAdminSessionById(db: D1Database, id: number): Promise<boolean> {
  await ensureSchema(db);
  if (!Number.isInteger(id) || id <= 0) return false;
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .bind(nowIso, id)
    .run();
  return Number(res.meta.changes || 0) > 0;
}

export async function revokeAdminSessionBySessionId(db: D1Database, sessionId: string): Promise<boolean> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId) return false;
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE session_id = ? AND revoked_at IS NULL')
    .bind(nowIso, cleanId)
    .run();
  return Number(res.meta.changes || 0) > 0;
}

export async function revokeOtherAdminSessions(
  db: D1Database,
  keepSessionId?: string | null,
): Promise<number> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const keep = (keepSessionId || '').trim();
  const res = keep
    ? await db
        .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND session_id != ?')
        .bind(nowIso, keep)
        .run()
    : await db
        .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL')
        .bind(nowIso)
        .run();
  return Number(res.meta.changes || 0);
}

const VALID_OAUTH_CLIENT_AUTH_METHODS = new Set<McpOauthClientRecord['token_endpoint_auth_method']>([
  'none',
  'client_secret_post',
  'client_secret_basic',
]);

function normalizeManualOauthRedirectUri(rawUri: string): string {
  const trimmed = String(rawUri || '').trim();
  if (!trimmed || trimmed.length > 512 || trimmed.includes('#') || /[\s\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error('redirect_uri không hợp lệ');
  }
  if (trimmed === 'https://chatgpt.com/aip/*' || trimmed === 'https://chat.openai.com/aip/*') {
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('redirect_uri không đúng định dạng URL');
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error('redirect_uri không được chứa thông tin đăng nhập hoặc fragment');
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  if (parsed.protocol === 'https:') {
    assertAllowedWebhookUrl(trimmed, false);
    return parsed.toString();
  }
  if (parsed.protocol === 'http:' && isLoopback) {
    return parsed.toString();
  }
  throw new Error('redirect_uri chỉ hỗ trợ https:// công khai hoặc http://127.0.0.1 / http://localhost');
}

export async function listMcpOauthClients(db: D1Database): Promise<McpOauthClientRecord[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT
         c.client_id,
         c.client_name,
         c.redirect_uris_json,
         c.token_endpoint_auth_method,
         c.created_at,
         COUNT(t.id) AS active_tokens,
         MAX(t.last_used_at) AS last_used_at
       FROM mcp_oauth_clients c
       LEFT JOIN mcp_oauth_tokens t
         ON t.client_id = c.client_id AND t.revoked_at IS NULL AND t.expires_at > ?
       GROUP BY c.client_id, c.client_name, c.redirect_uris_json, c.token_endpoint_auth_method, c.created_at
       ORDER BY c.created_at DESC`,
    )
    .bind(nowIso)
    .all<Record<string, unknown>>();

  return results.map((r) => {
    const rawMethod = String(r.token_endpoint_auth_method || 'none');
    const authMethod: McpOauthClientRecord['token_endpoint_auth_method'] = VALID_OAUTH_CLIENT_AUTH_METHODS.has(
      rawMethod as McpOauthClientRecord['token_endpoint_auth_method'],
    )
      ? (rawMethod as McpOauthClientRecord['token_endpoint_auth_method'])
      : 'none';
    return {
      client_id: String(r.client_id || ''),
      client_name: String(r.client_name || ''),
      redirect_uris: parseJsonArray(r.redirect_uris_json),
      token_endpoint_auth_method: authMethod,
      active_tokens: Number(r.active_tokens || 0),
      last_used_at: r.last_used_at ? String(r.last_used_at) : null,
      created_at: String(r.created_at || ''),
    };
  });
}

export async function createManualMcpOauthClient(
  db: D1Database,
  input: {
    client_name: string;
    redirect_uris: string[];
    token_endpoint_auth_method?: McpOauthClientRecord['token_endpoint_auth_method'];
  },
): Promise<{ client: McpOauthClientRecord; clientSecret?: string }> {
  await ensureSchema(db);
  const clientName = String(input.client_name || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, 100);
  if (!clientName) {
    throw new Error('Tên OAuth Client không được để trống');
  }
  if (!Array.isArray(input.redirect_uris) || input.redirect_uris.length === 0 || input.redirect_uris.length > 20) {
    throw new Error('Danh sách redirect_uris phải có từ 1 đến 20 đường dẫn hợp lệ');
  }
  const cleanUris = Array.from(new Set(input.redirect_uris.map(normalizeManualOauthRedirectUri)));
  const authMethod = input.token_endpoint_auth_method ?? 'none';
  if (!VALID_OAUTH_CLIENT_AUTH_METHODS.has(authMethod)) {
    throw new Error('token_endpoint_auth_method không hợp lệ');
  }

  const clientId = generateRandomSecret('mcp_cli_', 12);
  const clientSecret = authMethod === 'none' ? undefined : generateRandomSecret('mcp_sec_', 24);
  const clientSecretHash = clientSecret ? await sha256Hex(clientSecret) : null;
  const createdAt = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO mcp_oauth_clients (
        client_id, client_secret_hash, client_name, redirect_uris_json, token_endpoint_auth_method, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(clientId, clientSecretHash, clientName, JSON.stringify(cleanUris), authMethod, createdAt)
    .run();

  return {
    client: {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: cleanUris,
      token_endpoint_auth_method: authMethod,
      active_tokens: 0,
      last_used_at: null,
      created_at: createdAt,
    },
    ...(clientSecret ? { clientSecret } : {}),
  };
}

export async function deleteMcpOauthClient(db: D1Database, clientId: string): Promise<boolean> {
  await ensureSchema(db);
  const cleanId = (clientId || '').trim();
  if (!cleanId) return false;
  const nowIso = new Date().toISOString();
  const [delClient] = await db.batch([
    db.prepare('DELETE FROM mcp_oauth_clients WHERE client_id = ?').bind(cleanId),
    db
      .prepare('UPDATE mcp_oauth_tokens SET revoked_at = ? WHERE client_id = ? AND revoked_at IS NULL')
      .bind(nowIso, cleanId),
    db.prepare('DELETE FROM mcp_oauth_codes WHERE client_id = ?').bind(cleanId),
  ]);
  return Number(delClient.meta.changes || 0) > 0;
}

export { mapDeliveryRow, mapTransactionRow, mapWebhookRow };
