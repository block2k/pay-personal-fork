import type { Env } from './env';

interface AccessJwk extends JsonWebKey {
  kid?: string;
  use?: string;
  alg?: string;
}

const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;
const jwksCache = new Map<string, { fetchedAt: number; keys: AccessJwk[] }>();

export function normalizeTeamDomain(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
  if (!cleaned) return '';
  const host = cleaned.includes('.') ? cleaned : `${cleaned}.cloudflareaccess.com`;
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) {
    return '';
  }
  return host;
}

function decodeBase64UrlBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function decodeBase64UrlJson<T = Record<string, unknown>>(input: string): T | null {
  try {
    const bytes = decodeBase64UrlBytes(input);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function fetchAccessJwks(teamHost: string): Promise<AccessJwk[]> {
  const cached = jwksCache.get(teamHost);
  if (cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }

  const resp = await fetch(`https://${teamHost}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) {
    throw new Error(`Access certs HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { keys?: AccessJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(teamHost, { fetchedAt: Date.now(), keys });
  return keys;
}

export async function verifyCloudflareAccessJwt(
  request: Request,
  env: Env,
): Promise<{ ok: boolean; email?: string }> {
  const teamHost = normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN || '');
  const expectedAud = (env.CF_ACCESS_AUD || '').trim();
  if (!teamHost || !expectedAud) return { ok: false };

  const token = request.headers.get('cf-access-jwt-assertion')?.trim();
  if (!token) return { ok: false };

  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false };

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    email?: string;
  }>(parts[1]);
  if (!header || !payload || header.alg !== 'RS256') {
    return { ok: false };
  }

  const expectedIss = `https://${teamHost}`;
  const issHost = payload.iss ? normalizeTeamDomain(payload.iss) : '';
  if (issHost !== teamHost && payload.iss !== expectedIss) {
    return { ok: false };
  }

  const audList = Array.isArray(payload.aud)
    ? payload.aud.map(String)
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
  if (!audList.includes(expectedAud)) {
    return { ok: false };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 30) {
    return { ok: false };
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) {
    return { ok: false };
  }

  let keys: AccessJwk[];
  try {
    keys = await fetchAccessJwks(teamHost);
  } catch {
    return { ok: false };
  }

  const candidateKeys = header.kid
    ? keys.filter((k) => k.kid === header.kid && k.kty === 'RSA')
    : keys.filter((k) => k.kty === 'RSA');
  if (candidateKeys.length === 0) return { ok: false };

  const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const sigBytes = decodeBase64UrlBytes(parts[2]);

  for (const jwk of candidateKeys) {
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      const valid = await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5',
        cryptoKey,
        sigBytes,
        signedBytes,
      );
      if (valid) {
        return { ok: true, email: typeof payload.email === 'string' ? payload.email : undefined };
      }
    } catch {
      // try next matching key
    }
  }

  return { ok: false };
}

export async function verifyTurnstileToken(params: {
  token: string;
  remoteIp: string;
  expectedHostname: string;
  secretKey: string;
}): Promise<{ ok: boolean; error?: string }> {
  const token = (params.token || '').trim();
  if (!token || token.length > 2048) {
    return { ok: false, error: 'Vui lòng hoàn tất xác minh bảo mật Turnstile' };
  }

  try {
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        secret: params.secretKey.trim(),
        response: token,
        remoteip: params.remoteIp,
      }),
    });
    if (!resp.ok) {
      return { ok: false, error: 'Không thể xác minh Turnstile với Cloudflare' };
    }
    const result = (await resp.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
    };
    if (!result.success) {
      return { ok: false, error: 'Xác minh Turnstile không hợp lệ hoặc đã hết hạn' };
    }
    if (result.action && result.action !== 'login') {
      return { ok: false, error: 'Turnstile action không khớp' };
    }
    if (
      result.hostname &&
      params.expectedHostname &&
      result.hostname.toLowerCase() !== params.expectedHostname.toLowerCase()
    ) {
      return { ok: false, error: 'Turnstile hostname không khớp' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Lỗi kết nối khi xác minh Cloudflare Turnstile' };
  }
}

export function clearAccessJwksCache(): void {
  jwksCache.clear();
}
