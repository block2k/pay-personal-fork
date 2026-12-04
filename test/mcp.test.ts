import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/env';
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

async function getSettingsJson(env: Env, sessionCookie: string) {
  const res = await worker.fetch(
    new Request('http://localhost/api/settings', {
      headers: { Cookie: sessionCookie },
    }),
    env,
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: Record<string, unknown> }).data;
}

async function callMcp(
  env: Env,
  mcpKey: string,
  payload: unknown,
  path = '/mcp',
  extraHeaders?: Record<string, string>,
) {
  return worker.fetch(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${mcpKey}`,
        ...(extraHeaders || {}),
      },
      body: JSON.stringify(payload),
    }),
    env,
  );
}

describe('Pay Personal Streamable HTTP MCP Server (/mcp)', () => {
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
    const settings = await getSettingsJson(env, sessionCookie);
    mcpKey = String(settings.mcp_api_key || '');
    expect(mcpKey.startsWith('mcp_live_')).toBe(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces MCP authentication, mcp_enabled switch, CORS preflight, and GET discovery', async () => {
    // 1. Missing/invalid key -> 401
    const unauth = await worker.fetch(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      env,
    );
    expect(unauth.status).toBe(401);

    // Cross-origin cookie CSRF must NOT bypass API key auth
    const crossOriginCookie = await worker.fetch(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
          Cookie: sessionCookie,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      env,
    );
    expect(crossOriginCookie.status).toBe(401);

    // 2. OPTIONS CORS preflight
    const preflight = await worker.fetch(
      new Request('http://localhost/mcp', { method: 'OPTIONS' }),
      env,
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

    // 3. GET metadata & GET SSE 405
    const getInfo = await worker.fetch(new Request('http://localhost/mcp'), env);
    expect(getInfo.status).toBe(200);
    const infoJson = (await getInfo.json()) as { tools_count: number };
    expect(infoJson.tools_count).toBe(21);

    const getSse = await worker.fetch(
      new Request('http://localhost/mcp', { headers: { Accept: 'text/event-stream' } }),
      env,
    );
    expect(getSse.status).toBe(405);

    // 4. Disable MCP -> Bearer key receives 403
    await worker.fetch(
      new Request('http://localhost/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({ mcp_enabled: false }),
      }),
      env,
    );
    const disabledRes = await callMcp(env, mcpKey, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(disabledRes.status).toBe(403);

    // 5. Rotate key -> old key fails with 401, new key works once re-enabled
    const rotateRes = await worker.fetch(
      new Request('http://localhost/api/settings/rotate-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({ target: 'mcp_key' }),
      }),
      env,
    );
    const newKey = ((await rotateRes.json()) as { data: { mcp_api_key: string } }).data.mcp_api_key;
    expect(newKey).not.toBe(mcpKey);

    await worker.fetch(
      new Request('http://localhost/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({ mcp_enabled: true }),
      }),
      env,
    );

    const oldKeyRes = await callMcp(env, mcpKey, { jsonrpc: '2.0', id: 3, method: 'ping' });
    expect(oldKeyRes.status).toBe(401);

    const newKeyRes = await callMcp(env, newKey, { jsonrpc: '2.0', id: 4, method: 'ping' });
    expect(newKeyRes.status).toBe(200);
  });

  it('completes initialize handshake, lists tools/resources/prompts, and handles batch JSON-RPC', async () => {
    const initRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'vitest-client', version: '1.0.0' },
      },
    });
    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get('mcp-session-id');
    expect(sessionId).toBeTruthy();
    const initJson = (await initRes.json()) as {
      result: { protocolVersion: string; serverInfo: { name: string } };
    };
    expect(initJson.result.protocolVersion).toBe('2025-03-26');
    expect(initJson.result.serverInfo.name).toBe('pay-personal-mcp');

    // Notification returns 202 empty
    const notifRes = await callMcp(
      env,
      mcpKey,
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      '/mcp',
      { 'Mcp-Session-Id': sessionId! },
    );
    expect(notifRes.status).toBe(202);

    // Batch request: tools/list + resources/list + prompts/list
    const batchRes = await callMcp(env, mcpKey, [
      { jsonrpc: '2.0', id: 't', method: 'tools/list' },
      { jsonrpc: '2.0', id: 'r', method: 'resources/list' },
      { jsonrpc: '2.0', id: 'p', method: 'prompts/list' },
    ]);
    expect(batchRes.status).toBe(200);
    const batchJson = (await batchRes.json()) as Array<{ id: string; result: Record<string, unknown[]> }>;
    expect(batchJson).toHaveLength(3);
    expect(batchJson[0].result.tools).toHaveLength(21);
    expect(batchJson[1].result.resources).toHaveLength(7);
    expect(batchJson[2].result.prompts).toHaveLength(4);

    const promptRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 'pg',
      method: 'prompts/get',
      params: { name: 'kiem-tra-don-hang', arguments: { order_code: 'DH999' } },
    });
    expect(promptRes.status).toBe(200);
    const promptJson = (await promptRes.json()) as {
      result: { messages: Array<{ content: { text: string } }> };
    };
    expect(promptJson.result.messages[0].content.text).toContain('DH999');
  });

  it('executes full AI payment workflow and redacts all secrets cleanly', async () => {
    // 1. Configure default bank account via MCP
    const upsertRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'upsert_bank_account',
        arguments: {
          bank_code: 'TPB',
          account_number: '69238686888',
          account_holder: 'PHAM THANH NAM',
          default_prefix: 'DH',
          is_default: true,
        },
      },
    });
    expect(upsertRes.status).toBe(200);

    // 2. Update shop settings via MCP
    const shopRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'update_shop_settings',
        arguments: { shop_name: 'Nam Tech AI Shop' },
      },
    });
    const shopJson = (await shopRes.json()) as {
      result: { structuredContent: Record<string, unknown> };
    };
    expect(shopJson.result.structuredContent.shop_name).toBe('Nam Tech AI Shop');
    // Ensure sensitive keys are NOT exposed
    expect(shopJson.result.structuredContent.ingest_api_key).toBeUndefined();
    expect(shopJson.result.structuredContent.mcp_api_key).toBeUndefined();

    // Read resource pay://settings/public -> also redacted
    const readRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 12,
      method: 'resources/read',
      params: { uri: 'pay://settings/public' },
    });
    const readJson = (await readRes.json()) as { result: { contents: Array<{ text: string }> } };
    expect(readJson.result.contents[0].text).not.toContain('pp_live_');
    expect(readJson.result.contents[0].text).not.toContain('mcp_live_');

    // 3. Generate VietQR without specifying bank (auto-uses default TPB account)
    const qrRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: {
        name: 'generate_vietqr',
        arguments: { amount: 200000, content: 'AIMCP01' },
      },
    });
    const qrPayload = ((await qrRes.json()) as {
      result: { structuredContent: { bank_code: string; account_number: string; emv_payload: string } };
    }).result.structuredContent;
    expect(qrPayload.bank_code).toBe('TPB');
    expect(qrPayload.account_number).toBe('69238686888');
    expect(qrPayload.emv_payload.startsWith('000201')).toBe(true);

    // 4. Create Payment Link (auto-uses default TPB account)
    const linkRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: {
        name: 'create_payment_link',
        arguments: {
          title: 'Gói dịch vụ AI MCP',
          order_code: 'AIMCP01',
          expected_amount: 200000,
          customer_name: 'Anh Bảo',
        },
      },
    });
    const linkJson = ((await linkRes.json()) as {
      result: { structuredContent: { payment_link: { bank_code: string; order_code: string }; checkout_url: string } };
    }).result.structuredContent;
    expect(linkJson.payment_link.bank_code).toBe('TPB');
    expect(linkJson.checkout_url).toContain('/pay/');

    // 5. Check order payment before transfer -> unpaid
    const checkBefore = ((await (
      await callMcp(env, mcpKey, {
        jsonrpc: '2.0',
        id: 15,
        method: 'tools/call',
        params: { name: 'check_order_payment', arguments: { order_code: 'AIMCP01' } },
      })
    ).json()) as { result: { structuredContent: { paid: boolean; status: string; remaining_amount: number } } }).result
      .structuredContent;
    expect(checkBefore.paid).toBe(false);
    expect(checkBefore.status).toBe('unpaid');
    expect(checkBefore.remaining_amount).toBe(200000);

    // 6. Record transaction via MCP -> reconciles Payment Link
    const recRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/call',
      params: {
        name: 'record_manual_transaction',
        arguments: {
          amount: 200000,
          order_code: 'AIMCP01',
          sender_name: 'ANH BAO',
          description: 'AIMCP01 chuyen khoan qua ngan hang',
        },
      },
    });
    const recJson = (await recRes.json()) as { result: { structuredContent: { status: string } } };
    expect(recJson.result.structuredContent.status).toBe('processed');

    // 7. Check order payment after transfer -> paid!
    const checkAfter = ((await (
      await callMcp(env, mcpKey, {
        jsonrpc: '2.0',
        id: 17,
        method: 'tools/call',
        params: { name: 'check_order_payment', arguments: { order_code: 'AIMCP01' } },
      })
    ).json()) as { result: { structuredContent: { paid: boolean; status: string; total_received: number; remaining_amount: number } } }).result
      .structuredContent;
    expect(checkAfter.paid).toBe(true);
    expect(checkAfter.status).toBe('paid');
    expect(checkAfter.total_received).toBe(200000);
    expect(checkAfter.remaining_amount).toBe(0);
  });

  it('enforces read-only mode (mcp_allow_write=false) and webhook SSRF/secret redaction', async () => {
    // Create a webhook with secret first while write is enabled
    await worker.fetch(
      new Request('http://localhost/api/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({
          name: 'Secret Webhook',
          url: 'https://example.com/hook',
          auth_type: 'hmac',
          secret_key: 'super-secret-value-123',
        }),
      }),
      env,
    );

    // Switch MCP to Read-Only mode
    await worker.fetch(
      new Request('http://localhost/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({ mcp_allow_write: false }),
      }),
      env,
    );

    // Write tool blocked
    const blocked = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: {
        name: 'create_payment_link',
        arguments: { title: 'Blocked', expected_amount: 50000 },
      },
    });
    const blockedJson = (await blocked.json()) as { result: { isError: boolean } };
    expect(blockedJson.result.isError).toBe(true);

    // Read tool still works & redacts webhook secrets
    const listWh = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 22,
      method: 'tools/call',
      params: { name: 'list_webhooks_and_deliveries', arguments: {} },
    });
    const whJson = (await listWh.json()) as {
      result: { structuredContent: { webhooks: Array<{ secret_key: string | null }> } };
    };
    expect(whJson.result.structuredContent.webhooks[0].secret_key).toBe('***');

    // Catalog write tools also blocked when mcp_allow_write = false
    const blockedCat = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 23,
      method: 'tools/call',
      params: {
        name: 'configure_catalog_api',
        arguments: { sample_json: [{ ten: 'Cà phê', gia: 25000 }] },
      },
    });
    expect(((await blockedCat.json()) as { result: { isError: boolean } }).result.isError).toBe(true);
  });

  it('supports MCP catalog inspection, JSON mapping configuration, preset management, resource, and prompt', async () => {
    // Store catalog_api_key so we verify get_product_catalog NEVER leaks it
    await worker.fetch(
      new Request('http://localhost/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({
          catalog_api_key: 'super-secret-catalog-key',
        }),
      }),
      env,
    );

    // 1. configure_catalog_api: inspect raw Shopify-like sample JSON & save custom mapping
    const configRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 30,
      method: 'tools/call',
      params: {
        name: 'configure_catalog_api',
        arguments: {
          sample_json: {
            danh_sach: [
              { id: 'A1', ten_sp: 'Trà sữa Ô Long', variants: [{ price: 38, sku: 'OL01' }] },
            ],
          },
          mapping: {
            preset: 'custom',
            items_path: 'danh_sach',
            name_path: 'ten_sp',
            price_path: 'variants.0.price',
            sku_path: 'variants.0.sku',
            price_multiplier: 1000,
          },
          save: true,
        },
      },
    });
    const configData = ((await configRes.json()) as {
      result: {
        structuredContent: {
          saved: boolean;
          has_catalog_api_key: boolean;
          count: number;
          detected_array_paths: string[];
          sample_keys: string[];
          mapped_preview: Array<{ name: string; price: number; sku?: string }>;
          catalog_mapping: { items_path: string; price_multiplier: number };
        };
      };
    }).result.structuredContent;
    expect(configData.saved).toBe(true);
    expect(configData.has_catalog_api_key).toBe(true);
    expect(JSON.stringify(configData)).not.toContain('super-secret-catalog-key');
    expect(configData.detected_array_paths).toContain('danh_sach');
    expect(configData.sample_keys).toContain('variants.0.price');
    expect(configData.count).toBe(1);
    expect(configData.mapped_preview[0]).toMatchObject({ name: 'Trà sữa Ô Long', price: 38_000, sku: 'OL01' });

    // 2. manage_product_catalog: import lines + delete one
    const manageRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 31,
      method: 'tools/call',
      params: {
        name: 'manage_product_catalog',
        arguments: {
          action: 'import_lines',
          lines_text: 'Cà phê sữa đá - 29k\nBánh mì pate | 25000',
        },
      },
    });
    const manageData = ((await manageRes.json()) as {
      result: { structuredContent: { preset_count: number; preset_items: Array<{ name: string; price: number }> } };
    }).result.structuredContent;
    expect(manageData.preset_count).toBe(2);

    // 3. get_product_catalog (read-only) returns saved mapping + preset items without exposing key
    const getCatRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 32,
      method: 'tools/call',
      params: { name: 'get_product_catalog', arguments: {} },
    });
    const getCatText = JSON.stringify(await getCatRes.json());
    expect(getCatText).not.toContain('super-secret-catalog-key');
    expect(getCatText).toContain('Cà phê sữa đá');
    expect(getCatText).toContain('variants.0.price');

    // 4. Resource pay://catalog/items & Prompt chuan-hoa-api-san-pham
    const resRead = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 33,
      method: 'resources/read',
      params: { uri: 'pay://catalog/items' },
    });
    expect(resRead.status).toBe(200);
    expect(JSON.stringify(await resRead.json())).toContain('Cà phê sữa đá');

    const promptRes = await callMcp(env, mcpKey, {
      jsonrpc: '2.0',
      id: 34,
      method: 'prompts/get',
      params: { name: 'chuan-hoa-api-san-pham', arguments: { url: 'https://shop.vn/api/menu' } },
    });
    expect(promptRes.status).toBe(200);
    expect(JSON.stringify(await promptRes.json())).toContain('configure_catalog_api');
  });
});
