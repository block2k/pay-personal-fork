export const MCP_WIDGET_URIS = {
  qrCheckout: 'ui://pay-personal/qr-checkout.html',
  dashboard: 'ui://pay-personal/dashboard.html',
  shopStudio: 'ui://pay-personal/shop-studio.html',
} as const;

export const MCP_APP_MIME = 'text/html;profile=mcp-app';

const BASE_CSS = `
:root {
  color-scheme: light;
  --bg: var(--color-background-primary, #f8fafc);
  --surface: var(--color-background-secondary, #ffffff);
  --surface-alt: var(--color-background-tertiary, #f1f5f9);
  --text: var(--color-text-primary, #0f172a);
  --text-muted: var(--color-text-secondary, #475569);
  --text-subtle: var(--color-text-tertiary, #64748b);
  --border: var(--color-border-primary, #e2e8f0);
  --border-strong: var(--color-border-secondary, #cbd5e1);
  --accent: #059669;
  --accent-strong: #047857;
  --accent-soft: #ecfdf5;
  --blue: #1d4ed8;
  --blue-soft: #eff6ff;
  --danger: #dc2626;
  --danger-soft: #fef2f2;
  --warn: #d97706;
  --warn-soft: #fffbeb;
  --navy: #0b1426;
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: var(--color-background-primary, #0b1426);
  --surface: var(--color-background-secondary, #111c33);
  --surface-alt: var(--color-background-tertiary, #172542);
  --text: var(--color-text-primary, #f8fafc);
  --text-muted: var(--color-text-secondary, #cbd5e1);
  --text-subtle: var(--color-text-tertiary, #94a3b8);
  --border: var(--color-border-primary, #223254);
  --border-strong: var(--color-border-secondary, #334770);
  --accent: #10b981;
  --accent-strong: #34d399;
  --accent-soft: rgba(16, 185, 129, 0.14);
  --blue: #60a5fa;
  --blue-soft: rgba(59, 130, 246, 0.16);
  --danger: #f87171;
  --danger-soft: rgba(248, 113, 113, 0.15);
  --warn: #fbbf24;
  --warn-soft: rgba(251, 191, 36, 0.15);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: var(--color-background-primary, #0b1426);
    --surface: var(--color-background-secondary, #111c33);
    --surface-alt: var(--color-background-tertiary, #172542);
    --text: var(--color-text-primary, #f8fafc);
    --text-muted: var(--color-text-secondary, #cbd5e1);
    --text-subtle: var(--color-text-tertiary, #94a3b8);
    --border: var(--color-border-primary, #223254);
    --border-strong: var(--color-border-secondary, #334770);
    --accent: #10b981;
    --accent-strong: #34d399;
    --accent-soft: rgba(16, 185, 129, 0.14);
    --blue: #60a5fa;
    --blue-soft: rgba(59, 130, 246, 0.16);
    --danger: #f87171;
    --danger-soft: rgba(248, 113, 113, 0.15);
    --warn: #fbbf24;
    --warn-soft: rgba(251, 191, 36, 0.15);
  }
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  font-size: 13.5px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
}
.app-shell {
  padding: 12px;
  max-width: 820px;
  margin: 0 auto;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.num {
  font-variant-numeric: tabular-nums;
}
.mono {
  font-family: var(--font-mono);
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--text-muted);
}
.badge.ok { background: var(--accent-soft); color: var(--accent-strong); border-color: transparent; }
.badge.warn { background: var(--warn-soft); color: var(--warn); border-color: transparent; }
.badge.err { background: var(--danger-soft); color: var(--danger); border-color: transparent; }
.badge.info { background: var(--blue-soft); color: var(--blue); border-color: transparent; }
.btn {
  appearance: none;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  border-radius: 8px;
  padding: 7px 12px;
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: background-color 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
}
.btn:hover:not(:disabled) { background: var(--surface-alt); }
.btn:disabled { opacity: 0.52; cursor: not-allowed; }
.btn.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
}
.btn.primary:hover:not(:disabled) {
  background: var(--accent-strong);
  border-color: var(--accent-strong);
}
.btn.blue {
  background: var(--blue);
  border-color: var(--blue);
  color: #ffffff;
}
.btn.sm {
  padding: 4px 9px;
  font-size: 11.5px;
  border-radius: 7px;
}
.btn.active {
  background: var(--navy);
  border-color: var(--navy);
  color: #ffffff;
}
:root[data-theme="dark"] .btn.active {
  background: var(--blue);
  border-color: var(--blue);
  color: #ffffff;
}
.input, .textarea {
  width: 100%;
  background: var(--bg);
  color: var(--text);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 7px 10px;
  font-size: 13px;
  font-family: inherit;
  outline: none;
}
.input:focus, .textarea:focus { border-color: var(--blue); }
.input:disabled, .textarea:disabled { opacity: 0.6; cursor: not-allowed; }
.muted { color: var(--text-muted); }
.subtle { color: var(--text-subtle); }
.status-msg {
  margin-top: 8px;
  font-size: 12px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  color: var(--text-muted);
}
.status-msg.ok { background: var(--accent-soft); color: var(--accent-strong); border-color: transparent; }
.status-msg.err { background: var(--danger-soft); color: var(--danger); border-color: transparent; }
.empty-box {
  padding: 22px 14px;
  text-align: center;
  color: var(--text-muted);
  border: 1px dashed var(--border-strong);
  border-radius: 10px;
  background: var(--surface-alt);
}
`;

function buildBridgeScript(appName: string): string {
  return `
(function () {
  var APP_NAME = ${JSON.stringify(appName)};
  var rpcId = 1;
  var pending = new Map();
  var hostReady = false;
  var hostCapabilities = {};
  var inIframe = false;
  try { inIframe = !!(window.parent && window.parent !== window); } catch (e) { inIframe = false; }

  var listeners = { input: [], result: [], context: [] };

  function postToHost(msg) {
    if (inIframe) {
      window.parent.postMessage(msg, '*');
    }
  }

  function applyHostContext(ctx) {
    if (!ctx || typeof ctx !== 'object') return;
    if (ctx.theme === 'dark' || ctx.theme === 'light') {
      document.documentElement.setAttribute('data-theme', ctx.theme);
      document.documentElement.style.colorScheme = ctx.theme;
    }
    var vars = ctx.styles && ctx.styles.variables;
    if (vars && typeof vars === 'object') {
      Object.keys(vars).forEach(function (key) {
        if (key.indexOf('--') === 0 && vars[key] != null) {
          document.documentElement.style.setProperty(key, String(vars[key]));
        }
      });
    }
    listeners.context.forEach(function (fn) { try { fn(ctx); } catch (e) {} });
  }

  function extractStructured(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.structuredContent && typeof raw.structuredContent === 'object') {
      return raw.structuredContent;
    }
    if (raw.result && raw.result.structuredContent && typeof raw.result.structuredContent === 'object') {
      return raw.result.structuredContent;
    }
    if (Array.isArray(raw.content)) {
      for (var i = 0; i < raw.content.length; i++) {
        var blk = raw.content[i];
        if (blk && blk.type === 'text' && typeof blk.text === 'string') {
          try {
            var parsed = JSON.parse(blk.text);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch (e) {}
        }
      }
    }
    return raw;
  }

  function extractErrorText(res) {
    if (!res || typeof res !== 'object') return 'Lỗi thực thi công cụ';
    if (res.structuredContent && typeof res.structuredContent.error === 'string') {
      return res.structuredContent.error;
    }
    if (Array.isArray(res.content) && res.content[0] && typeof res.content[0].text === 'string') {
      return res.content[0].text;
    }
    return 'Lỗi thực thi công cụ';
  }

  function sendRpc(method, params, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!inIframe) {
        reject(new Error('Không có host iframe'));
        return;
      }
      var id = rpcId++;
      var timer = setTimeout(function () {
        pending.delete(id);
        reject(new Error('Hết thời gian phản hồi: ' + method));
      }, timeoutMs || 18000);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      postToHost({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
    });
  }

  window.addEventListener('message', function (ev) {
    var msg = ev.data;
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return;
    if (msg.id !== undefined && pending.has(msg.id) && ('result' in msg || 'error' in msg)) {
      var entry = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new Error(msg.error.message || 'JSON-RPC error'));
      } else {
        entry.resolve(msg.result);
      }
      return;
    }
    if (typeof msg.method !== 'string') return;
    if (msg.method === 'ping' && msg.id !== undefined) {
      postToHost({ jsonrpc: '2.0', id: msg.id, result: {} });
      return;
    }
    if (msg.method === 'ui/notifications/host-context-changed') {
      applyHostContext(msg.params);
      return;
    }
    if (msg.method === 'ui/notifications/tool-input') {
      var args = msg.params && (msg.params.arguments !== undefined ? msg.params.arguments : msg.params);
      listeners.input.forEach(function (fn) { try { fn(args || {}); } catch (e) {} });
      return;
    }
    if (msg.method === 'ui/notifications/tool-result') {
      var payload = extractStructured(msg.params);
      if (payload) {
        listeners.result.forEach(function (fn) { try { fn(payload, msg.params); } catch (e) {} });
      }
    }
  });

  function notifySize() {
    var root = document.documentElement;
    var body = document.body;
    var width = Math.ceil((body && body.scrollWidth) || root.scrollWidth || 320);
    var height = Math.ceil((body && body.scrollHeight) || root.scrollHeight || 200);
    postToHost({
      jsonrpc: '2.0',
      method: 'ui/notifications/size-changed',
      params: { width: width, height: height }
    });
    if (window.openai && typeof window.openai.notifyIntrinsicHeight === 'function') {
      try { window.openai.notifyIntrinsicHeight(height); } catch (e) {}
    }
  }

  if (typeof ResizeObserver === 'function') {
    var rafPending = false;
    var lastH = 0;
    var lastW = 0;
    var ro = new ResizeObserver(function () {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () {
        rafPending = false;
        var w = Math.ceil(document.documentElement.scrollWidth || 0);
        var h = Math.ceil(document.body ? document.body.scrollHeight : document.documentElement.scrollHeight);
        if (Math.abs(h - lastH) > 1 || Math.abs(w - lastW) > 1) {
          lastH = h;
          lastW = w;
          notifySize();
        }
      });
    });
    if (document.body) ro.observe(document.body);
    ro.observe(document.documentElement);
  }

  async function callTool(name, args) {
    if (hostReady || !window.openai || typeof window.openai.callTool !== 'function') {
      try {
        var res = await sendRpc('tools/call', { name: name, arguments: args || {} }, 20000);
        if (res && res.isError) throw new Error(extractErrorText(res));
        return extractStructured(res);
      } catch (err) {
        if (window.openai && typeof window.openai.callTool === 'function') {
          var oaRes = await window.openai.callTool(name, args || {});
          if (oaRes && oaRes.isError) throw new Error(extractErrorText(oaRes));
          return extractStructured(oaRes);
        }
        throw err;
      }
    }
    var legacyRes = await window.openai.callTool(name, args || {});
    if (legacyRes && legacyRes.isError) throw new Error(extractErrorText(legacyRes));
    return extractStructured(legacyRes);
  }

  async function openLink(url) {
    if (!url || !/^https?:\\/\\//i.test(url)) return;
    if (hostReady || !window.openai || typeof window.openai.openExternal !== 'function') {
      try {
        await sendRpc('ui/open-link', { url: url }, 4000);
        return;
      } catch (e) {}
    }
    if (window.openai && typeof window.openai.openExternal === 'function') {
      window.openai.openExternal({ href: url });
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function el(tag, props, children) {
    var node = document.createElement(tag);
    if (props && typeof props === 'object') {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === undefined || v === null) return;
        if (k === 'text') node.textContent = String(v);
        else if (k === 'className') node.className = String(v);
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k === 'dataset' && typeof v === 'object') {
          Object.keys(v).forEach(function (dk) { node.dataset[dk] = String(v[dk]); });
        } else if (k.indexOf('on') === 0 && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === 'disabled' || k === 'checked' || k === 'readOnly' || k === 'value' || k === 'placeholder' || k === 'type' || k === 'title' || k === 'alt') {
          node[k] = v;
        } else {
          node.setAttribute(k, String(v));
        }
      });
    }
    if (Array.isArray(children)) {
      children.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      });
    }
    return node;
  }

  function fmtVnd(amount) {
    var num = Number(amount || 0);
    if (!Number.isFinite(num)) return '0 đ';
    return new Intl.NumberFormat('vi-VN').format(Math.round(num)) + ' đ';
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit'
    }).format(d);
  }

  function copyText(text, btn) {
    if (!text) return;
    var done = function () {
      if (!btn) return;
      var orig = btn.textContent;
      btn.textContent = 'Đã chép';
      setTimeout(function () { btn.textContent = orig; }, 1400);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(String(text)).then(done).catch(function () {
        fallbackCopy(String(text));
        done();
      });
    } else {
      fallbackCopy(String(text));
      done();
    }
  }

  function fallbackCopy(val) {
    var ta = document.createElement('textarea');
    ta.value = val;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  function init() {
    if (window.openai) {
      if (window.openai.theme) applyHostContext({ theme: window.openai.theme });
      if (window.openai.toolInput) {
        listeners.input.forEach(function (fn) { try { fn(window.openai.toolInput); } catch (e) {} });
      }
      if (window.openai.toolOutput) {
        var oaOut = extractStructured(window.openai.toolOutput);
        if (oaOut) listeners.result.forEach(function (fn) { try { fn(oaOut, window.openai.toolOutput); } catch (e) {} });
      }
      window.addEventListener('openai:set_globals', function () {
        if (!window.openai) return;
        if (window.openai.theme) applyHostContext({ theme: window.openai.theme });
        if (window.openai.toolOutput) {
          var nextOut = extractStructured(window.openai.toolOutput);
          if (nextOut) listeners.result.forEach(function (fn) { try { fn(nextOut, window.openai.toolOutput); } catch (e) {} });
        }
      });
    }

    if (inIframe) {
      sendRpc('ui/initialize', {
        protocolVersion: '2025-03-26',
        appInfo: { name: APP_NAME, version: '1.0.0' },
        appCapabilities: {}
      }, 6000).then(function (res) {
        hostReady = true;
        hostCapabilities = (res && res.hostCapabilities) || {};
        if (res && res.hostContext) applyHostContext(res.hostContext);
        postToHost({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} });
        notifySize();
      }).catch(function () {
        notifySize();
      });
    } else {
      notifySize();
    }
  }

  window.McpAppBridge = {
    callTool: callTool,
    openLink: openLink,
    notifySize: notifySize,
    el: el,
    fmtVnd: fmtVnd,
    fmtTime: fmtTime,
    copyText: copyText,
    onToolInput: function (fn) { listeners.input.push(fn); },
    onToolResult: function (fn) { listeners.result.push(fn); },
    onHostContext: function (fn) { listeners.context.push(fn); },
    getHostCapabilities: function () { return hostCapabilities; },
    init: init
  };
})();
`;
}

function wrapHtmlDocument(title: string, appName: string, extraCss: string, appScript: string): string {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${BASE_CSS}${extraCss}</style>
</head>
<body>
<div id="app" class="app-shell"></div>
<script>${buildBridgeScript(appName)}${appScript}</script>
</body>
</html>`;
}

const QR_CHECKOUT_CSS = `
.qr-layout { display: grid; grid-template-columns: minmax(190px, 240px) 1fr; gap: 16px; align-items: start; }
@media (max-width: 580px) { .qr-layout { grid-template-columns: 1fr; } }
.qr-frame {
  background: #ffffff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 210px;
}
.qr-frame img { max-width: 100%; height: auto; display: block; border-radius: 8px; }
.tpl-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.info-grid { display: grid; gap: 8px; margin-top: 10px; }
.info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
}
.info-label { font-size: 11.5px; color: var(--text-subtle); }
.info-val { font-weight: 700; font-size: 13px; word-break: break-word; }
.amount-big { font-size: 22px; font-weight: 800; color: var(--accent-strong); letter-spacing: -0.02em; }
.actions-bar { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.status-banner {
  margin-top: 10px;
  padding: 9px 12px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.status-banner.paid { background: var(--accent-soft); color: var(--accent-strong); }
.status-banner.unpaid { background: var(--blue-soft); color: var(--blue); }
.status-banner.underpaid { background: var(--warn-soft); color: var(--warn); }
.status-banner.cancelled { background: var(--danger-soft); color: var(--danger); }
`;

const QR_CHECKOUT_SCRIPT = `
(function () {
  var B = window.McpAppBridge;
  var el = B.el;
  var TEMPLATES = [
    { id: 'sepay', label: 'SePay' },
    { id: 'standee', label: 'Standee' },
    { id: 'compact', label: 'Nhỏ gọn' },
    { id: 'qronly', label: 'QR Tối giản' },
    { id: 'halftone', label: 'Halftone' }
  ];

  var state = {
    bank_code: '',
    bank_name: '',
    account_number: '',
    account_holder: '',
    amount: 0,
    amount_in_words: '',
    content: '',
    order_code: '',
    title: '',
    template: 'sepay',
    qr_png_data_url: '',
    qr_png_url: '',
    checkout_url: '',
    payment_status: 'pending',
    total_received: 0,
    remaining_amount: 0,
    busyTemplate: '',
    checking: false,
    error: ''
  };

  function safeImgSrc(url) {
    if (typeof url !== 'string') return '';
    if (url.indexOf('data:image/') === 0) return url;
    if (url.indexOf('https://') === 0 || url.indexOf('http://') === 0 || url.indexOf('/') === 0) return url;
    return '';
  }

  function applyPayload(data) {
    if (!data || typeof data !== 'object') return;
    state.error = '';

    if (data.payment_link && typeof data.payment_link === 'object') {
      var pl = data.payment_link;
      if (pl.bank_code) state.bank_code = pl.bank_code;
      if (pl.bank_name) state.bank_name = pl.bank_name;
      if (pl.account_number) state.account_number = pl.account_number;
      if (pl.account_holder) state.account_holder = pl.account_holder;
      if (typeof pl.expected_amount === 'number') state.amount = pl.expected_amount;
      if (pl.order_code) {
        state.order_code = pl.order_code;
        if (!state.content) state.content = pl.order_code;
      }
      if (pl.title) state.title = pl.title;
      if (pl.status) state.payment_status = pl.status;
      if (typeof pl.paid_amount === 'number') state.total_received = pl.paid_amount;
    }

    if (data.bank_code) state.bank_code = String(data.bank_code);
    if (data.bank_name) state.bank_name = String(data.bank_name);
    if (data.account_number) state.account_number = String(data.account_number);
    if (data.account_holder) state.account_holder = String(data.account_holder);
    if (typeof data.amount === 'number') state.amount = data.amount;
    if (typeof data.expected_amount === 'number' && data.expected_amount > 0) state.amount = data.expected_amount;
    if (data.amount_in_words) state.amount_in_words = String(data.amount_in_words);
    if (data.content !== undefined && data.content !== null) {
      state.content = String(data.content);
      if (!state.order_code && state.content) state.order_code = state.content;
    }
    if (data.order_code) {
      state.order_code = String(data.order_code);
      if (!state.content) state.content = state.order_code;
    }
    if (data.template) state.template = String(data.template);
    if (data.qr_png_data_url) state.qr_png_data_url = String(data.qr_png_data_url);
    if (data.qr_png_url) state.qr_png_url = String(data.qr_png_url);
    if (data.checkout_url) state.checkout_url = String(data.checkout_url);

    if (typeof data.status === 'string') {
      state.payment_status = data.status;
    } else if (data.paid === true) {
      state.payment_status = 'paid';
    }
    if (typeof data.total_received === 'number') state.total_received = data.total_received;
    if (typeof data.remaining_amount === 'number') state.remaining_amount = data.remaining_amount;
  }

  function statusMeta(st) {
    if (st === 'paid' || st === 'overpaid') {
      return { cls: 'ok', bannerCls: 'paid', label: st === 'overpaid' ? 'Đã thanh toán dư' : 'Đã thanh toán' };
    }
    if (st === 'underpaid') {
      return { cls: 'warn', bannerCls: 'underpaid', label: 'Thanh toán thiếu' };
    }
    if (st === 'cancelled' || st === 'expired') {
      return { cls: 'err', bannerCls: 'cancelled', label: st === 'expired' ? 'Hết hạn' : 'Đã huỷ' };
    }
    return { cls: 'info', bannerCls: 'unpaid', label: 'Chờ thanh toán' };
  }

  async function switchTemplate(tplId) {
    if (state.busyTemplate || !state.bank_code || !state.account_number) return;
    state.busyTemplate = tplId;
    state.error = '';
    render();
    try {
      var res = await B.callTool('generate_vietqr', {
        amount: state.amount > 0 ? state.amount : undefined,
        content: state.content || state.order_code || undefined,
        bank_code: state.bank_code,
        account_number: state.account_number,
        template: tplId
      });
      applyPayload(res);
    } catch (err) {
      state.error = err && err.message ? err.message : 'Không đổi được mẫu QR';
    } finally {
      state.busyTemplate = '';
      render();
      B.notifySize();
    }
  }

  async function checkPayment() {
    var code = state.order_code || state.content;
    if (!code || state.checking) return;
    state.checking = true;
    state.error = '';
    render();
    try {
      var args = { order_code: code };
      if (state.amount > 0) args.expected_amount = state.amount;
      var res = await B.callTool('check_order_payment', args);
      applyPayload(res);
    } catch (err) {
      state.error = err && err.message ? err.message : 'Không kiểm tra được trạng thái đơn';
    } finally {
      state.checking = false;
      render();
      B.notifySize();
    }
  }

  function render() {
    var root = document.getElementById('app');
    root.textContent = '';

    if (!state.account_number && !state.qr_png_data_url && !state.qr_png_url) {
      root.appendChild(
        el('div', { className: 'card empty-box' }, [
          el('div', { style: { fontWeight: '700', marginBottom: '4px' }, text: 'Chưa có dữ liệu mã VietQR' }),
          el('div', { className: 'subtle', text: 'Hãy gọi generate_vietqr hoặc create_payment_link để hiển thị thẻ thanh toán.' })
        ])
      );
      return;
    }

    var sm = statusMeta(state.payment_status);
    var imgSrc = safeImgSrc(state.qr_png_data_url) || safeImgSrc(state.qr_png_url);
    var orderCodeDisplay = state.order_code || state.content;

    var leftCol = el('div', {}, [
      el('div', { className: 'qr-frame' }, [
        imgSrc
          ? el('img', { src: imgSrc, alt: 'Mã VietQR thanh toán' })
          : el('div', { className: 'subtle', text: 'Đang tạo ảnh QR...' })
      ]),
      el('div', { className: 'tpl-bar' }, TEMPLATES.map(function (tpl) {
        var isActive = state.template === tpl.id;
        var isBusy = state.busyTemplate === tpl.id;
        return el('button', {
          type: 'button',
          className: 'btn sm' + (isActive ? ' active' : ''),
          disabled: !!state.busyTemplate,
          text: isBusy ? '...' : tpl.label,
          onClick: function () { switchTemplate(tpl.id); }
        });
      }))
    ]);

    var copyAccBtn = el('button', {
      type: 'button',
      className: 'btn sm',
      text: 'Chép STK',
      onClick: function () { B.copyText(state.account_number, copyAccBtn); }
    });

    var copyContentBtn = orderCodeDisplay
      ? el('button', {
          type: 'button',
          className: 'btn sm',
          text: 'Chép ND',
          onClick: function () { B.copyText(orderCodeDisplay, copyContentBtn); }
        })
      : null;

    var rightCol = el('div', {}, [
      el('div', { className: 'row' }, [
        el('div', {}, [
          el('div', { className: 'subtle', style: { fontSize: '12px' }, text: state.title || 'Chuyển khoản VietQR 24/7' }),
          el('div', { style: { fontSize: '15px', fontWeight: '700' }, text: (state.bank_name || state.bank_code || 'Ngân hàng') + (state.bank_code ? ' (' + state.bank_code + ')' : '') })
        ]),
        el('span', { className: 'badge ' + sm.cls, text: sm.label })
      ]),

      el('div', { style: { marginTop: '10px' } }, [
        el('div', { className: 'info-label', text: 'Số tiền thanh toán' }),
        el('div', { className: 'amount-big num', text: state.amount > 0 ? B.fmtVnd(state.amount) : 'Khách tự nhập' }),
        state.amount_in_words ? el('div', { className: 'subtle', style: { fontSize: '11.5px' }, text: state.amount_in_words }) : null
      ]),

      el('div', { className: 'info-grid' }, [
        el('div', { className: 'info-row' }, [
          el('div', {}, [
            el('div', { className: 'info-label', text: 'Số tài khoản' }),
            el('div', { className: 'info-val mono', text: state.account_number || '—' })
          ]),
          copyAccBtn
        ]),
        state.account_holder ? el('div', { className: 'info-row' }, [
          el('div', {}, [
            el('div', { className: 'info-label', text: 'Chủ tài khoản' }),
            el('div', { className: 'info-val', text: state.account_holder })
          ])
        ]) : null,
        orderCodeDisplay ? el('div', { className: 'info-row' }, [
          el('div', {}, [
            el('div', { className: 'info-label', text: 'Mã đơn / Nội dung CK' }),
            el('div', { className: 'info-val mono', text: orderCodeDisplay })
          ]),
          copyContentBtn
        ]) : null
      ]),

      el('div', { className: 'status-banner ' + sm.bannerCls }, [
        el('span', {
          text: state.payment_status === 'paid' || state.payment_status === 'overpaid'
            ? 'Đã nhận đủ: ' + B.fmtVnd(state.total_received || state.amount)
            : state.payment_status === 'underpaid'
              ? 'Đã nhận ' + B.fmtVnd(state.total_received) + ' · Còn thiếu ' + B.fmtVnd(state.remaining_amount)
              : orderCodeDisplay
                ? 'Sẵn sàng đối soát tự động mã ' + orderCodeDisplay
                : 'Quét mã bằng ứng dụng ngân hàng bất kỳ'
        })
      ]),

      el('div', { className: 'actions-bar' }, [
        el('button', {
          type: 'button',
          className: 'btn primary',
          disabled: state.checking || !orderCodeDisplay,
          text: state.checking ? 'Đang kiểm tra...' : 'Kiểm tra tiền về',
          onClick: checkPayment
        }),
        state.checkout_url
          ? el('button', {
              type: 'button',
              className: 'btn blue',
              text: 'Mở trang thanh toán',
              onClick: function () { B.openLink(state.checkout_url); }
            })
          : null
      ]),

      state.error ? el('div', { className: 'status-msg err', text: state.error }) : null
    ]);

    root.appendChild(el('div', { className: 'card' }, [el('div', { className: 'qr-layout' }, [leftCol, rightCol])]));
  }

  B.onToolInput(function (args) {
    if (!args || typeof args !== 'object') return;
    if (args.order_code && !state.order_code) state.order_code = String(args.order_code);
    if (args.content && !state.content) state.content = String(args.content);
    if (typeof args.amount === 'number' && !state.amount) state.amount = args.amount;
    if (typeof args.expected_amount === 'number' && !state.amount) state.amount = args.expected_amount;
    if (args.template) state.template = String(args.template);
    render();
  });

  B.onToolResult(function (payload) {
    applyPayload(payload);
    render();
    B.notifySize();
  });

  render();
  B.init();
})();
`;

const DASHBOARD_CSS = `
.kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 640px) { .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.kpi-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 11px 12px;
}
.kpi-label { font-size: 11.5px; color: var(--text-subtle); }
.kpi-val { font-size: 17px; font-weight: 800; margin-top: 3px; letter-spacing: -0.02em; }
.kpi-val.credit { color: var(--accent-strong); }
.kpi-val.debit { color: var(--danger); }
.section-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px 14px;
  margin-top: 10px;
}
.section-title { font-size: 13px; font-weight: 700; margin-bottom: 10px; }
.chart-wrap {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
  align-items: end;
  height: 132px;
  padding-top: 8px;
}
.bar-col { display: flex; flex-direction: column; align-items: center; gap: 5px; height: 100%; justify-content: flex-end; }
.bar-pair { display: flex; align-items: flex-end; gap: 3px; width: 100%; justify-content: center; height: 96px; }
.bar {
  width: 11px;
  min-height: 3px;
  border-radius: 4px 4px 0 0;
  transition: height 0.2s ease;
}
.bar.credit { background: var(--accent); }
.bar.debit { background: var(--danger); opacity: 0.85; }
.bar-day { font-size: 10.5px; color: var(--text-subtle); }
.pills { display: flex; flex-wrap: wrap; gap: 8px; }
.acc-pill {
  padding: 7px 11px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  min-width: 155px;
}
.toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.filter-group { display: flex; flex-wrap: wrap; gap: 6px; }
.search-group { display: flex; gap: 6px; flex: 1; max-width: 280px; min-width: 170px; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
th { text-align: left; font-size: 11.5px; color: var(--text-subtle); font-weight: 600; padding: 7px 8px; border-bottom: 1px solid var(--border); white-space: nowrap; }
td { padding: 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
tr:last-child td { border-bottom: none; }
.amt-in { color: var(--accent-strong); font-weight: 700; white-space: nowrap; }
.amt-out { color: var(--danger); font-weight: 700; white-space: nowrap; }
`;

const DASHBOARD_SCRIPT = `
(function () {
  var B = window.McpAppBridge;
  var el = B.el;

  var state = {
    today_credit: 0,
    today_debit: 0,
    today_count: 0,
    webhook_success_rate: 100,
    daily_series: [],
    account_summaries: [],
    transactions: [],
    hasSummary: false,
    filterType: 'all',
    search: '',
    loading: false,
    error: ''
  };

  function applyPayload(data) {
    if (!data || typeof data !== 'object') return;
    state.error = '';

    if (typeof data.today_credit === 'number') {
      state.hasSummary = true;
      state.today_credit = data.today_credit;
      state.today_debit = Number(data.today_debit || 0);
      state.today_count = Number(data.today_count || 0);
      state.webhook_success_rate = Number(data.webhook_success_rate ?? 100);
      if (Array.isArray(data.daily_series)) state.daily_series = data.daily_series;
      if (Array.isArray(data.account_summaries)) state.account_summaries = data.account_summaries;
      if (Array.isArray(data.recent_transactions)) state.transactions = data.recent_transactions;
    }

    if (Array.isArray(data.data)) {
      state.transactions = data.data;
    }
  }

  async function refreshAll() {
    if (state.loading) return;
    state.loading = true;
    state.error = '';
    render();
    try {
      var sumRes = await B.callTool('get_dashboard_summary', {});
      applyPayload(sumRes);
      if (state.filterType !== 'all' || state.search.trim()) {
        await queryTransactions();
      }
    } catch (err) {
      state.error = err && err.message ? err.message : 'Không thể làm mới dữ liệu';
    } finally {
      state.loading = false;
      render();
      B.notifySize();
    }
  }

  async function queryTransactions() {
    state.loading = true;
    state.error = '';
    render();
    try {
      var args = { limit: 20 };
      if (state.filterType === 'credit' || state.filterType === 'debit') args.type = state.filterType;
      if (state.search.trim()) args.search = state.search.trim();
      var res = await B.callTool('list_transactions', args);
      applyPayload(res);
    } catch (err) {
      state.error = err && err.message ? err.message : 'Không thể lọc giao dịch';
    } finally {
      state.loading = false;
      render();
      B.notifySize();
    }
  }

  function filteredLocalTransactions() {
    var q = state.search.trim().toLowerCase();
    return state.transactions.filter(function (tx) {
      if (state.filterType !== 'all' && tx.transaction_type !== state.filterType) return false;
      if (!q) return true;
      var hay = [tx.order_id, tx.description, tx.bank_code, tx.reference_code, tx.sender_name].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function renderChart() {
    var series = state.daily_series.slice(-7);
    if (series.length === 0) {
      return el('div', { className: 'subtle', text: 'Chưa có chuỗi dữ liệu 7 ngày.' });
    }
    var maxVal = 1;
    series.forEach(function (d) {
      maxVal = Math.max(maxVal, Number(d.credit || 0), Number(d.debit || 0));
    });
    return el('div', {}, [
      el('div', { className: 'row', style: { marginBottom: '4px' } }, [
        el('span', { className: 'section-title', style: { marginBottom: '0' }, text: 'Dòng tiền 7 ngày gần nhất' }),
        el('div', { className: 'row', style: { gap: '10px', fontSize: '11.5px' } }, [
          el('span', { className: 'badge ok', text: 'Tiền vào' }),
          el('span', { className: 'badge err', text: 'Tiền ra' })
        ])
      ]),
      el('div', { className: 'chart-wrap' }, series.map(function (d) {
        var cH = d.credit > 0 ? Math.max(6, Math.round((Number(d.credit) / maxVal) * 90)) : 3;
        var dH = d.debit > 0 ? Math.max(6, Math.round((Number(d.debit) / maxVal) * 90)) : 3;
        var dayLabel = String(d.date || '').slice(5).split('-').reverse().join('/');
        return el('div', {
          className: 'bar-col',
          title: (d.date || '') + ' · Thu ' + B.fmtVnd(d.credit) + ' · Chi ' + B.fmtVnd(d.debit)
        }, [
          el('div', { className: 'bar-pair' }, [
            el('div', { className: 'bar credit', style: { height: cH + 'px' } }),
            el('div', { className: 'bar debit', style: { height: dH + 'px' } })
          ]),
          el('div', { className: 'bar-day num', text: dayLabel })
        ]);
      }))
    ]);
  }

  function render() {
    var root = document.getElementById('app');
    root.textContent = '';

    var header = el('div', { className: 'row', style: { marginBottom: '10px' } }, [
      el('div', {}, [
        el('div', { style: { fontSize: '15px', fontWeight: '800' }, text: 'Pay Personal — Tổng quan Dòng tiền' }),
        el('div', { className: 'subtle', style: { fontSize: '11.5px' }, text: 'Theo dõi thu chi hôm nay & biến động số dư' })
      ]),
      el('button', {
        type: 'button',
        className: 'btn primary sm',
        disabled: state.loading,
        text: state.loading ? 'Đang tải...' : 'Làm mới',
        onClick: refreshAll
      })
    ]);

    var kpis = el('div', { className: 'kpi-grid' }, [
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label', text: 'Thu hôm nay' }),
        el('div', { className: 'kpi-val credit num', text: B.fmtVnd(state.today_credit) })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label', text: 'Chi hôm nay' }),
        el('div', { className: 'kpi-val debit num', text: B.fmtVnd(state.today_debit) })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label', text: 'Giao dịch hôm nay' }),
        el('div', { className: 'kpi-val num', text: String(state.today_count) })
      ]),
      el('div', { className: 'kpi-card' }, [
        el('div', { className: 'kpi-label', text: 'Tỷ lệ Webhook' }),
        el('div', { className: 'kpi-val num', text: Math.round(state.webhook_success_rate) + '%' })
      ])
    ]);

    var chartSec = state.daily_series.length > 0
      ? el('div', { className: 'section-card' }, [renderChart()])
      : null;

    var accSec = state.account_summaries.length > 0
      ? el('div', { className: 'section-card' }, [
          el('div', { className: 'section-title', text: 'Số dư tài khoản ngân hàng' }),
          el('div', { className: 'pills' }, state.account_summaries.map(function (acc) {
            return el('div', { className: 'acc-pill' }, [
              el('div', { className: 'row', style: { gap: '6px' } }, [
                el('strong', { text: acc.bank_code || acc.bank_name }),
                el('span', { className: 'subtle mono', style: { fontSize: '11px' }, text: acc.account_number || '' })
              ]),
              el('div', { className: 'num', style: { fontWeight: '700', color: 'var(--accent-strong)' }, text: acc.latest_balance !== null && acc.latest_balance !== undefined ? B.fmtVnd(acc.latest_balance) : 'Chưa có số dư' }),
              el('div', { className: 'subtle', style: { fontSize: '11px' }, text: 'Hôm nay: ' + (acc.today_count || 0) + ' GD' })
            ]);
          }))
        ])
      : null;

    var searchInput = el('input', {
      type: 'text',
      className: 'input',
      value: state.search,
      placeholder: 'Tìm mã đơn, nội dung...',
      onInput: function (e) { state.search = e.target.value; },
      onKeydown: function (e) { if (e.key === 'Enter') queryTransactions(); }
    });

    var rows = filteredLocalTransactions();
    var txTable = el('div', { className: 'section-card' }, [
      el('div', { className: 'toolbar' }, [
        el('div', { className: 'filter-group' }, [
          { id: 'all', label: 'Tất cả' },
          { id: 'credit', label: 'Tiền vào' },
          { id: 'debit', label: 'Tiền ra' }
        ].map(function (f) {
          return el('button', {
            type: 'button',
            className: 'btn sm' + (state.filterType === f.id ? ' active' : ''),
            text: f.label,
            onClick: function () {
              state.filterType = f.id;
              queryTransactions();
            }
          });
        })),
        el('div', { className: 'search-group' }, [
          searchInput,
          el('button', {
            type: 'button',
            className: 'btn sm',
            text: 'Lọc',
            onClick: queryTransactions
          })
        ])
      ]),
      rows.length === 0
        ? el('div', { className: 'empty-box', text: 'Không có giao dịch nào phù hợp.' })
        : el('div', { className: 'table-wrap' }, [
            el('table', {}, [
              el('thead', {}, [
                el('tr', {}, [
                  el('th', { text: 'Thời gian' }),
                  el('th', { text: 'Ngân hàng' }),
                  el('th', { text: 'Mã đơn / Nội dung' }),
                  el('th', { text: 'Số tiền' })
                ])
              ]),
              el('tbody', {}, rows.slice(0, 20).map(function (tx) {
                var isDebit = tx.transaction_type === 'debit';
                return el('tr', {}, [
                  el('td', { className: 'subtle num', style: { whiteSpace: 'nowrap' }, text: B.fmtTime(tx.transaction_date || tx.created_at) }),
                  el('td', {}, [el('span', { className: 'badge', text: tx.bank_code || 'BANK' })]),
                  el('td', {}, [
                    tx.order_id ? el('span', { className: 'badge info mono', style: { marginRight: '6px' }, text: tx.order_id }) : null,
                    el('span', { text: tx.description || tx.sender_name || '—' })
                  ]),
                  el('td', { className: (isDebit ? 'amt-out' : 'amt-in') + ' num', text: (isDebit ? '-' : '+') + B.fmtVnd(tx.amount) })
                ]);
              }))
            ])
          ])
    ]);

    root.appendChild(header);
    root.appendChild(kpis);
    if (chartSec) root.appendChild(chartSec);
    if (accSec) root.appendChild(accSec);
    root.appendChild(txTable);
    if (state.error) root.appendChild(el('div', { className: 'status-msg err', text: state.error }));
  }

  B.onToolResult(function (payload) {
    applyPayload(payload);
    render();
    B.notifySize();
  });

  render();
  B.init();
})();
`;

const SHOP_STUDIO_CSS = `
.studio-grid { display: grid; grid-template-columns: 1fr 240px; gap: 14px; align-items: start; }
@media (max-width: 640px) { .studio-grid { grid-template-columns: 1fr; } }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; margin-top: 10px; }
@media (max-width: 520px) { .form-grid { grid-template-columns: 1fr; } }
.field label { display: block; font-size: 11.5px; color: var(--text-subtle); margin-bottom: 4px; font-weight: 600; }
.tpl-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin-top: 8px; }
@media (max-width: 440px) { .tpl-grid { grid-template-columns: 1fr; } }
.tpl-card {
  text-align: left;
  background: var(--bg);
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  padding: 8px 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-family: inherit;
}
.tpl-card:hover:not(:disabled) { background: var(--surface-alt); }
.tpl-card.active { border-color: var(--blue); box-shadow: 0 0 0 2px var(--blue-soft); }
.tpl-card:disabled { opacity: 0.6; cursor: not-allowed; }
.tpl-dot { width: 12px; height: 28px; border-radius: 4px; flex-shrink: 0; }
.swatches { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.swatch {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}
.swatch.active { outline: 2px solid var(--text); outline-offset: 2px; }
.swatch:disabled { opacity: 0.6; cursor: not-allowed; }
.receipt-preview {
  background: #ffffff;
  color: #0f172a;
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  padding: 12px;
  font-size: 12px;
}
.receipt-preview.dark-vip {
  background: #0b1426;
  color: #f8fafc;
  border-color: #d97706;
}
.rcp-bar { height: 5px; border-radius: 4px; margin-bottom: 10px; }
.rcp-hr { border-top: 1px dashed #94a3b8; margin: 8px 0; }
.rcp-line { display: flex; justify-content: space-between; gap: 6px; margin: 3px 0; }
`;

const SHOP_STUDIO_SCRIPT = `
(function () {
  var B = window.McpAppBridge;
  var el = B.el;

  var TEMPLATES = [
    { id: 'classic_thermal', name: 'Bill Nhiệt Răng Cưa', desc: 'Răng cưa trên & dưới', accent: '#0f172a' },
    { id: 'modern_card', name: 'Thẻ Bo Tròn Hiện Đại', desc: 'Bo tròn đầu màu', accent: '#1d4ed8' },
    { id: 'ticket_stub', name: 'Cuống Vé Đục Lỗ', desc: 'Khoét tròn 2 bên', accent: '#047857' },
    { id: 'vintage_stamp', name: 'Tem Thư Cổ Điển', desc: 'Viền tem lượn sóng', accent: '#92400e' },
    { id: 'luxury_frame', name: 'Khung Vát 8 Cạnh', desc: 'Khung đôi boutique', accent: '#7c2d12' },
    { id: 'minimal_nordic', name: 'Tối Giản Thanh Dọc', desc: 'Nẹp dọc sạch sẽ', accent: '#0f172a' },
    { id: 'bold_street', name: 'Cá Tính Viền Đậm', desc: 'Viền dày cứng cáp', accent: '#111827' },
    { id: 'corporate_invoice', name: 'Phiếu Thu Chuyên Nghiệp', desc: 'Đầu 2 cột chuẩn mực', accent: '#1e40af' },
    { id: 'pastel_ribbon', name: 'Vòm Mềm Dễ Thương', desc: 'Đầu vòm cong nhẹ', accent: '#be185d' },
    { id: 'dark_vip', name: 'Thẻ Đen Ánh Kim VIP', desc: 'Nền tối viền vàng đồng', accent: '#d97706' }
  ];

  var SWATCHES = [
    { label: 'Xanh dương', hex: '#1d4ed8' },
    { label: 'Đen than', hex: '#0f172a' },
    { label: 'Xanh ngọc', hex: '#047857' },
    { label: 'Hồng mâm xôi', hex: '#be185d' },
    { label: 'Nâu hổ phách', hex: '#92400e' },
    { label: 'Vàng đồng VIP', hex: '#d97706' },
    { label: 'Tím hoàng gia', hex: '#6d28d9' },
    { label: 'Đỏ son', hex: '#b91c1c' }
  ];

  var state = {
    shop_name: '',
    shop_phone: '',
    receipt_footer: '',
    bill_prefix: 'HD',
    template: 'modern_card',
    accent_color: '#1d4ed8',
    can_write: true,
    saving: false,
    statusMsg: '',
    statusKind: ''
  };

  function applyPayload(data) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.shop_name === 'string') state.shop_name = data.shop_name;
    if (typeof data.shop_phone === 'string') state.shop_phone = data.shop_phone;
    if (typeof data.receipt_footer === 'string') state.receipt_footer = data.receipt_footer;
    if (typeof data.bill_prefix === 'string') state.bill_prefix = data.bill_prefix;
    if (data.receipt_style && typeof data.receipt_style === 'object') {
      if (data.receipt_style.template) state.template = String(data.receipt_style.template);
      if (data.receipt_style.accent_color) state.accent_color = String(data.receipt_style.accent_color).toLowerCase();
    }
    if (typeof data.can_write === 'boolean') {
      state.can_write = data.can_write;
    } else if (data.mcp_allow_write === false) {
      state.can_write = false;
    }
  }

  async function saveConfig() {
    if (!state.can_write || state.saving) return;
    state.saving = true;
    state.statusMsg = '';
    state.statusKind = '';
    render();
    try {
      await B.callTool('configure_receipt_style', {
        template: state.template,
        accent_color: state.accent_color,
        receipt_footer: state.receipt_footer,
        bill_prefix: state.bill_prefix
      });
      var updated = await B.callTool('update_shop_settings', {
        shop_name: state.shop_name,
        shop_phone: state.shop_phone,
        receipt_footer: state.receipt_footer
      });
      applyPayload(updated);
      state.statusMsg = 'Đã lưu cấu hình cửa hàng & mẫu hoá đơn.';
      state.statusKind = 'ok';
    } catch (err) {
      state.statusMsg = err && err.message ? err.message : 'Lưu cấu hình thất bại';
      state.statusKind = 'err';
    } finally {
      state.saving = false;
      render();
      B.notifySize();
    }
  }

  function renderPreview() {
    var isDark = state.template === 'dark_vip';
    var billNo = (state.bill_prefix || 'HD').toUpperCase() + '0042';
    return el('div', { className: 'receipt-preview' + (isDark ? ' dark-vip' : '') }, [
      el('div', { className: 'rcp-bar', style: { background: state.accent_color } }),
      el('div', { style: { textAlign: 'center', fontWeight: '800', fontSize: '14px' }, text: state.shop_name || 'Pay Personal Shop' }),
      state.shop_phone ? el('div', { style: { textAlign: 'center', fontSize: '11px', opacity: '0.78' }, text: 'ĐT: ' + state.shop_phone }) : null,
      el('div', { className: 'rcp-hr' }),
      el('div', { className: 'rcp-line' }, [
        el('span', { text: 'Mã bill:' }),
        el('strong', { className: 'mono', text: billNo })
      ]),
      el('div', { className: 'rcp-line' }, [
        el('span', { text: 'Cà phê sữa x2' }),
        el('span', { className: 'num', text: '58.000 đ' })
      ]),
      el('div', { className: 'rcp-line' }, [
        el('span', { text: 'Bánh mì pate x1' }),
        el('span', { className: 'num', text: '25.000 đ' })
      ]),
      el('div', { className: 'rcp-hr' }),
      el('div', { className: 'rcp-line', style: { fontWeight: '800', color: state.accent_color } }, [
        el('span', { text: 'TỔNG CỘNG' }),
        el('span', { className: 'num', text: '83.000 đ' })
      ]),
      el('div', { style: { textAlign: 'center', marginTop: '8px', fontSize: '11px', opacity: '0.8' }, text: state.receipt_footer || 'Cảm ơn Quý khách!' })
    ]);
  }

  function render() {
    var root = document.getElementById('app');
    root.textContent = '';

    var readOnly = !state.can_write;

    var header = el('div', { className: 'row', style: { marginBottom: '10px' } }, [
      el('div', {}, [
        el('div', { style: { fontSize: '15px', fontWeight: '800' }, text: 'Xưởng Mẫu hoá đơn & Hồ sơ Shop' }),
        el('div', { className: 'subtle', style: { fontSize: '11.5px' }, text: 'Chọn 1 trong 10 mẫu hoá đơn và màu nhấn thương hiệu' })
      ]),
      readOnly
        ? el('span', { className: 'badge warn', text: 'Chế độ Chỉ đọc (mcp:read)' })
        : el('span', { className: 'badge ok', text: 'Cho phép lưu (mcp:write)' })
    ]);

    var formFields = el('div', { className: 'form-grid' }, [
      el('div', { className: 'field' }, [
        el('label', { text: 'Tên cửa hàng' }),
        el('input', {
          type: 'text',
          className: 'input',
          value: state.shop_name,
          disabled: readOnly,
          onInput: function (e) { state.shop_name = e.target.value; refreshPreviewSlot(); }
        })
      ]),
      el('div', { className: 'field' }, [
        el('label', { text: 'Số điện thoại' }),
        el('input', {
          type: 'text',
          className: 'input',
          value: state.shop_phone,
          disabled: readOnly,
          onInput: function (e) { state.shop_phone = e.target.value; refreshPreviewSlot(); }
        })
      ]),
      el('div', { className: 'field' }, [
        el('label', { text: 'Tiền tố mã bill' }),
        el('input', {
          type: 'text',
          className: 'input mono',
          value: state.bill_prefix,
          disabled: readOnly,
          onInput: function (e) { state.bill_prefix = e.target.value.toUpperCase().slice(0, 10); refreshPreviewSlot(); }
        })
      ]),
      el('div', { className: 'field' }, [
        el('label', { text: 'Lời cảm ơn chân bill' }),
        el('input', {
          type: 'text',
          className: 'input',
          value: state.receipt_footer,
          disabled: readOnly,
          onInput: function (e) { state.receipt_footer = e.target.value; refreshPreviewSlot(); }
        })
      ])
    ]);

    function refreshPreviewSlot() {
      var slot = document.getElementById('rcp-preview-slot');
      if (!slot) return;
      slot.textContent = '';
      slot.appendChild(renderPreview());
    }

    var tplGrid = el('div', { className: 'tpl-grid' }, TEMPLATES.map(function (t) {
      var active = state.template === t.id;
      return el('button', {
        type: 'button',
        className: 'tpl-card' + (active ? ' active' : ''),
        disabled: readOnly,
        onClick: function () {
          state.template = t.id;
          render();
        }
      }, [
        el('span', { className: 'tpl-dot', style: { background: t.accent } }),
        el('div', {}, [
          el('div', { style: { fontWeight: '700', fontSize: '12.5px' }, text: t.name }),
          el('div', { className: 'subtle', style: { fontSize: '11px' }, text: t.desc })
        ])
      ]);
    }));

    var swatchRow = el('div', { className: 'swatches' }, SWATCHES.map(function (sw) {
      var active = state.accent_color.toLowerCase() === sw.hex;
      return el('button', {
        type: 'button',
        className: 'swatch' + (active ? ' active' : ''),
        title: sw.label + ' (' + sw.hex + ')',
        style: { background: sw.hex },
        disabled: readOnly,
        onClick: function () {
          state.accent_color = sw.hex;
          render();
        }
      });
    }));

    var leftPane = el('div', {}, [
      formFields,
      el('div', { style: { marginTop: '12px', fontWeight: '700', fontSize: '12.5px' }, text: '10 Mẫu thiết kế hoá đơn' }),
      tplGrid,
      el('div', { style: { marginTop: '12px', fontWeight: '700', fontSize: '12.5px' }, text: '8 Màu nhấn thương hiệu' }),
      swatchRow,
      el('div', { className: 'row', style: { marginTop: '14px' } }, [
        el('button', {
          type: 'button',
          className: 'btn primary',
          disabled: readOnly || state.saving,
          text: state.saving ? 'Đang lưu...' : 'Lưu cấu hình',
          onClick: saveConfig
        })
      ]),
      state.statusMsg ? el('div', { className: 'status-msg ' + state.statusKind, text: state.statusMsg }) : null
    ]);

    var rightPane = el('div', {}, [
      el('div', { style: { fontWeight: '700', fontSize: '12.5px', marginBottom: '8px' }, text: 'Xem trước hoá đơn' }),
      el('div', { id: 'rcp-preview-slot' }, [renderPreview()])
    ]);

    root.appendChild(el('div', { className: 'card' }, [
      header,
      el('div', { className: 'studio-grid' }, [leftPane, rightPane])
    ]));
  }

  B.onToolResult(function (payload) {
    applyPayload(payload);
    render();
    B.notifySize();
  });

  render();
  B.init();
})();
`;

export function getMcpWidgetHtml(uri: string): string | null {
  switch (uri) {
    case MCP_WIDGET_URIS.qrCheckout:
      return wrapHtmlDocument(
        'Pay Personal — Thẻ VietQR & Đối soát',
        'pay-personal-qr-checkout',
        QR_CHECKOUT_CSS,
        QR_CHECKOUT_SCRIPT,
      );
    case MCP_WIDGET_URIS.dashboard:
      return wrapHtmlDocument(
        'Pay Personal — Bảng Doanh thu 7 ngày',
        'pay-personal-dashboard',
        DASHBOARD_CSS,
        DASHBOARD_SCRIPT,
      );
    case MCP_WIDGET_URIS.shopStudio:
      return wrapHtmlDocument(
        'Pay Personal — Xưởng Mẫu hoá đơn',
        'pay-personal-shop-studio',
        SHOP_STUDIO_CSS,
        SHOP_STUDIO_SCRIPT,
      );
    default:
      return null;
  }
}
