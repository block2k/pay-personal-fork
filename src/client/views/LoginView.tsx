import React, { useEffect, useRef, useState } from 'react';
import {
  Lock,
  ShieldCheck,
  ArrowRight,
  Smartphone,
  QrCode,
  Bell,
  Eye,
  EyeOff,
  AlertTriangle,
  Sun,
  Moon,
} from 'lucide-react';
import { api } from '../api';
import { CopyButton, useToast } from '../components/Toast';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        opts: {
          sitekey: string;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              width?: number;
              locale?: string;
            },
          ) => void;
          cancel?: () => void;
        };
      };
    };
  }
}

interface LoginViewProps {
  appTitle: string;
  passwordConfigured: boolean;
  turnstileSiteKey?: string | null;
  generatedPassword?: string | null;
  googleAuthEnabled?: boolean;
  googleClientId?: string | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onDismissGeneratedPassword?: () => void;
  onSuccess: () => void;
}

export function LoginView({
  appTitle,
  passwordConfigured,
  turnstileSiteKey,
  generatedPassword = null,
  googleAuthEnabled = false,
  googleClientId = null,
  theme = 'light',
  onToggleTheme,
  onDismissGeneratedPassword,
  onSuccess,
}: LoginViewProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showBootstrapPassword, setShowBootstrapPassword] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [error, setError] = useState('');
  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const claimedBootstrapRef = useRef(false);
  const turnstileTokenRef = useRef(turnstileToken);
  const turnstileSiteKeyRef = useRef(turnstileSiteKey);
  const onSuccessRef = useRef(onSuccess);
  const { notify } = useToast();
  const notifyRef = useRef(notify);

  turnstileTokenRef.current = turnstileToken;
  turnstileSiteKeyRef.current = turnstileSiteKey;
  onSuccessRef.current = onSuccess;
  notifyRef.current = notify;

  const canUseGoogle = Boolean(googleAuthEnabled && googleClientId && googleClientId.trim());

  const claimBootstrapOnce = () => {
    if (claimedBootstrapRef.current) return;
    claimedBootstrapRef.current = true;
    void api.claimBootstrapPassword().catch(() => {
      claimedBootstrapRef.current = false;
    });
  };

  useEffect(() => {
    if (generatedPassword) {
      setPassword(generatedPassword);
      const timer = window.setTimeout(() => {
        claimBootstrapOnce();
      }, 200);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [generatedPassword]);

  useEffect(() => {
    if (!turnstileSiteKey) {
      setTurnstileToken('');
      return;
    }

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !widgetContainerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = window.turnstile.render(widgetContainerRef.current, {
        sitekey: turnstileSiteKey,
        action: 'login',
        theme: theme === 'dark' ? 'dark' : 'light',
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existing = document.querySelector<HTMLScriptElement>('script[data-cf-turnstile="1"]');
      if (existing) {
        existing.addEventListener('load', renderWidget, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.cfTurnstile = '1';
        script.addEventListener('load', renderWidget, { once: true });
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = undefined;
      }
    };
  }, [turnstileSiteKey, theme]);

  useEffect(() => {
    const clientId = googleClientId?.trim() || '';
    if (!googleAuthEnabled || !clientId) {
      setGoogleReady(false);
      return;
    }

    let cancelled = false;

    const handleGoogleCredential = async (response: { credential?: string }) => {
      const credential = response?.credential?.trim() || '';
      if (!credential) {
        setError('Không nhận được mã xác thực từ Google. Vui lòng thử lại.');
        return;
      }
      if (turnstileSiteKeyRef.current && !turnstileTokenRef.current) {
        setError('Vui lòng bấm ô xác minh bảo mật trước khi đăng nhập bằng Google.');
        return;
      }
      setLoading(true);
      setError('');
      try {
        await api.loginWithGoogle(credential, turnstileTokenRef.current || undefined);
        notifyRef.current('Đăng nhập bằng Google thành công');
        onSuccessRef.current();
      } catch (err) {
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current);
          setTurnstileToken('');
        }
        setError(
          err instanceof Error
            ? err.message
            : 'Đăng nhập Google thất bại hoặc email chưa được cấp quyền quản trị.',
        );
      } finally {
        setLoading(false);
      }
    };

    const initGoogleButton = () => {
      const gsi = window.google?.accounts?.id;
      const container = googleBtnRef.current;
      if (cancelled || !gsi || !container) return;
      container.innerHTML = '';
      gsi.initialize({
        client_id: clientId,
        callback: (res) => {
          void handleGoogleCredential(res);
        },
        auto_select: false,
      });
      const targetWidth = Math.min(360, Math.max(240, container.clientWidth || 320));
      gsi.renderButton(container, {
        theme: theme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'rectangular',
        width: targetWidth,
        locale: 'vi',
      });
      setGoogleReady(true);
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
    } else {
      const existing = document.querySelector<HTMLScriptElement>('script[data-google-gsi="1"]');
      if (existing) {
        existing.addEventListener('load', initGoogleButton, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.googleGsi = '1';
        script.addEventListener('load', initGoogleButton, { once: true });
        script.addEventListener(
          'error',
          () => {
            if (!cancelled) {
              setGoogleReady(false);
            }
          },
          { once: true },
        );
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      window.google?.accounts?.id?.cancel?.();
    };
  }, [googleAuthEnabled, googleClientId, theme]);

  const secretCmd = 'pnpm exec wrangler secret put ADMIN_PASSWORD';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    if (turnstileSiteKey && !turnstileToken) {
      setError('Vui lòng bấm ô xác minh bảo mật trước khi đăng nhập.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await api.login(password, turnstileToken || undefined);
      notify('Đăng nhập thành công');
      onSuccess();
    } catch (err) {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken('');
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Mật khẩu chưa đúng hoặc kết nối mạng bị gián đoạn.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-screen">
      <div className="login-shell">
        <section className="login-brand-pane" aria-label="Giới thiệu tính năng">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 11, marginBottom: 18 }}>
              <span className="brand-mark" aria-hidden="true">
                <ShieldCheck size={19} strokeWidth={2.1} />
              </span>
              <div>
                <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#ffffff' }}>
                  {appTitle}
                </h1>
                <div className="brand-sub">Quản lý biến động số dư &amp; báo đơn cá nhân</div>
              </div>
            </div>

            <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#cbd5e1', lineHeight: 1.6 }}>
              Tự động ghi sổ mọi khoản tiền vào, tiền ra từ điện thoại hoặc Email ngân hàng — riêng tư, miễn phí và không qua trung gian.
            </p>

            <div className="login-feature-list">
              <div className="login-feature-item">
                <span className="login-feature-icon" aria-hidden="true">
                  <Smartphone size={15} />
                </span>
                <div>
                  <strong>Nhận thông báo từ iPhone, Android &amp; Gmail</strong>
                  <span>Tự bóc tách số tiền, số dư cuối, mã giao dịch và nội dung chuyển khoản.</span>
                </div>
              </div>
              <div className="login-feature-item">
                <span className="login-feature-icon" aria-hidden="true">
                  <QrCode size={15} />
                </span>
                <div>
                  <strong>Tạo mã VietQR kèm mã đơn hàng</strong>
                  <span>Sao chép hoặc chia sẻ ảnh QR ngay cho khách qua Zalo, Messenger, Telegram.</span>
                </div>
              </div>
              <div className="login-feature-item">
                <span className="login-feature-icon" aria-hidden="true">
                  <Bell size={15} />
                </span>
                <div>
                  <strong>Báo tin Telegram &amp; tự xác nhận đơn hàng</strong>
                  <span>Gửi thông báo ngay sang Web bán hàng WordPress, Google Sheets hoặc nhóm chat.</span>
                </div>
              </div>
            </div>
          </div>

          <div className="login-badge-strip" aria-label="Ưu điểm nổi bật">
            <span className="rail-pill">Riêng tư 100%</span>
            <span className="rail-pill">40+ Ngân hàng VN</span>
            <span className="rail-pill">Lưu trữ an toàn</span>
          </div>
        </section>

        <section className="login-form-pane">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h2>Đăng nhập quản lý</h2>
            {onToggleTheme && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
                title={theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
              >
                {theme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              </button>
            )}
          </div>
          <p>Nhập mật khẩu quản trị của bạn để mở sổ giao dịch và cấu hình.</p>

          {generatedPassword && (
            <div className="notice notice-warning" style={{ flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
                  <span>Mật khẩu quản lý lần đầu (chỉ hiển thị 1 lần duy nhất)</span>
                </div>
                {onDismissGeneratedPassword && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      claimBootstrapOnce();
                      onDismissGeneratedPassword();
                    }}
                  >
                    Đã lưu, ẩn đi
                  </button>
                )}
              </div>
              <span style={{ fontSize: '12.5px', lineHeight: 1.45 }}>
                Hệ thống vừa tạo mật khẩu lần đầu và tự điền bên dưới để bạn vào ngay. Hãy bấm Chép để lưu lại — khi tải lại trang, mật khẩu này sẽ tự ẩn vĩnh viễn để bảo mật.
              </span>
              <div className="copy-row" style={{ width: '100%' }}>
                <div className="input-with-action" style={{ flex: 1 }}>
                  <input
                    readOnly
                    type={showBootstrapPassword ? 'text' : 'password'}
                    className="input mono"
                    style={{ paddingRight: 38 }}
                    value={generatedPassword}
                    aria-label="Mật khẩu quản trị được tạo sẵn"
                  />
                  <button
                    type="button"
                    className="input-trailing-btn"
                    onClick={() => setShowBootstrapPassword((v) => !v)}
                    aria-label={showBootstrapPassword ? 'Ẩn mật khẩu tạo sẵn' : 'Hiện mật khẩu tạo sẵn'}
                    title={showBootstrapPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    {showBootstrapPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                  </button>
                </div>
                <span onClickCapture={claimBootstrapOnce} style={{ display: 'inline-flex' }}>
                  <CopyButton value={generatedPassword} label="mật khẩu quản trị" text="Chép" size="sm" />
                </span>
              </div>
            </div>
          )}

          {!passwordConfigured && !generatedPassword && (
            <div className="notice notice-warning" style={{ flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>Chưa tạo mật khẩu đăng nhập lần đầu</span>
              </div>
              <span style={{ fontSize: '12.5px', lineHeight: 1.45 }}>
                Nhờ người cài đặt chạy lệnh dưới đây một lần để đặt mật khẩu quản lý:
              </span>
              <div className="copy-row" style={{ width: '100%' }}>
                <input readOnly className="input mono" value={secretCmd} aria-label="Lệnh cấu hình mật khẩu" />
                <CopyButton value={secretCmd} label="lệnh đặt mật khẩu" text="Chép" size="sm" />
              </div>
            </div>
          )}

          {canUseGoogle && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
              <div
                ref={googleBtnRef}
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  minHeight: 42,
                  alignItems: 'center',
                }}
              >
                {!googleReady && (
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                    Đang tải nút đăng nhập Google...
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }} aria-hidden="true">
                <div style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
                <span style={{ fontSize: '12px', color: 'var(--ink-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  hoặc dùng mật khẩu quản trị
                </span>
                <div style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
              </div>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            autoComplete="on"
            style={{ display: 'flex', flexDirection: 'column', gap: 15 }}
          >
            <input
              type="text"
              name="username"
              autoComplete="username"
              defaultValue="admin"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              readOnly
            />

            <div className="field">
              <label htmlFor="admin-password-input" className="field-label">
                Mật khẩu quản trị
              </label>
              <div className="input-with-action">
                <Lock size={15} className="input-leading-icon" aria-hidden="true" />
                <input
                  id="admin-password-input"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="input"
                  style={{ paddingLeft: 34, paddingRight: 38 }}
                  placeholder="Nhập mật khẩu của bạn..."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  required
                />
                <button
                  type="button"
                  className="input-trailing-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {turnstileSiteKey && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <div ref={widgetContainerRef} />
              </div>
            )}

            {error && (
              <div role="alert" className="notice notice-danger" style={{ marginBottom: 0, padding: '10px 12px' }}>
                <span style={{ fontSize: '13px', fontWeight: 500 }}>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', height: 42 }}
              disabled={loading || !passwordConfigured}
            >
              <span>{loading ? 'Đang đăng nhập...' : 'Vào trang quản lý'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
