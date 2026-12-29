import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { transformFileSync, type TransformCaller } from '@babel/core';
import { afterEach, describe, expect, it } from 'vitest';
import * as sharedPkg from '@calos/shared';
import { CURRENT_AI_DISCLOSURE_VERSION } from '@calos/shared';

const MOBILE_ROOT = path.resolve(import.meta.dirname, '../..');
const AI_CONSENT_FILE = path.join(MOBILE_ROOT, 'src/services/ai-consent.ts');
const APP_STORE_FILE = path.join(MOBILE_ROOT, 'src/store/useAppStore.ts');

const MANAGED_ENV_KEYS = [
  'NODE_ENV',
  'EXPO_PUBLIC_API_BASE_URL',
  'EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL',
  'EXPO_PUBLIC_AI_PROVIDER_ROUTE',
  'EXPO_PUBLIC_AI_DISCLOSURE_VERSION',
  'EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED',
] as const;

const envRecord = process.env as Record<string, string | undefined>;

const savedEnv: Record<string, string | undefined> = {};
for (const key of MANAGED_ENV_KEYS) {
  savedEnv[key] = envRecord[key];
}

afterEach(() => {
  for (const key of MANAGED_ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete envRecord[key];
    } else {
      envRecord[key] = savedEnv[key];
    }
  }
});

function setBuildEnv(vars: Partial<Record<(typeof MANAGED_ENV_KEYS)[number], string>>) {
  for (const key of MANAGED_ENV_KEYS) {
    delete envRecord[key];
  }
  envRecord.NODE_ENV = 'production';
  for (const [k, v] of Object.entries(vars)) {
    if (v !== undefined) {
      envRecord[k] = v;
    }
  }
}

interface ExpoMetroCaller extends TransformCaller {
  platform: 'ios' | 'android';
  bundler: 'metro';
  isDev: boolean;
  isServer: boolean;
  isNodeModule: boolean;
}

function transformWithExpoProd(
  filePath: string,
  platform: 'ios' | 'android'
): string {
  const caller: ExpoMetroCaller = {
    name: 'metro',
    platform,
    bundler: 'metro',
    isDev: false,
    isServer: false,
    isNodeModule: false,
  };
  const result = transformFileSync(filePath, {
    cwd: MOBILE_ROOT,
    presets: ['babel-preset-expo'],
    envName: 'production',
    caller,
  });
  if (!result?.code) {
    throw new Error(`Babel transform produced empty output for ${filePath}`);
  }
  return result.code;
}

/**
 * Execute compiled CommonJS output for `ai-consent.ts` inside a clean VM
 * sandbox where `process.env` is completely empty `{}` — proving that build-time
 * values came purely from Expo Babel static inlining, never from runtime `process.env`.
 */
function executeCompiledAiConsentWithEmptyRuntimeEnv(compiledCode: string) {
  const nodeRequire = createRequire(AI_CONSENT_FILE);
  const exportsObj: Record<string, unknown> = {};
  const moduleObj = { exports: exportsObj };

  const customRequire = (id: string) => {
    if (id === '@calos/shared') {
      return sharedPkg;
    }
    if (id === '../db/repositories/profileRepo') {
      return {
        getAppMeta: async () => null,
        setAppMeta: async () => undefined,
      };
    }
    return nodeRequire(id);
  };

  const sandbox = {
    module: moduleObj,
    exports: exportsObj,
    require: customRequire,
    process: { env: {} as Record<string, string | undefined> },
    URL,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    JSON,
    Error,
  };

  vm.runInNewContext(compiledCode, sandbox, { filename: 'ai-consent.compiled.js' });
  return moduleObj.exports as typeof import('../services/ai-consent');
}

describe('Expo Metro production Babel transform (iOS & Android)', () => {
  const FAKE_API_URL = 'https://fake-calos-api.example.test';
  const FAKE_VERIFIED_URL = 'https://fake-calos-verified.example.test';

  for (const platform of ['ios', 'android'] as const) {
    it(`[${platform}] inlines all EXPO_PUBLIC_AI_* vars statically when switch is ON, works with empty runtime process.env, and preserves test env injection`, () => {
      setBuildEnv({
        EXPO_PUBLIC_API_BASE_URL: FAKE_VERIFIED_URL,
        EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: FAKE_VERIFIED_URL,
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
      });

      const consentCode = transformWithExpoProd(AI_CONSENT_FILE, platform);
      const storeCode = transformWithExpoProd(APP_STORE_FILE, platform);

      // No un-inlined env/process.env EXPO_PUBLIC_* accesses remain when vars are set
      expect(consentCode).not.toContain('env.EXPO_PUBLIC_');
      expect(consentCode).not.toContain('process.env.EXPO_PUBLIC_');
      expect(consentCode).toContain(FAKE_VERIFIED_URL);
      expect(consentCode).toContain('openrouter_qwen3_vl_235b');
      expect(consentCode).toContain(CURRENT_AI_DISCLOSURE_VERSION);
      expect(storeCode).toContain(FAKE_VERIFIED_URL);
      expect(storeCode).not.toContain('process.env.EXPO_PUBLIC_API_BASE_URL');

      // Execute compiled ai-consent.ts with EMPTY runtime process.env -> switch ON works!
      const compiled = executeCompiledAiConsentWithEmptyRuntimeEnv(consentCode);
      const buildCfg = compiled.resolveAiPrivacyConfig();
      expect(buildCfg.verifiedBackendUrl).toBe(FAKE_VERIFIED_URL);
      expect(buildCfg.providerRouteId).toBe('openrouter_qwen3_vl_235b');
      expect(buildCfg.disclosureVersion).toBe(CURRENT_AI_DISCLOSURE_VERSION);
      expect(buildCfg.accountTermsVerified).toBe(true);
      expect(
        compiled.isAiPrivacyConfigVerifiedForBackend(buildCfg, FAKE_VERIFIED_URL)
      ).toBe(true);

      // Injectable env parameter still overrides build-time defaults cleanly
      const injectedOff = compiled.resolveAiPrivacyConfig({
        EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: FAKE_VERIFIED_URL,
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'false',
      });
      expect(injectedOff.accountTermsVerified).toBe(false);
      expect(
        compiled.isAiPrivacyConfigVerifiedForBackend(injectedOff, FAKE_VERIFIED_URL)
      ).toBe(false);
    });

    it(`[${platform}] keeps AI OFF when EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED=false in production build`, () => {
      setBuildEnv({
        EXPO_PUBLIC_API_BASE_URL: FAKE_VERIFIED_URL,
        EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: FAKE_VERIFIED_URL,
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'false',
      });

      const consentCode = transformWithExpoProd(AI_CONSENT_FILE, platform);
      expect(consentCode).not.toContain('env.EXPO_PUBLIC_');
      expect(consentCode).not.toContain('process.env.EXPO_PUBLIC_');

      const compiled = executeCompiledAiConsentWithEmptyRuntimeEnv(consentCode);
      const cfg = compiled.resolveAiPrivacyConfig();
      expect(cfg.verifiedBackendUrl).toBe(FAKE_VERIFIED_URL);
      expect(cfg.providerRouteId).toBe('openrouter_qwen3_vl_235b');
      expect(cfg.accountTermsVerified).toBe(false);
      expect(
        compiled.isAiPrivacyConfigVerifiedForBackend(cfg, FAKE_VERIFIED_URL)
      ).toBe(false);
    });

    it(`[${platform}] does NOT treat EXPO_PUBLIC_API_BASE_URL as verified when EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL is unset`, () => {
      setBuildEnv({
        EXPO_PUBLIC_API_BASE_URL: FAKE_API_URL,
        // Intentionally omit EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
      });

      const consentCode = transformWithExpoProd(AI_CONSENT_FILE, platform);
      const storeCode = transformWithExpoProd(APP_STORE_FILE, platform);

      expect(storeCode).toContain(FAKE_API_URL);
      expect(consentCode).not.toContain(FAKE_API_URL);

      const compiled = executeCompiledAiConsentWithEmptyRuntimeEnv(consentCode);
      const cfg = compiled.resolveAiPrivacyConfig();
      expect(cfg.verifiedBackendUrl).toBeNull();
      expect(
        compiled.isAiPrivacyConfigVerifiedForBackend(cfg, FAKE_API_URL)
      ).toBe(false);
    });

    it(`[${platform}] disables undisclosed route (google_gemini_api) in production build even when all other flags are set`, () => {
      setBuildEnv({
        EXPO_PUBLIC_API_BASE_URL: FAKE_VERIFIED_URL,
        EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: FAKE_VERIFIED_URL,
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'google_gemini_api',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
      });

      const consentCode = transformWithExpoProd(AI_CONSENT_FILE, platform);
      expect(consentCode).toContain('google_gemini_api');
      expect(consentCode).not.toContain('env.EXPO_PUBLIC_');

      const compiled = executeCompiledAiConsentWithEmptyRuntimeEnv(consentCode);
      const cfg = compiled.resolveAiPrivacyConfig();
      expect(cfg.providerRouteId).toBeNull();
      expect(compiled.getProviderDisplayName(cfg, 'zh-TW')).toBeNull();
      expect(
        compiled.isAiPrivacyConfigVerifiedForBackend(cfg, FAKE_VERIFIED_URL)
      ).toBe(false);
    });
  }
});

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEasProfileEnv(
  easJson: unknown,
  profileName: 'development' | 'preview' | 'production'
): Record<string, string> {
  if (!isPlainRecord(easJson) || !isPlainRecord(easJson.build)) {
    throw new Error('eas.json missing build object');
  }
  const profile = easJson.build[profileName];
  if (!isPlainRecord(profile) || !isPlainRecord(profile.env)) {
    throw new Error(`eas.json build.${profileName} missing env object`);
  }
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(profile.env)) {
    if (typeof val !== 'string') {
      throw new Error(`eas.json build.${profileName}.env.${key} must be a string`);
    }
    result[key] = val;
  }
  return result;
}

describe('EAS build profiles (apps/mobile/eas.json) production Babel verification', () => {
  const EXPECTED_CLOUD_RUN_URL = 'https://calos-api-148075603139.asia-east1.run.app';
  const UNVERIFIED_BACKEND_URL = 'https://unverified-backend.example.test';
  const easJson: unknown = JSON.parse(
    readFileSync(path.join(MOBILE_ROOT, 'eas.json'), 'utf8')
  );

  for (const profileName of ['development', 'preview', 'production'] as const) {
    for (const platform of ['ios', 'android'] as const) {
      it(`[${profileName}/${platform}] inlines verified Cloud Run AI config and stays fail-closed for other URLs`, () => {
        const profileEnv = readEasProfileEnv(easJson, profileName);
        expect(profileEnv).toEqual({
          EXPO_PUBLIC_API_BASE_URL: EXPECTED_CLOUD_RUN_URL,
          EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: EXPECTED_CLOUD_RUN_URL,
          EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
          EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
          EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
        });

        setBuildEnv(profileEnv);
        const consentCode = transformWithExpoProd(AI_CONSENT_FILE, platform);
        const storeCode = transformWithExpoProd(APP_STORE_FILE, platform);

        expect(consentCode).not.toContain('env.EXPO_PUBLIC_');
        expect(consentCode).not.toContain('process.env.EXPO_PUBLIC_');
        expect(storeCode).toContain(EXPECTED_CLOUD_RUN_URL);
        expect(storeCode).not.toContain('process.env.EXPO_PUBLIC_API_BASE_URL');

        const compiled = executeCompiledAiConsentWithEmptyRuntimeEnv(consentCode);
        const buildCfg = compiled.resolveAiPrivacyConfig();
        expect(buildCfg.verifiedBackendUrl).toBe(EXPECTED_CLOUD_RUN_URL);
        expect(buildCfg.providerRouteId).toBe('openrouter_qwen3_vl_235b');
        expect(buildCfg.disclosureVersion).toBe(CURRENT_AI_DISCLOSURE_VERSION);
        expect(buildCfg.accountTermsVerified).toBe(true);
        expect(
          compiled.isAiPrivacyConfigVerifiedForBackend(buildCfg, EXPECTED_CLOUD_RUN_URL)
        ).toBe(true);
        expect(
          compiled.isAiPrivacyConfigVerifiedForBackend(buildCfg, UNVERIFIED_BACKEND_URL)
        ).toBe(false);
      });
    }
  }
});
