import { findBank } from '../shared/banks';
import type { ParsedTransactionResult } from '../shared/types';
import { extractOrderId, isExplicitNonTransactionNotice } from './parser';

export const DEFAULT_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8';

const AI_TIMEOUT_MS = 4500;

const COMPLETED_TX_VERB_AMOUNT_RE =
  /(?:(?:vừa|vua|đã|da)\s+nhận(?:\s+được|\s+duoc)?|nhận\s+tiền\s+thành\s+công|nhan\s+tien\s+thanh\s+cong|thanh\s+toán\s+thành\s+công|thanh\s+toan\s+thanh\s+cong|chuyển\s+tiền\s+thành\s+công|chuyen\s+tien\s+thanh\s+cong|giao\s+dịch\s+thành\s+công|giao\s+dich\s+thanh\s+cong)\s*:?\s*[+-]?\s*[0-9]/i;

interface AiClassifierPayload {
  is_transaction?: unknown;
  transaction_type?: unknown;
  amount?: unknown;
  bank_name?: unknown;
  bank_code?: unknown;
  account_number?: unknown;
  order_id?: unknown;
  reference_code?: unknown;
  sender_name?: unknown;
  description?: unknown;
  reason?: unknown;
}

export function shouldInvokeAiFallback(
  regexResult: ParsedTransactionResult,
  subject: string,
  text: string,
): boolean {
  const cleanText = (text || '').trim();
  if (!cleanText) return false;
  if (isExplicitNonTransactionNotice(subject, cleanText)) return false;

  // High-confidence regex match requires structural anchors (balance snapshot, +/- sign, or known bank with account/ref/completed verb+amount)
  const hasStructuralAnchor =
    regexResult.balance_after !== null ||
    /[+-]\s*[0-9]/.test(cleanText) ||
    (regexResult.bank_code !== 'OTHER' &&
      (regexResult.account_number !== null ||
        regexResult.reference_code !== null ||
        COMPLETED_TX_VERB_AMOUNT_RE.test(cleanText)));

  if (regexResult.is_transaction && hasStructuralAnchor) {
    return false;
  }

  // Ambiguous positive match (unknown bank, unsigned amount, no balance snapshot) -> verify with AI
  if (regexResult.is_transaction) {
    return true;
  }

  // Regex rejected, but text contains currency/payment cues -> let AI rescue novel app/wallet formats
  const hasMoneyOrPaymentCue =
    /\d[\d.,]*\s*(?:k|đ|d|vnd|vnđ)\b/i.test(cleanText) ||
    /(?:nhận|nhan|chuyển|chuyen|thanh toán|thanh toan|nạp|nap|tiền|tien|số dư|so du|thu hộ|thu ho|giao dịch|giao dich|balance|credit|debit)/i.test(
      cleanText,
    );
  return hasMoneyOrPaymentCue;
}

function extractJsonObject(raw: unknown): AiClassifierPayload | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if ('response' in obj) {
      return extractJsonObject(obj.response);
    }
    return obj as AiClassifierPayload;
  }
  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;

  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as AiClassifierPayload)
      : null;
  } catch {
    return null;
  }
}

export async function classifyWithWorkersAi(params: {
  ai: Ai;
  model?: string;
  sender: string;
  subject: string;
  text: string;
  customPrefixes?: string[];
  fallback: ParsedTransactionResult;
}): Promise<{ result: ParsedTransactionResult; usedAi: boolean; aiReason?: string }> {
  const selectedModel = params.model?.trim() || DEFAULT_AI_MODEL;
  const systemPrompt = [
    'You are a strict Vietnamese banking & e-wallet notification classifier.',
    'Decide whether a notification represents an ACTUAL COMPLETED balance change (money received or money spent/transferred).',
    'Return ONLY a JSON object with keys:',
    '{"is_transaction":boolean,"transaction_type":"credit"|"debit","amount":number,"bank_code":string|null,"bank_name":string|null,"account_number":string|null,"order_id":string|null,"reference_code":string|null,"sender_name":string|null,"description":string|null,"reason":string}',
    'Rules:',
    '- Mark is_transaction=false for bill-due reminders (hóa đơn đến kỳ, chưa thanh toán, chạm để thanh toán), payment requests (yêu cầu chuyển tiền), promos/cashback/card ads (tặng quà, hoàn X% tối đa ...đ/tháng, hoàn tiền lên đến, ưu đãi, xài/mở thẻ Visa Debit nhận ưu đãi, khám phá ngay), OTP, or failed/cancelled transactions.',
    '- Only mark is_transaction=true when money actually entered ("credit") or left ("debit") an account/wallet.',
    '- "amount" must be a positive integer in VND (no dots/commas).',
  ].join('\n');

  const userPrompt = [
    `Sender: ${params.sender || 'Unknown'}`,
    params.subject ? `Subject: ${params.subject}` : null,
    `Message: ${params.text.slice(0, 1400)}`,
  ]
    .filter(Boolean)
    .join('\n');

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const aiRunner = params.ai as unknown as {
      run(model: string, input: Record<string, unknown>): Promise<unknown>;
    };
    const aiPromise = aiRunner.run(selectedModel, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0,
      max_tokens: 256,
      response_format: { type: 'json_object' },
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Workers AI timeout')), AI_TIMEOUT_MS);
    });

    const rawOutput = await Promise.race([aiPromise, timeoutPromise]);
    const data = extractJsonObject(rawOutput);
    if (!data || typeof data.is_transaction !== 'boolean') {
      return { result: params.fallback, usedAi: false };
    }

    const aiReason = typeof data.reason === 'string' ? data.reason.slice(0, 180) : undefined;
    if (!data.is_transaction) {
      return {
        usedAi: true,
        aiReason,
        result: {
          ...params.fallback,
          is_transaction: false,
          amount: 0,
          order_id: null,
        },
      };
    }

    const numericAmt = Math.round(Number(data.amount || 0));
    if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
      return {
        usedAi: true,
        aiReason,
        result: { ...params.fallback, is_transaction: false, amount: 0 },
      };
    }

    const direction = data.transaction_type === 'debit' ? 'debit' : 'credit';
    const bankHint =
      (typeof data.bank_code === 'string' && data.bank_code.trim()) ||
      (typeof data.bank_name === 'string' && data.bank_name.trim()) ||
      params.fallback.bank_code;
    const bank = findBank(bankHint);
    const desc =
      (typeof data.description === 'string' && data.description.trim()) ||
      params.fallback.description ||
      params.text.replace(/\s+/g, ' ').trim().slice(0, 240);
    const rawOrderId = typeof data.order_id === 'string' && data.order_id.trim() ? data.order_id.trim() : null;
    const resolvedOrderId = extractOrderId(desc || params.text, params.customPrefixes, rawOrderId);

    return {
      usedAi: true,
      aiReason,
      result: {
        ...params.fallback,
        is_transaction: true,
        amount: numericAmt,
        transaction_type: direction,
        bank_code: bank?.code || (typeof data.bank_code === 'string' && data.bank_code.trim().toUpperCase()) || params.fallback.bank_code,
        bank_name: bank?.shortName || (typeof data.bank_name === 'string' && data.bank_name.trim()) || params.fallback.bank_name,
        account_number:
          (typeof data.account_number === 'string' && data.account_number.trim()) || params.fallback.account_number,
        sender_name:
          (typeof data.sender_name === 'string' && data.sender_name.trim()) || params.fallback.sender_name,
        reference_code:
          (typeof data.reference_code === 'string' && data.reference_code.trim()) || params.fallback.reference_code,
        order_id: resolvedOrderId,
        description: desc,
      },
    };
  } catch (err) {
    console.warn('[pay-personal] Workers AI fallback error:', err instanceof Error ? err.message : err);
    return { result: params.fallback, usedAi: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
