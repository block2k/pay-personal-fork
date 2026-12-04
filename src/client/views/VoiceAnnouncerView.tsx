import React, { useEffect, useState } from 'react';
import {
  Volume2,
  VolumeX,
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  Printer,
  ShieldCheck,
  Radio,
  Settings,
  Sun,
  FileText,
} from 'lucide-react';
import type { TransactionRecord } from '../../shared/types';
import { formatVND } from '../../shared/vietqr';
import {
  amountToVietnameseWords,
  buildTransactionSpeechText,
  buildTransactionTtsPrompt,
} from '../../shared/vn-speech';
import { api } from '../api';
import {
  getVietnameseVoices,
  pauseSpeech,
  playTingTingSound,
  resumeSpeech,
  seekSpeechSentence,
  skipSpeechSentence,
  speakVietnamese,
  stopSpeech,
  subscribeVietnameseVoices,
  unlockAudioEngine,
  useSpeechPlayer,
  type NativeVoiceOption,
} from '../audio';
import { useToast } from '../components/Toast';
import {
  loadVoicePrefs,
  saveVoicePrefs,
  VOICE_PREFS_EVENT,
  type RealtimeStatus,
  type VoicePrefs,
} from '../realtime';
import { BankBadge, formatShortDateTime } from './DashboardView';
import type { SettingsSection } from './SettingsView';

export function VoiceAnnouncerView({
  refreshTrigger = 0,
  realtimeStatus,
  lastRealtimeTx,
  googleTtsConfigured = false,
  onPrintTransaction,
  onOpenSettings,
}: {
  refreshTrigger?: number;
  realtimeStatus: RealtimeStatus;
  lastRealtimeTx: TransactionRecord | null;
  googleTtsConfigured?: boolean;
  onPrintTransaction: (tx: TransactionRecord) => void;
  onOpenSettings?: (section?: SettingsSection) => void;
}) {
  const [prefs, setPrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [nativeVoices, setNativeVoices] = useState<NativeVoiceOption[]>(() => getVietnameseVoices());
  const player = useSpeechPlayer();
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [recentTxs, setRecentTxs] = useState<TransactionRecord[]>([]);
  const [sampleAmount, setSampleAmount] = useState(284416);
  const [sampleBank, setSampleBank] = useState('MoMo');
  const [sampleOrder, setSampleOrder] = useState('DH1024');
  const [customArticleText, setCustomArticleText] = useState(
    'Xin chào quý khách. Hệ thống loa đọc tiền về đã nâng cấp công nghệ tách câu tiếng Việt thông minh. Vui lòng quét mã VietQR tại quầy để thanh toán nhanh chóng!',
  );
  const [readingReport, setReadingReport] = useState(false);
  const { notify } = useToast();

  const updatePrefs = (patch: Partial<VoicePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  };

  useEffect(() => {
    const onExternalPrefs = (e: Event) => {
      const custom = e as CustomEvent<VoicePrefs>;
      if (custom.detail) setPrefs(custom.detail);
    };
    window.addEventListener(VOICE_PREFS_EVENT, onExternalPrefs);
    const unsubVoices = subscribeVietnameseVoices(setNativeVoices);
    return () => {
      window.removeEventListener(VOICE_PREFS_EVENT, onExternalPrefs);
      unsubVoices();
    };
  }, []);

  useEffect(() => {
    void api
      .listTransactions({ page: 1, limit: 15 })
      .then((res) => setRecentTxs(res.data))
      .catch(() => {});
  }, [refreshTrigger, lastRealtimeTx?.id]);

  const handleActivateSpeaker = async () => {
    await unlockAudioEngine();
    setAudioUnlocked(true);
    updatePrefs({ chimeEnabled: true, voiceEnabled: true });

    const navWithWakeLock = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release: () => Promise<void>;
          addEventListener?: (e: string, cb: () => void) => void;
        }>;
      };
    };
    if (navWithWakeLock.wakeLock?.request) {
      try {
        const sentinel = await navWithWakeLock.wakeLock.request('screen');
        setWakeLockActive(true);
        sentinel.addEventListener?.('release', () => setWakeLockActive(false));
      } catch {
        // Wake lock not permitted or unsupported
      }
    }

    speakVietnamese('Loa thông báo tiền về đã sẵn sàng', {
      rate: prefs.rate,
      pitch: prefs.pitch,
      volume: prefs.volume,
      voicePreset: prefs.voicePreset,
      engineMode: prefs.engineMode,
      nativeVoiceURI: prefs.nativeVoiceURI,
      playChimeFirst: true,
      interruptCurrent: true,
    });
    notify('Đã bật loa đọc tiền về tiếng Việt');
  };

  const handleTestSpeak = async () => {
    await unlockAudioEngine();
    setAudioUnlocked(true);
    const ttsPrompt = buildTransactionTtsPrompt(
      {
        amount: sampleAmount,
        transaction_type: 'credit',
        bank_name: sampleBank,
        order_id: sampleOrder,
      },
      { includeBank: prefs.includeBank, includeOrder: prefs.includeOrder },
    );
    if (prefs.voiceEnabled) {
      speakVietnamese(ttsPrompt, {
        rate: prefs.rate,
        pitch: prefs.pitch,
        volume: prefs.volume,
        voicePreset: prefs.voicePreset,
        engineMode: prefs.engineMode,
        nativeVoiceURI: prefs.nativeVoiceURI,
        playChimeFirst: prefs.chimeEnabled,
        interruptCurrent: true,
      });
    } else if (prefs.chimeEnabled) {
      playTingTingSound(prefs.volume);
    }
  };

  const handleSpeakArticle = async (textToRead: string, chimeFirst = false) => {
    await unlockAudioEngine();
    setAudioUnlocked(true);
    speakVietnamese(textToRead, {
      rate: prefs.rate,
      pitch: prefs.pitch,
      volume: prefs.volume,
      voicePreset: prefs.voicePreset,
      engineMode: prefs.engineMode,
      nativeVoiceURI: prefs.nativeVoiceURI,
      playChimeFirst: chimeFirst,
      interruptCurrent: true,
    });
  };

  const handleSpeakDailyReport = async () => {
    setReadingReport(true);
    try {
      const res = await api.dashboard();
      const d = res.data;
      const lines = [
        `Báo cáo doanh thu hôm nay: Có tổng cộng ${d.today_count} giao dịch.`,
        `Tổng tiền vào là ${amountToVietnameseWords(d.today_credit)}.`,
        d.today_debit > 0
          ? `Tổng tiền ra là ${amountToVietnameseWords(d.today_debit)}.`
          : 'Không có khoản chi nào trong ngày.',
      ];
      if (d.account_summaries.length > 0) {
        const topAcc = d.account_summaries[0];
        if (topAcc.latest_balance !== null) {
          lines.push(
            `Số dư tài khoản ${topAcc.bank_name} hiện tại là ${amountToVietnameseWords(topAcc.latest_balance)}.`,
          );
        }
      }
      const reportText = lines.join(' ');
      setCustomArticleText(reportText);
      await handleSpeakArticle(reportText, prefs.chimeEnabled);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tải báo cáo hôm nay', 'error');
    } finally {
      setReadingReport(false);
    }
  };

  const replayTransaction = async (tx: TransactionRecord) => {
    await unlockAudioEngine();
    setAudioUnlocked(true);
    const ttsPrompt = buildTransactionTtsPrompt(tx, {
      includeBank: prefs.includeBank,
      includeOrder: prefs.includeOrder,
    });
    speakVietnamese(ttsPrompt, {
      rate: prefs.rate,
      pitch: prefs.pitch,
      volume: prefs.volume,
      voicePreset: prefs.voicePreset,
      engineMode: prefs.engineMode,
      nativeVoiceURI: prefs.nativeVoiceURI,
      playChimeFirst: prefs.chimeEnabled,
      interruptCurrent: true,
    });
  };

  const sampleSentence = buildTransactionSpeechText(
    {
      amount: sampleAmount,
      transaction_type: 'credit',
      bank_name: sampleBank,
      order_id: sampleOrder,
    },
    { includeBank: prefs.includeBank, includeOrder: prefs.includeOrder },
  );

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>Loa đọc tiền về</h1>
          <p>
            Phát tiếng chuông và đọc rõ số tiền vừa nhận bằng giọng tiếng Việt tự nhiên ngay khi khách chuyển khoản.
          </p>
        </div>
        <div className="header-actions">
          <span className={`rt-badge rt-${realtimeStatus}`}>
            <Radio size={13} aria-hidden="true" />
            <span>
              {realtimeStatus === 'live'
                ? 'Đang nhận trực tiếp'
                : realtimeStatus === 'connecting'
                  ? 'Đang kết nối...'
                  : 'Tạm ngắt kết nối'}
            </span>
          </span>
        </div>
      </header>

      {/* Activation Banner */}
      <section className="panel" style={{ marginBottom: 18 }}>
        <div
          className="panel-body"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="brand-mark" style={{ width: 42, height: 42 }} aria-hidden="true">
              {prefs.voiceEnabled || prefs.chimeEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '15px' }}>
                {audioUnlocked && (prefs.voiceEnabled || prefs.chimeEnabled)
                  ? 'Loa báo tiền về đang hoạt động'
                  : 'Bấm kích hoạt loa để trình duyệt cho phép phát tiếng tự động'}
              </div>
              <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', marginTop: 2 }}>
                Mở trang này trên điện thoại, máy tính bảng hoặc máy tính tại quầy để nghe đọc số tiền ngay khi có khách chuyển khoản.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {wakeLockActive && (
              <span className="badge badge-success">
                <Sun size={12} aria-hidden="true" />
                <span>Giữ màn hình sáng</span>
              </span>
            )}
            <button type="button" className="btn btn-primary" onClick={() => void handleActivateSpeaker()}>
              <Volume2 size={15} aria-hidden="true" />
              <span>{audioUnlocked ? 'Đang bật loa · Nghe lại' : 'Bật Loa Báo Tiền Về'}</span>
            </button>
          </div>
        </div>
      </section>

      <div className="grid-2">
        {/* Left: Voice Settings & Test */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Cấu hình loa hiện tại</h2>
                <p className="panel-sub">Cài đặt chi tiết chuông, giọng Google và âm lượng được quản lý tập trung tại Cài đặt.</p>
              </div>
              {onOpenSettings && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenSettings('alerts')}
                >
                  <Settings size={13} aria-hidden="true" />
                  <span>Tuỳ chỉnh tại Cài đặt →</span>
                </button>
              )}
            </div>

            <div className="panel-body">
              <div className="ledger-table">
                <div className="ledger-cell">
                  <span className="ledger-label">Cách phát giọng đọc</span>
                  <div className="ledger-val">
                    <span className="badge badge-brand">
                      {prefs.engineMode === 'native'
                        ? 'Giọng trên thiết bị'
                        : prefs.engineMode === 'cloud'
                          ? 'Giọng đọc Google'
                          : 'Tự động kết hợp'}
                    </span>
                  </div>
                </div>
                <div className="ledger-cell">
                  <span className="ledger-label">Chuông &amp; Đọc tiền</span>
                  <div className="ledger-val" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className={prefs.chimeEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                      {prefs.chimeEnabled ? 'Chuông Bật' : 'Chuông Tắt'}
                    </span>
                    <span className={prefs.voiceEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                      {prefs.voiceEnabled ? 'Giọng Bật' : 'Giọng Tắt'}
                    </span>
                  </div>
                </div>
                <div className="ledger-cell">
                  <span className="ledger-label">Giọng có sẵn trên máy</span>
                  <div className="ledger-val mono" style={{ fontSize: '12px' }}>
                    {nativeVoices.length > 0 ? `${nativeVoices.length} giọng tiếng Việt` : 'Dùng giọng Google trực tuyến'}
                    {googleTtsConfigured ? ' · Cao cấp' : ''}
                  </div>
                </div>
                <div className="ledger-cell">
                  <span className="ledger-label">Tốc độ · Cao độ · Âm lượng</span>
                  <div className="ledger-val mono" style={{ fontSize: '12.5px' }}>
                    {prefs.rate.toFixed(2)}x · {prefs.pitch.toFixed(2)} · {Math.round(prefs.volume * 100)}%
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Interactive ReaderController + Live Sentence/Word Boundary Highlight */}
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Điều khiển phát giọng đọc</h2>
                <p className="panel-sub">
                  Hỗ trợ tạm dừng, đọc tiếp, quay lại câu trước và tự động tô sáng từng chữ đang đọc.
                </p>
              </div>
              <span
                className={
                  player.status === 'playing'
                    ? 'badge badge-success'
                    : player.status === 'paused'
                      ? 'badge badge-brand'
                      : 'badge badge-neutral'
                }
              >
                {player.status === 'playing'
                  ? 'Đang đọc'
                  : player.status === 'paused'
                    ? 'Đang tạm dừng'
                    : player.status === 'loading'
                      ? 'Đang chuẩn bị giọng...'
                      : 'Đang chờ'}
              </span>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {player.status === 'paused' ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={resumeSpeech}>
                    <Play size={13} aria-hidden="true" />
                    <span>Tiếp tục</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={player.status !== 'playing'}
                    onClick={pauseSpeech}
                  >
                    <Pause size={13} aria-hidden="true" />
                    <span>Tạm dừng</span>
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={player.sentences.length <= 1 || player.sentenceIndex <= 0}
                  onClick={() => skipSpeechSentence(-1)}
                >
                  <SkipBack size={13} aria-hidden="true" />
                  <span>Câu trước</span>
                </button>

                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={player.sentences.length <= 1 || player.sentenceIndex >= player.sentences.length - 1}
                  onClick={() => skipSpeechSentence(1)}
                >
                  <SkipForward size={13} aria-hidden="true" />
                  <span>Câu tiếp</span>
                </button>

                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={player.status === 'idle'}
                  onClick={stopSpeech}
                >
                  <Square size={13} aria-hidden="true" />
                  <span>Dừng hẳn</span>
                </button>
              </div>

              {player.sentences.length > 0 && (
                <div
                  className="flat-well"
                  role="region"
                  aria-label="Tiến trình đọc từng câu"
                  style={{ display: 'flex', flexDirection: 'column', gap: 6, lineHeight: 1.6, fontSize: '13.5px' }}
                >
                  {player.activeVoiceLabel && (
                    <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                      Giọng đang phát: <span className="mono">{player.activeVoiceLabel}</span> · Câu{' '}
                      {player.sentenceIndex + 1}/{player.sentences.length}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {player.sentences.map((sent, idx) => {
                      const isCurrent = idx === player.sentenceIndex;
                      const showWordHighlight =
                        isCurrent &&
                        player.wordCharIndex >= 0 &&
                        player.wordCharLength > 0 &&
                        player.wordCharIndex < sent.length;
                      const beforeWord = showWordHighlight ? sent.slice(0, player.wordCharIndex) : '';
                      const activeWord = showWordHighlight
                        ? sent.slice(player.wordCharIndex, player.wordCharIndex + player.wordCharLength)
                        : '';
                      const afterWord = showWordHighlight
                        ? sent.slice(player.wordCharIndex + player.wordCharLength)
                        : '';
                      return (
                        <button
                          key={`${idx}-${sent.slice(0, 12)}`}
                          type="button"
                          onClick={() => seekSpeechSentence(idx)}
                          style={{
                            textAlign: 'left',
                            border: 'none',
                            background: isCurrent ? 'var(--brand-soft)' : 'transparent',
                            color: isCurrent ? 'var(--brand-ink)' : 'var(--ink-secondary)',
                            fontWeight: isCurrent ? 600 : 400,
                            padding: '5px 8px',
                            borderRadius: 6,
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            fontSize: 'inherit',
                          }}
                        >
                          {showWordHighlight ? (
                            <>
                              {beforeWord}
                              <mark
                                style={{
                                  background: 'var(--brand)',
                                  color: '#ffffff',
                                  padding: '0 4px',
                                  borderRadius: 4,
                                }}
                              >
                                {activeWord}
                              </mark>
                              {afterWord}
                            </>
                          ) : (
                            sent
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Nghe thử đọc số tiền &amp; Báo cáo nhiều câu</h2>
                <p className="panel-sub">Kiểm tra âm lượng, đọc báo cáo doanh thu hôm nay hoặc bất kỳ thông báo tiếng Việt dài nào.</p>
              </div>
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Số tiền mẫu (VND)</span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    className="input mono"
                    value={sampleAmount}
                    onChange={(e) => setSampleAmount(Math.max(0, Number(e.target.value)))}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Ngân hàng / Ví</span>
                  <input
                    className="input"
                    value={sampleBank}
                    onChange={(e) => setSampleBank(e.target.value)}
                  />
                </label>
              </div>

              <label className="field">
                <span className="field-label">Mã đơn hàng (tuỳ chọn)</span>
                <input
                  className="input mono"
                  value={sampleOrder}
                  onChange={(e) => setSampleOrder(e.target.value)}
                />
              </label>

              <div className="flat-well" style={{ fontSize: '13.5px', lineHeight: 1.55 }}>
                <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginBottom: 4 }}>Câu sẽ đọc:</div>
                <strong>"{sampleSentence}"</strong>
                <div style={{ fontSize: '12px', color: 'var(--emerald-ink)', marginTop: 4 }}>
                  Số tiền bằng chữ: {amountToVietnameseWords(sampleAmount)}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={() => void handleTestSpeak()}>
                  <Play size={14} aria-hidden="true" />
                  <span>Nghe thử ngay</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    void unlockAudioEngine();
                    playTingTingSound(prefs.volume);
                  }}
                >
                  <span>Chỉ thử chuông Ting Ting</span>
                </button>
              </div>

              <hr className="section-divider" />

              <label className="field">
                <span className="field-label">Đọc thử lời chào hoặc thông báo dài tại quầy</span>
                <textarea
                  className="textarea"
                  rows={3}
                  value={customArticleText}
                  onChange={(e) => setCustomArticleText(e.target.value)}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={!customArticleText.trim()}
                  onClick={() => void handleSpeakArticle(customArticleText, false)}
                >
                  <Play size={13} aria-hidden="true" />
                  <span>Đọc đoạn văn trên</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={readingReport}
                  onClick={() => void handleSpeakDailyReport()}
                >
                  <FileText size={13} aria-hidden="true" />
                  <span>{readingReport ? 'Đang tổng hợp...' : 'Đọc tổng kết doanh thu hôm nay'}</span>
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Right: Recent Transactions with Replay & Print */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Giao dịch gần đây &amp; đọc lại</h2>
              <p className="panel-sub">Tự động cập nhật ngay khi có tiền vào tài khoản.</p>
            </div>
            <span className="badge badge-neutral">
              <ShieldCheck size={12} aria-hidden="true" />
              <span>{recentTxs.length} giao dịch</span>
            </span>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {recentTxs.length === 0 ? (
              <div className="empty-state">
                <h3>Chưa có giao dịch nào</h3>
                <p>Khi có tiền về qua Email hoặc thông báo điện thoại, giao dịch sẽ hiện tại đây và phát loa ngay.</p>
              </div>
            ) : (
              recentTxs.map((tx) => {
                const dt = formatShortDateTime(tx.transaction_date);
                const isDebit = tx.transaction_type === 'debit';
                return (
                  <div key={tx.id} className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <BankBadge code={tx.bank_code} name={tx.bank_name} />
                        <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                          {dt.time} · {dt.date}
                        </span>
                      </div>
                      <strong className={isDebit ? 'amount-debit mono' : 'amount-credit mono'} style={{ fontSize: '15px' }}>
                        {isDebit ? '-' : '+'}
                        {formatVND(tx.amount)}
                      </strong>
                    </div>

                    <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                      {buildTransactionSpeechText(tx, {
                        includeBank: prefs.includeBank,
                        includeOrder: prefs.includeOrder,
                      })}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        {tx.order_id ? `Mã đơn: ${tx.order_id}` : tx.description?.slice(0, 48) || '—'}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn btn-sm" onClick={() => void replayTransaction(tx)}>
                          <Volume2 size={13} aria-hidden="true" />
                          <span>Đọc lại</span>
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => onPrintTransaction(tx)}>
                          <Printer size={13} aria-hidden="true" />
                          <span>In hoá đơn</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
