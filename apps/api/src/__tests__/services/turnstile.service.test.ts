/**
 * Turnstile captcha service tests
 *
 * Regression: prod had captcha_auth ON without TURNSTILE_* keys and every
 * login returned 503 CAPTCHA_MISCONFIGURED. Captcha must now fail open on
 * misconfiguration / Cloudflare outages while still rejecting bad tokens.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { mockConfig, mockIsFeatureEnabled, fetchMock } = vi.hoisted(() => ({
  mockConfig: {
    isProduction: true,
    turnstile: { siteKey: '', secretKey: '' },
  },
  mockIsFeatureEnabled: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock('../../config/index', () => ({ config: mockConfig }));

vi.mock('../../services/featureFlags.service', () => ({
  isFeatureEnabled: mockIsFeatureEnabled,
}));

import {
  assertCaptchaIfRequired,
  getCaptchaPublicConfig,
  verifyTurnstileToken,
} from '../../services/turnstile.service.js';

function mockSiteverify(body: { success: boolean; 'error-codes'?: string[] }, ok = true) {
  fetchMock.mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    json: async () => body,
  });
}

describe('Turnstile captcha service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfig.isProduction = true;
    mockConfig.turnstile.siteKey = '';
    mockConfig.turnstile.secretKey = '';
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // ── getCaptchaPublicConfig ────────────────────────────────

  describe('getCaptchaPublicConfig()', () => {
    it('is disabled and not misconfigured when the flag is off', async () => {
      mockIsFeatureEnabled.mockResolvedValue(false);

      const cfg = await getCaptchaPublicConfig();

      expect(cfg).toEqual({
        enabled: false,
        provider: 'turnstile',
        siteKey: null,
        misconfigured: false,
      });
    });

    it('reports misconfigured (and disabled) when flag is on but keys are missing', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);

      const cfg = await getCaptchaPublicConfig();

      expect(cfg.enabled).toBe(false);
      expect(cfg.siteKey).toBeNull();
      expect(cfg.misconfigured).toBe(true);
    });

    it('is misconfigured when only the secret key is set', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.secretKey = 'secret-key';

      const cfg = await getCaptchaPublicConfig();

      expect(cfg.enabled).toBe(false);
      expect(cfg.misconfigured).toBe(true);
    });

    it('is enabled with a public siteKey when flag is on and both keys exist', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'secret-key';

      const cfg = await getCaptchaPublicConfig();

      expect(cfg).toEqual({
        enabled: true,
        provider: 'turnstile',
        siteKey: 'site-key',
        misconfigured: false,
      });
    });
  });

  // ── assertCaptchaIfRequired ───────────────────────────────

  describe('assertCaptchaIfRequired()', () => {
    it('is a no-op when the flag is off', async () => {
      mockIsFeatureEnabled.mockResolvedValue(false);

      await expect(assertCaptchaIfRequired(undefined)).resolves.toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fails open when flag is on but both keys are missing (prod lockout regression)', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);

      await expect(assertCaptchaIfRequired(undefined, '1.2.3.4')).resolves.toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fails open when flag is on but only the site key is set', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';

      await expect(assertCaptchaIfRequired('some-token')).resolves.toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('requires a token when flag is on and both keys are set', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'secret-key';

      await expect(assertCaptchaIfRequired(undefined)).rejects.toThrow('CAPTCHA_REQUIRED');
      await expect(assertCaptchaIfRequired('   ')).rejects.toThrow('CAPTCHA_REQUIRED');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('accepts a token verified by Cloudflare and forwards the visitor IP', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'secret-key';
      mockSiteverify({ success: true });

      await expect(
        assertCaptchaIfRequired(' valid-token ', '1.2.3.4')
      ).resolves.toBeUndefined();

      expect(fetchMock).toHaveBeenCalledOnce();
      const [, init] = fetchMock.mock.calls[0] as [string, { body: URLSearchParams }];
      expect(init.body.get('secret')).toBe('secret-key');
      expect(init.body.get('response')).toBe('valid-token');
      expect(init.body.get('remoteip')).toBe('1.2.3.4');
    });

    it('rejects an invalid visitor token', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'secret-key';
      mockSiteverify({ success: false, 'error-codes': ['invalid-input-response'] });

      await expect(assertCaptchaIfRequired('bad-token')).rejects.toThrow('CAPTCHA_FAILED');
    });

    it('rejects a reused/expired token', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'secret-key';
      mockSiteverify({ success: false, 'error-codes': ['timeout-or-duplicate'] });

      await expect(assertCaptchaIfRequired('old-token')).rejects.toThrow('CAPTCHA_FAILED');
    });

    it('fails open when the secret key is rejected by Cloudflare', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'wrong-secret';
      mockSiteverify({ success: false, 'error-codes': ['invalid-input-secret'] });

      await expect(assertCaptchaIfRequired('any-token')).resolves.toBeUndefined();
    });

    it('fails open when Cloudflare siteverify is unreachable', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'secret-key';
      fetchMock.mockRejectedValue(new Error('network down'));

      await expect(assertCaptchaIfRequired('any-token')).resolves.toBeUndefined();
    });

    it('fails open when Cloudflare returns a non-2xx response', async () => {
      mockIsFeatureEnabled.mockResolvedValue(true);
      mockConfig.turnstile.siteKey = 'site-key';
      mockConfig.turnstile.secretKey = 'secret-key';
      mockSiteverify({ success: false }, false);

      await expect(assertCaptchaIfRequired('any-token')).resolves.toBeUndefined();
    });
  });

  // ── verifyTurnstileToken ──────────────────────────────────

  describe('verifyTurnstileToken()', () => {
    it('returns false without a secret key', async () => {
      await expect(verifyTurnstileToken('token')).resolves.toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns true when Cloudflare accepts the token', async () => {
      mockConfig.turnstile.secretKey = 'secret-key';
      mockSiteverify({ success: true });

      await expect(verifyTurnstileToken('token')).resolves.toBe(true);
    });

    it('returns false when Cloudflare rejects the token', async () => {
      mockConfig.turnstile.secretKey = 'secret-key';
      mockSiteverify({ success: false, 'error-codes': ['invalid-input-response'] });

      await expect(verifyTurnstileToken('token')).resolves.toBe(false);
    });
  });
});
