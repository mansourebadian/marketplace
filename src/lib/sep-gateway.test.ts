import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSepCallback, requestSepToken, SepTokenRejectedError, sepProductionConfig, sepTestConfig, tomanToRial, verifySepPayment, verifySepPaymentWithRetry } from './sep-gateway';

const config = { terminalId: '1234', tokenUrl: 'https://test.example/token', verifyUrl: 'https://test.example/verify', paymentUrl: 'https://test.example/pay', callbackUrl: 'https://site.example/api/payment/sep/callback' };
const response = (body: unknown) => (async () => Response.json(body)) as typeof fetch;

test('test gateway is disabled unless explicit HTTPS test configuration is provided', () => {
  assert.equal(sepTestConfig({}), null);
  const env = { SEP_TEST_ENABLED: '1', SEP_TEST_TERMINAL_ID: '1234', SEP_TEST_TOKEN_URL: config.tokenUrl, SEP_TEST_VERIFY_URL: config.verifyUrl, SEP_TEST_PAYMENT_URL: config.paymentUrl, SEP_TEST_CALLBACK_URL: config.callbackUrl };
  assert.deepEqual(sepTestConfig(env), config);
  assert.equal(sepTestConfig({ ...env, SEP_TEST_TOKEN_URL: 'https://sep.shaparak.ir/OnlinePG/OnlinePG' }), null);
  assert.equal(sepTestConfig({ ...env, SEP_TEST_CALLBACK_URL: 'http://localhost/callback' }), null);
});

test('production configuration requires its own terminal and an HTTPS callback', () => {
  const env = { SEP_PRODUCTION_ENABLED: '1', SEP_PRODUCTION_TERMINAL_ID: '1234', SEP_PRODUCTION_CALLBACK_URL: config.callbackUrl };
  assert.equal(sepProductionConfig({}), null);
  assert.equal(sepProductionConfig({ ...env, SEP_PRODUCTION_TERMINAL_ID: '', SEP_TEST_TERMINAL_ID: '15969595' }), null);
  assert.equal(sepProductionConfig({ ...env, SEP_PRODUCTION_CALLBACK_URL: 'http://localhost/callback' }), null);
  assert.equal(sepProductionConfig({ ...env, SEP_PRODUCTION_CALLBACK_URL: 'https://site.example/callback?next=other' }), null);
  assert.deepEqual(sepProductionConfig(env), {
    terminalId: '1234',
    tokenUrl: 'https://sep.shaparak.ir/OnlinePG/OnlinePG',
    verifyUrl: 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/VerifyTransaction',
    paymentUrl: 'https://sep.shaparak.ir/OnlinePG/OnlinePG',
    callbackUrl: config.callbackUrl,
  });
});

test('converts toman safely and rejects invalid amounts', () => {
  assert.equal(tomanToRial(1234), 12340);
  assert.throws(() => tomanToRial(0));
  assert.throws(() => tomanToRial(Number.MAX_SAFE_INTEGER));
});

test('callback parsing rejects ambiguous or incomplete gateway data', () => {
  const form = new FormData();
  form.set('ResNum', 'purchase-1');
  form.set('TerminalId', '1234');
  form.set('state', 'OK');
  form.set('RefNum', 'reference');
  assert.deepEqual(parseSepCallback(form), { reservationNumber: 'purchase-1', terminalId: '1234', state: 'OK', referenceNumber: 'reference' });
  form.append('STATE', 'failed');
  assert.equal(parseSepCallback(form), null);
  form.delete('STATE');
  form.delete('RefNum');
  assert.equal(parseSepCallback(form), null);
  form.set('state', 'CanceledByUser');
  assert.equal(parseSepCallback(form)?.referenceNumber, null);
});

test('token request and verification require valid gateway responses', async () => {
  assert.equal(await requestSepToken(config, 'purchase-1', 10000, response({ status: 1, token: 'token' })), 'token');
  await assert.rejects(requestSepToken(config, 'purchase-1', 10000, response({ status: -1 })));
  await assert.rejects(requestSepToken(config, 'purchase-1', 10000, response({ status: -1, errorCode: '5', errorDesc: 'Invalid parameters' })), error => error instanceof SepTokenRejectedError && error.code === '5' && error.description === 'Invalid parameters');
  const detail = { RefNum: 'ref', TerminalNumber: 1234, OrginalAmount: 10000 };
  assert.equal(await verifySepPayment(config, 'ref', 10000, response({ Success: true, ResultCode: 0, TransactionDetail: detail })), true);
  for (const change of [{ OrginalAmount: 9999 }, { TerminalNumber: 1235 }, { RefNum: 'other' }]) {
    assert.equal(await verifySepPayment(config, 'ref', 10000, response({ Success: true, ResultCode: 0, TransactionDetail: { ...detail, ...change } })), false);
  }
  assert.equal(await verifySepPayment(config, 'ref', 10000, response({ Success: false, ResultCode: 0, TransactionDetail: detail })), false);
});

test('verification does not retry an ambiguous network failure', async () => {
  let attempts = 0;
  const flaky = (async () => {
    attempts++;
    throw new TypeError('network error');
  }) as typeof fetch;
  await assert.rejects(verifySepPayment(config, 'ref', 10000, flaky));
  assert.equal(attempts, 1);
  attempts = 0;
  const rejected = (async () => { attempts++; return Response.json({ Success: false, ResultCode: -2 }); }) as typeof fetch;
  assert.equal(await verifySepPayment(config, 'ref', 10000, rejected), false);
  assert.equal(attempts, 1);
});

test('verification retries only when no gateway response was received', async () => {
  let attempts = 0;
  const detail = { RefNum: 'ref', TerminalNumber: 1234, OrginalAmount: 10000 };
  const flaky = (async () => {
    attempts++;
    if (attempts < 3) throw new TypeError('network error');
    return Response.json({ Success: true, ResultCode: 0, TransactionDetail: detail });
  }) as typeof fetch;
  assert.equal(await verifySepPaymentWithRetry(config, 'ref', 10000, flaky, async () => {}), true);
  assert.equal(attempts, 3);

  for (const result of [{ Success: false, ResultCode: -2 }, { Success: false, ResultCode: 2 }]) {
    attempts = 0;
    const rejected = (async () => { attempts++; return Response.json(result); }) as typeof fetch;
    assert.equal(await verifySepPaymentWithRetry(config, 'ref', 10000, rejected, async () => {}), false);
    assert.equal(attempts, 1);
  }
  attempts = 0;
  const unavailable = (async () => { attempts++; throw new TypeError('network error'); }) as typeof fetch;
  await assert.rejects(verifySepPaymentWithRetry(config, 'ref', 10000, unavailable, async () => {}));
  assert.equal(attempts, 3);
});

test('verification diagnostics report response checks without transaction details', async () => {
  const diagnostics: unknown[] = [];
  const fetcher = response({ Success: true, ResultCode: 0, TransactionDetail: { RefNum: 'ref', TerminalNumber: 1234, OrginalAmount: 9999, MaskedPan: 'secret' } });
  assert.equal(await verifySepPaymentWithRetry(config, 'ref', 10000, fetcher, async () => {}, diagnostic => diagnostics.push(diagnostic)), false);
  assert.deepEqual(diagnostics, [{ resultCode: 0, success: true, referenceMatches: true, terminalMatches: true, amountMatches: false }]);
});

test('verification recognizes a reversed transaction without transaction details', async () => {
  const diagnostics: unknown[] = [];
  assert.equal(await verifySepPaymentWithRetry(config, 'ref', 10000, response({ Success: false, ResultCode: 5, TransactionDetail: null }), async () => {}, diagnostic => diagnostics.push(diagnostic)), false);
  assert.deepEqual(diagnostics, [{ resultCode: 5, success: false, referenceMatches: false, terminalMatches: false, amountMatches: false }]);
});

test('verification sends only the documented reference and terminal fields', async () => {
  const bodies: Record<string, unknown>[] = [];
  const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return bodies.length === 1 ? Response.json({ status: 1, token: 'token' }) : Response.json({ Success: true, ResultCode: 0, TransactionDetail: { RefNum: 'ref', TerminalNumber: 1234, OrginalAmount: 10000 } });
  }) as typeof fetch;
  await requestSepToken(config, 'purchase-1', 10000, fetcher, 'transaction-key');
  assert.equal(await verifySepPayment(config, 'ref', 10000, fetcher), true);
  assert.equal(bodies[0].TxnRandomSessionKey, 'transaction-key');
  assert.deepEqual(bodies[1], { RefNum: 'ref', TerminalNumber: 1234 });
  assert.equal(bodies[0].RedirectUrl, config.callbackUrl);
});
