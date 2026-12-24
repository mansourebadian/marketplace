import { z } from 'zod';

const tokenResponseSchema = z.object({ status: z.number(), token: z.string().min(1).max(512).optional(), errorCode: z.union([z.string(), z.number()]).optional(), errorDesc: z.string().max(1000).optional() });

export class SepTokenRejectedError extends Error {
  constructor(public readonly code: string | undefined, public readonly description: string | undefined) {
    super('Gateway rejected token request');
    this.name = 'SepTokenRejectedError';
  }
}

export class SepNetworkError extends Error {
  constructor(cause: unknown) {
    super('Gateway response was not received', { cause });
    this.name = 'SepNetworkError';
  }
}

export class SepGatewayHttpError extends Error {
  constructor(public readonly status: number) {
    super('Gateway request failed');
    this.name = 'SepGatewayHttpError';
  }
}
const verifyResponseSchema = z.object({
  Success: z.boolean(),
  ResultCode: z.number().int(),
  TransactionDetail: z.object({
    RefNum: z.string().min(1),
    TerminalNumber: z.number().int().safe(),
    OrginalAmount: z.number().int().safe(),
  }).optional(),
});

export type SepConfig = {
  terminalId: string;
  tokenUrl: string;
  verifyUrl: string;
  paymentUrl: string;
  callbackUrl: string;
};

export type SepTestConfig = SepConfig;

export type SepCallback = {
  reservationNumber: string;
  terminalId: string;
  state: string;
  referenceNumber: string | null;
};

export type SepVerificationDiagnostic = {
  resultCode: number;
  success: boolean;
  referenceMatches: boolean;
  terminalMatches: boolean;
  amountMatches: boolean;
};

export function parseSepCallback(form: FormData): SepCallback | null {
  const fields = [...form.entries()];
  if (['ResNum', 'TerminalId', 'State', 'RefNum'].some(name => fields.filter(([key]) => key.toLowerCase() === name.toLowerCase()).length > 1)) return null;
  const read = (name: string) => {
    const matches = fields.filter(([key]) => key.toLowerCase() === name.toLowerCase());
    return matches.length === 1 && typeof matches[0][1] === 'string' ? matches[0][1] : null;
  };
  const reservationNumber = read('ResNum');
  const terminalId = read('TerminalId');
  const state = read('State');
  const referenceNumber = read('RefNum');
  if (!reservationNumber || !/^[A-Za-z0-9_-]{1,36}$/.test(reservationNumber)) return null;
  if (!terminalId || !/^[1-9][0-9]{0,14}$/.test(terminalId)) return null;
  if (!state || state.length > 100 || (state === 'OK' && (!referenceNumber || referenceNumber.length > 100))) return null;
  if (referenceNumber && referenceNumber.length > 100) return null;
  return { reservationNumber, terminalId, state, referenceNumber };
}

export function sepProductionConfig(env: Record<string, string | undefined> = process.env): SepConfig | null {
  if (env.SEP_PRODUCTION_ENABLED !== '1') return null;
  const terminalId = env.SEP_PRODUCTION_TERMINAL_ID ?? '';
  if (!/^[1-9][0-9]{0,14}$/.test(terminalId) || !env.SEP_PRODUCTION_CALLBACK_URL) return null;
  try {
    const callback = new URL(env.SEP_PRODUCTION_CALLBACK_URL);
    if (callback.protocol !== 'https:' || callback.username || callback.password || callback.search || callback.hash) return null;
    return {
      terminalId,
      tokenUrl: 'https://sep.shaparak.ir/OnlinePG/OnlinePG',
      verifyUrl: 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/VerifyTransaction',
      paymentUrl: 'https://sep.shaparak.ir/OnlinePG/OnlinePG',
      callbackUrl: callback.href,
    };
  } catch { return null; }
}

export function sepTestConfig(env: Record<string, string | undefined> = process.env): SepTestConfig | null {
  if (env.SEP_TEST_ENABLED !== '1') return null;
  const terminalId = env.SEP_TEST_TERMINAL_ID ?? '';
  const values = [env.SEP_TEST_TOKEN_URL, env.SEP_TEST_VERIFY_URL, env.SEP_TEST_PAYMENT_URL, env.SEP_TEST_CALLBACK_URL];
  if (!/^[1-9][0-9]{0,14}$/.test(terminalId) || !values.every(Boolean)) return null;
  try {
    const [token, verify, payment, callback] = values.map(value => new URL(value!));
    if ([token, verify, payment, callback].some(url => url.protocol !== 'https:' || url.username || url.password || url.hash)) return null;
    if ([token, verify, payment].some(url => url.hostname === 'sep.shaparak.ir')) return null;
    if (callback.search) return null;
    return { terminalId, tokenUrl: token.href, verifyUrl: verify.href, paymentUrl: payment.href, callbackUrl: callback.href };
  } catch { return null; }
}

export function tomanToRial(amount: number): number {
  if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(amount * 10)) throw new Error('Invalid payment amount');
  return amount * 10;
}

async function postJson(url: string, body: object, fetcher: typeof fetch) {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw new SepNetworkError(error);
  }
  if (!response.ok) throw new SepGatewayHttpError(response.status);
  return response.json() as Promise<unknown>;
}

export async function requestSepToken(config: SepConfig, purchaseId: string, amountRial: number, fetcher: typeof fetch = fetch, transactionKey?: string): Promise<string> {
  if (!/^[A-Za-z0-9_-]{1,36}$/.test(purchaseId) || !Number.isSafeInteger(amountRial) || amountRial <= 0) throw new Error('Invalid payment request');
  const response = tokenResponseSchema.parse(await postJson(config.tokenUrl, { action: 'token', TerminalId: config.terminalId, Amount: amountRial, ResNum: purchaseId, RedirectUrl: config.callbackUrl, ...(transactionKey ? { TxnRandomSessionKey: transactionKey } : {}) }, fetcher));
  if (response.status !== 1 || !response.token) throw new SepTokenRejectedError(response.errorCode === undefined ? undefined : String(response.errorCode).slice(0, 32), response.errorDesc?.replace(/[\r\n\t]/g, ' ').slice(0, 300));
  return response.token;
}

export async function verifySepPayment(config: SepConfig, refNum: string, expectedAmountRial: number, fetcher: typeof fetch = fetch, onResponse?: (diagnostic: SepVerificationDiagnostic) => void): Promise<boolean> {
  if (!refNum || refNum.length > 100 || !Number.isSafeInteger(expectedAmountRial) || expectedAmountRial <= 0) return false;
  const response = verifyResponseSchema.parse(await postJson(config.verifyUrl, { RefNum: refNum, TerminalNumber: Number(config.terminalId) }, fetcher));
  const diagnostic = {
    resultCode: response.ResultCode,
    success: response.Success,
    referenceMatches: response.TransactionDetail?.RefNum === refNum,
    terminalMatches: response.TransactionDetail?.TerminalNumber === Number(config.terminalId),
    amountMatches: response.TransactionDetail?.OrginalAmount === expectedAmountRial,
  };
  onResponse?.(diagnostic);
  return diagnostic.success && diagnostic.resultCode === 0 && diagnostic.referenceMatches && diagnostic.terminalMatches && diagnostic.amountMatches;
}

export async function verifySepPaymentWithRetry(config: SepConfig, refNum: string, expectedAmountRial: number, fetcher: typeof fetch = fetch, delay: (milliseconds: number) => Promise<void> = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)), onResponse?: (diagnostic: SepVerificationDiagnostic) => void): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await verifySepPayment(config, refNum, expectedAmountRial, fetcher, onResponse);
    } catch (error) {
      if (!(error instanceof SepNetworkError) || attempt >= 2) throw error;
      await delay(500 * (attempt + 1));
    }
  }
}
