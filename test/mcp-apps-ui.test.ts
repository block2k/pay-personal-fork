import { describe, expect, it, beforeEach } from 'vitest';
import { MCP_APP_MIME, MCP_WIDGET_URIS } from '../src/shared/mcp-widgets';
import { sha256Hex } from '../src/worker/crypto';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { createMemoryD1 } from './helpers/d1-sqlite';

async function loginAndGetCookie(env: Env): Promise<string> {
  const res = await worker.fetch(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
    }),
    env,
  );
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/pp_session=([^;]+)/);
  if (!match) throw new Error('Missing pp_session cookie');
  return `pp_session=${match[1]}`;
}

async function callMcp(env: Env, bearer: string, payload: unknown) {
  return worker.fetch(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify(payload),
    }),
    env,
  );
}

describe('Pay Personal MCP Apps UI Widgets & OAuth Token Enforcement', () => {
  let env: Env;
  let sessionCookie: string;
  let mcpKey: string;

  beforeEach(async () => {
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'test-admin-password-2026',
      SESSION_SECRET: 'test-session-secret-2026',
      INGEST_SECRET: 'pp_live_test_ingest_key',
      ALLOW_LOCAL_WEBHOOKS: 'false',
      APP_TITLE: 'Pay Personal Shop',
    };
    sessionCookie = await loginAndGetCookie(env);
    const settingsRes = await worker.fetch(
      new Request('http://localhost/api/settings', {
        headers: { Cookie: sessionCookie },
      }),
      env,
    );
    const settingsData = ((await settingsRes.json()) as { data: { mcp_api_key: string } }).data;
    mcpKey = settingsData.mcp_api_key;
  });

  it('returns RFC 9728 WWW-Authenticate on 401 and self-contained <=512-char instructions on initialize', async () => {
    const unauth = await worker.fetch(
      new Request('https://pay.example.com/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      }),
      env,
    );
    expect(unauth.status).toBe(401);
    const wwwAuth = unauth.headers.get('www-authenticate') || '';
    expect(wwwAuth).toContain('Bearer ');
    expect(wwwAuth).toContain('resource_metadata="https://pay.example.com/.well-known/oauth-protected-resource"');
    expect(wwwAuth).toContain('scope="mcp:read mcp:write"');
    expect(unauth.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate');

    const initRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'codex-test', version: '1.0.0' },
      },
    });
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      result: { instructions: string; protocolVersion: string };
    };
    const lead = initJson.result.instructions.slice(0, 512);
    expect(initJson.result.instructions.length).toBeLessThanOrEqual(480);
    expect(lead).toContain('VND');
    expect(lead).toContain('bank_accounts');
    expect(lead).toContain('Read:');
    expect(lead).toContain('Write');
  });

  it('maps _meta.ui.resourceUri, openai/outputTemplate, and Antigravity entrypoints in tools/list', async () => {
    const listRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    });
    expect(listRes.status).toBe(200);
    const tools = ((await listRes.json()) as {
      result: { tools: Array<{ name: string; _meta?: Record<string, unknown> }> };
    }).result.tools;
    const byName = new Map(tools.map((t) => [t.name, t]));

    for (const toolName of ['generate_vietqr', 'create_payment_link', 'check_order_payment']) {
      const meta = byName.get(toolName)?._meta as Record<string, unknown>;
      expect(meta?.ui).toEqual({ resourceUri: MCP_WIDGET_URIS.qrCheckout, visibility: ['model', 'app'] });
      expect(meta?.['openai/outputTemplate']).toBe(MCP_WIDGET_URIS.qrCheckout);
    }

    const dashMeta = byName.get('get_dashboard_summary')?._meta as Record<string, unknown>;
    expect(dashMeta?.ui).toEqual({ resourceUri: MCP_WIDGET_URIS.dashboard, visibility: ['model', 'app'] });
    expect(dashMeta?.['openai/outputTemplate']).toBe(MCP_WIDGET_URIS.dashboard);
    expect(dashMeta?.['com.google.antigravity/ui']).toEqual({
      entrypoints: [
        { type: 'aux_pane', title: 'Pay Personal — Dòng tiền' },
        { type: 'global', title: 'Pay Personal — Dòng tiền' },
      ],
    });

    expect((byName.get('list_transactions')?._meta as Record<string, unknown>)?.['openai/outputTemplate']).toBe(
      MCP_WIDGET_URIS.dashboard,
    );

    const studioMeta = byName.get('get_shop_settings')?._meta as Record<string, unknown>;
    expect(studioMeta?.ui).toEqual({ resourceUri: MCP_WIDGET_URIS.shopStudio, visibility: ['model', 'app'] });
    expect(studioMeta?.['openai/outputTemplate']).toBe(MCP_WIDGET_URIS.shopStudio);
    expect(studioMeta?.['com.google.antigravity/ui']).toEqual({
      entrypoints: [{ type: 'aux_pane', title: 'Pay Personal — Mẫu hoá đơn' }],
    });

    for (const toolName of ['configure_receipt_style', 'update_shop_settings']) {
      const meta = byName.get(toolName)?._meta as Record<string, unknown>;
      expect(meta?.ui).toEqual({ resourceUri: MCP_WIDGET_URIS.shopStudio, visibility: ['model', 'app'] });
      expect(meta?.['openai/outputTemplate']).toBe(MCP_WIDGET_URIS.shopStudio);
    }
  });

  it('serves all 3 self-contained ui:// widgets in resources/list & resources/read with strict CSP compatibility', async () => {
    const resList = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/list',
    });
    expect(resList.status).toBe(200);
    const resources = ((await resList.json()) as {
      result: { resources: Array<{ uri: string; mimeType: string; _meta?: Record<string, unknown> }> };
    }).result.resources;

    for (const uri of Object.values(MCP_WIDGET_URIS)) {
      const entry = resources.find((r) => r.uri === uri);
      expect(entry).toBeDefined();
      expect(entry?.mimeType).toBe(MCP_APP_MIME);
      expect(entry?._meta).toEqual({ ui: { prefersBorder: false } });

      const readRes = await callMcp(env, mcpKey, {
        jsonrpc: '2.0',
        id: 5,
        method: 'resources/read',
        params: { uri },
      });
      expect(readRes.status).toBe(200);
      const readJson = (await readRes.json()) as {
        result: { contents: Array<{ uri: string; mimeType: string; text: string; _meta?: unknown }> };
      };
      const item = readJson.result.contents[0];
      expect(item.uri).toBe(uri);
      expect(item.mimeType).toBe(MCP_APP_MIME);
      expect(item._meta).toEqual({ ui: { prefersBorder: false } });

      const html = item.text;
      expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
      expect(html).toContain('ui/initialize');
      expect(html).toContain('ui/notifications/initialized');
      expect(html).toContain('ui/notifications/tool-result');
      expect(html).toContain('ui/notifications/host-context-changed');
      expect(html).toContain('ui/notifications/size-changed');
      expect(html).toContain('window.openai');
      // Must be self-contained under default-src 'none' (no external script/font/stylesheet links)
      expect(html).not.toMatch(/<(?:script|link|img)[^>]+(?:src|href)=["']https?:/i);
      expect(html).not.toContain('backdrop-filter');
    }
  });

  it('includes data:image/png;base64 qr_png_data_url in generate_vietqr and create_payment_link', async () => {
    await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'upsert_bank_account',
        arguments: {
          bank_code: 'TPB',
          account_number: '69238686888',
          account_holder: 'PHAM THANH NAM',
          is_default: true,
        },
      },
    });

    const qrRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'generate_vietqr',
        arguments: { amount: 150000, content: 'WIDGET01', template: 'standee' },
      },
    });
    const qrData = ((await qrRes.json()) as {
      result: { structuredContent: { qr_png_data_url: string; template: string } };
    }).result.structuredContent;
    expect(qrData.template).toBe('standee');
    expect(qrData.qr_png_data_url.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true);

    const linkRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'create_payment_link',
        arguments: { title: 'Đơn test widget', expected_amount: 95000, order_code: 'WIDGET02' },
      },
    });
    const linkData = ((await linkRes.json()) as {
      result: { structuredContent: { qr_png_data_url: string; checkout_url: string } };
    }).result.structuredContent;
    expect(linkData.checkout_url).toContain('/pay/');
    expect(linkData.qr_png_data_url.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true);
  });

  it('verifies mcp_oa_... Bearer tokens and enforces mcp:read vs mcp:write scopes', async () => {
    await env.DB.exec(`
      CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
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
      );
    `);

    const now = Date.now();
    const futureIso = new Date(now + 3600_000).toISOString();
    const pastIso = new Date(now - 60_000).toISOString();

    const readToken = 'mcp_oa_read_only_test_token_001';
    const writeToken = 'mcp_oa_read_write_test_token_002';
    const revokedToken = 'mcp_oa_revoked_test_token_003';
    const expiredToken = 'mcp_oa_expired_test_token_004';

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO mcp_oauth_tokens (access_token_hash, client_id, client_name, scope, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(await sha256Hex(readToken), 'dcr_1', 'ChatGPT ReadOnly', 'mcp:read', futureIso, new Date().toISOString()),
      env.DB.prepare(
        `INSERT INTO mcp_oauth_tokens (access_token_hash, client_id, client_name, scope, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(
        await sha256Hex(writeToken),
        'dcr_2',
        'ChatGPT Full',
        'mcp:read mcp:write',
        futureIso,
        new Date().toISOString(),
      ),
      env.DB.prepare(
        `INSERT INTO mcp_oauth_tokens (access_token_hash, client_id, client_name, scope, expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        await sha256Hex(revokedToken),
        'dcr_3',
        'Revoked',
        'mcp:read mcp:write',
        futureIso,
        new Date().toISOString(),
        new Date().toISOString(),
      ),
      env.DB.prepare(
        `INSERT INTO mcp_oauth_tokens (access_token_hash, client_id, client_name, scope, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(await sha256Hex(expiredToken), 'dcr_4', 'Expired', 'mcp:read', pastIso, new Date().toISOString()),
    ]);

    // 1. Read-only OAuth token -> get_shop_settings succeeds with can_write: false
    const roSettingsRes = await callMcp(env, readToken, {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'get_shop_settings', arguments: {} },
    });
    expect(roSettingsRes.status).toBe(200);
    const roSettings = ((await roSettingsRes.json()) as {
      result: { structuredContent: { can_write: boolean; mcp_allow_write: boolean } };
    }).result.structuredContent;
    expect(roSettings.mcp_allow_write).toBe(true);
    expect(roSettings.can_write).toBe(false);

    // 2. Read-only OAuth token -> write tool rejected with mcp:read scope message
    const roWriteRes = await callMcp(env, readToken, {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'configure_receipt_style', arguments: { template: 'dark_vip' } },
    });
    const roWriteJson = (await roWriteRes.json()) as {
      result: { isError: boolean; structuredContent: { error: string } };
    };
    expect(roWriteJson.result.isError).toBe(true);
    expect(roWriteJson.result.structuredContent.error).toContain('mcp:read');

    // 3. Read+Write OAuth token -> get_shop_settings reports can_write: true and write succeeds
    const rwSettingsRes = await callMcp(env, writeToken, {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'get_shop_settings', arguments: {} },
    });
    expect(
      ((await rwSettingsRes.json()) as { result: { structuredContent: { can_write: boolean } } }).result
        .structuredContent.can_write,
    ).toBe(true);

    const rwWriteRes = await callMcp(env, writeToken, {
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'configure_receipt_style', arguments: { template: 'ticket_stub' } },
    });
    expect(
      ((await rwWriteRes.json()) as { result: { isError?: boolean; structuredContent: { receipt_style: { template: string } } } })
        .result.structuredContent.receipt_style.template,
    ).toBe('ticket_stub');

    // 4. Revoked and expired tokens -> 401 with WWW-Authenticate
    for (const badToken of [revokedToken, expiredToken]) {
      const badRes = await callMcp(env, badToken, { jsonrpc: '2.0', id: 14, method: 'ping' });
      expect(badRes.status).toBe(401);
      expect(badRes.headers.get('www-authenticate')).toContain('resource_metadata=');
    }
  });

  it('serves static MCP widget preview shells via /api/mcp/widget-preview with isolated iframe CSP', async () => {
    const okRes = await worker.fetch(
      new Request(
        `http://localhost/api/mcp/widget-preview?uri=${encodeURIComponent(MCP_WIDGET_URIS.qrCheckout)}`,
      ),
      env,
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('content-type')).toContain('text/html');
    expect(okRes.headers.get('x-frame-options')).toBeNull();
    const csp = okRes.headers.get('content-security-policy') || '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'self'");
    const html = await okRes.text();
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('ui/initialize');

    const badRes = await worker.fetch(
      new Request('http://localhost/api/mcp/widget-preview?uri=ui://pay-personal/unknown.html'),
      env,
    );
    expect(badRes.status).toBe(404);

    // Parent Worker response CSP keeps script-src 'self' while allowing frame-src 'self' for /api/mcp/widget-preview
    const healthRes = await worker.fetch(new Request('http://localhost/api/health'), env);
    expect(healthRes.status).toBe(200);
    const parentCsp = healthRes.headers.get('content-security-policy') || '';
    expect(parentCsp).toContain("script-src 'self'");
    expect(parentCsp).toContain("frame-src 'self' https://challenges.cloudflare.com");
  });
});
