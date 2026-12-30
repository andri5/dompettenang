/**
 * Cloudflare Turnstile server-side verification
 */

import { config } from '../config/index.js';
import { isFeatureEnabled } from './featureFlags.service.js';

type TurnstileApiResponse = {
  success: boolean;
  'error-codes'?: string[];
};

/**
 * Cloudflare error codes that mean our side is broken (secret key / request),
 * not the visitor's token. Auth must not be blocked while that is true.
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/#error-codes
 */
const SERVER_SIDE_ERROR_CODES = new Set([
  'missing-input-secret',
  'invalid-input-secret',
  'bad-request',
  'internal-error',
]);

type TurnstileVerifyResult = {
  success: boolean;
  errorCodes: string[];
  /** Failure caused by our config / Cloudflare, not by the visitor */
  serverSide: boolean;
};

let warnedMissingKeys = false;

function turnstileKeys() {
  return {
    siteKey: config.turnstile.siteKey.trim(),
    secretKey: config.turnstile.secretKey.trim(),
  };
}

function warnDisabledMissingKeys(siteKey: string, secretKey: string) {
  if (warnedMissingKeys) return;
  warnedMissingKeys = true;
  const missing = [
    siteKey ? null : 'TURNSTILE_SITE_KEY',
    secretKey ? null : 'TURNSTILE_SECRET_KEY',
  ].filter(Boolean);
  console.error(
    `[turnstile] captcha_auth ON but ${missing.join(' & ')} missing — captcha disabled so login stays possible. ` +
      'Set the key(s) in deploy/.env.production and restart the API container.'
  );
}

/**
 * Captcha is enforced only when the flag is ON *and* both keys are configured.
 * Clients render the widget from this same condition, so web/mobile and the
 * API can never disagree (a mismatch used to lock everyone out of login).
 */
export async function getCaptchaPublicConfig() {
  const flagOn = await isFeatureEnabled('captcha_auth');
  const { siteKey, secretKey } = turnstileKeys();
  const keysReady = Boolean(siteKey && secretKey);
  const enabled = flagOn && keysReady;

  return {
    enabled,
    provider: 'turnstile' as const,
    siteKey: enabled ? siteKey : null,
    /** Flag on but keys incomplete — admin should set TURNSTILE_* env */
    misconfigured: flagOn && !keysReady,
  };
}

/**
 * Enforce captcha when the feature flag is ON and Turnstile keys are set.
 *
 * Fails OPEN on misconfiguration or Cloudflare outages: a missing key or a
 * broken secret must never block login/register/forgot-password for everyone.
 * Missing/invalid/expired visitor tokens still fail closed (CAPTCHA_FAILED).
 */
export async function assertCaptchaIfRequired(
  captchaToken: string | undefined,
  remoteIp?: string
): Promise<void> {
  const flagOn = await isFeatureEnabled('captcha_auth');
  if (!flagOn) return;

  const { siteKey, secretKey } = turnstileKeys();
  if (!siteKey || !secretKey) {
    warnDisabledMissingKeys(siteKey, secretKey);
    return;
  }

  if (!captchaToken?.trim()) {
    throw new Error('CAPTCHA_REQUIRED');
  }

  const result = await verifyTurnstileTokenDetailed(captchaToken.trim(), remoteIp);
  if (result.success) return;

  if (result.serverSide) {
    console.error(
      `[turnstile] verification unavailable (${result.errorCodes.join(', ') || 'network'}) — ` +
        'allowing auth without captcha so login is not locked out'
    );
    return;
  }

  throw new Error('CAPTCHA_FAILED');
}

async function verifyTurnstileTokenDetailed(
  token: string,
  remoteIp?: string
): Promise<TurnstileVerifyResult> {
  const { secretKey: secret } = turnstileKeys();
  if (!secret) {
    return { success: false, errorCodes: ['missing-input-secret'], serverSide: true };
  }

  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', token);
  if (remoteIp) body.set('remoteip', remoteIp);

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      console.error(`[turnstile] siteverify HTTP ${res.status}`);
      return { success: false, errorCodes: [`http-${res.status}`], serverSide: true };
    }
    const data = (await res.json()) as TurnstileApiResponse;
    const errorCodes = data['error-codes'] ?? [];
    const serverSide = errorCodes.some((code) => SERVER_SIDE_ERROR_CODES.has(code));
    if (!data.success) {
      console.warn(`[turnstile] verify failed: ${errorCodes.join(', ') || 'unknown'}`);
    }
    return { success: Boolean(data.success), errorCodes, serverSide };
  } catch (err) {
    console.error('[turnstile] verify request error', err);
    return { success: false, errorCodes: [], serverSide: true };
  }
}

export async function verifyTurnstileToken(
  token: string,
  remoteIp?: string
): Promise<boolean> {
  const result = await verifyTurnstileTokenDetailed(token, remoteIp);
  return result.success;
}
