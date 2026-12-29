export const AI_CONSENT_ROUTE_HEADER = 'X-Calos-AI-Route';
export const AI_DISCLOSURE_VERSION_HEADER = 'X-Calos-AI-Disclosure-Version';

/**
 * Current bilingual privacy disclosure version. Any material change to data
 * fields, recipients, retention/safety terms, or refine photo disclosure bumps
 * this version so previously stored consent is invalidated automatically.
 */
export const CURRENT_AI_DISCLOSURE_VERSION = '2026-12-30-v3';

export const PUBLIC_PRIVACY_POLICY_URL =
  'https://jasontin007.github.io/Calos/privacy/';

export const PRIVACY_CONTACT_EMAIL = 'jasonfan0311@gmail.com';

export const OPENROUTER_DISCLOSED_MODEL = 'qwen/qwen3-vl-235b-a22b-instruct';

export const OPENROUTER_DISCLOSED_DOWNSTREAM_PROVIDERS = [
  'deepinfra',
  'parasail',
] as const;

export const OPENROUTER_PINNED_PROVIDER_ROUTING = {
  only: [...OPENROUTER_DISCLOSED_DOWNSTREAM_PROVIDERS],
  zdr: true,
  data_collection: 'deny',
  allow_fallbacks: false,
} as const;

export type VerifiedAiProviderRouteId =
  | 'openrouter_qwen3_vl_235b'
  | 'google_gemini_api';

/**
 * Subset of provider routes that have verified, route-specific privacy /
 * retention / routing disclosure copy in the mobile app.
 */
export type AppDisclosedAiProviderRouteId = 'openrouter_qwen3_vl_235b';

export interface VerifiedAiProviderRouteMeta {
  readonly routeId: VerifiedAiProviderRouteId;
  readonly routerName: string;
  readonly downstreamProviders: readonly string[];
  readonly modelId: string;
  readonly displayNameZh: string;
  readonly displayNameEn: string;
  /**
   * True only when the mobile app ships audited privacy/retention/routing
   * disclosure copy specifically for this route. Routes with `false` MUST stay
   * disabled for consent in the mobile app (manual logging stays available).
   */
  readonly hasVerifiedAppDisclosure: boolean;
  /**
   * Disclosure version audited for this route, or null when no audited app
   * disclosure exists yet.
   */
  readonly disclosureVersion: string | null;
}

export const VERIFIED_AI_PROVIDER_ROUTES: Readonly<
  Record<VerifiedAiProviderRouteId, VerifiedAiProviderRouteMeta>
> = {
  openrouter_qwen3_vl_235b: {
    routeId: 'openrouter_qwen3_vl_235b',
    routerName: 'OpenRouter',
    downstreamProviders: ['DeepInfra', 'Parasail'],
    modelId: OPENROUTER_DISCLOSED_MODEL,
    displayNameZh:
      'OpenRouter（限定轉交 DeepInfra／Parasail，模型 qwen3-vl-235b-a22b-instruct）',
    displayNameEn:
      'OpenRouter (restricted to DeepInfra / Parasail running qwen3-vl-235b-a22b-instruct)',
    hasVerifiedAppDisclosure: true,
    disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
  },
  google_gemini_api: {
    routeId: 'google_gemini_api',
    routerName: 'Google Gemini API',
    downstreamProviders: ['Google'],
    modelId: 'gemini',
    displayNameZh: 'Google Gemini API',
    displayNameEn: 'Google Gemini API',
    hasVerifiedAppDisclosure: false,
    disclosureVersion: null,
  },
};

export function isVerifiedAiProviderRouteId(
  raw: string | null | undefined
): raw is VerifiedAiProviderRouteId {
  if (!raw) return false;
  return Object.prototype.hasOwnProperty.call(
    VERIFIED_AI_PROVIDER_ROUTES,
    raw.trim()
  );
}

export function getVerifiedAiProviderRoute(
  raw: string | null | undefined
): VerifiedAiProviderRouteMeta | null {
  const trimmed = raw?.trim();
  if (!trimmed || !isVerifiedAiProviderRouteId(trimmed)) {
    return null;
  }
  return VERIFIED_AI_PROVIDER_ROUTES[trimmed];
}

export function isAppDisclosedAiProviderRouteId(
  raw: string | null | undefined
): raw is AppDisclosedAiProviderRouteId {
  const route = getVerifiedAiProviderRoute(raw);
  return Boolean(
    route &&
      route.hasVerifiedAppDisclosure &&
      route.disclosureVersion === CURRENT_AI_DISCLOSURE_VERSION
  );
}

export function getAppDisclosedAiProviderRoute(
  raw: string | null | undefined
): VerifiedAiProviderRouteMeta | null {
  const route = getVerifiedAiProviderRoute(raw);
  if (
    !route ||
    !route.hasVerifiedAppDisclosure ||
    route.disclosureVersion !== CURRENT_AI_DISCLOSURE_VERSION
  ) {
    return null;
  }
  return route;
}

/**
 * Exact host check for OpenRouter API URLs.
 * Requires HTTPS and exact hostname `openrouter.ai` (never substring matching).
 */
export function isOpenRouterUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return false;
    }
    return parsed.hostname.toLowerCase() === 'openrouter.ai';
  } catch {
    return false;
  }
}

/**
 * Normalize a backend base URL for exact equality comparison in consent binding.
 * Returns null if the input is not a valid http/https URL.
 */
export function normalizeBackendUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin.toLowerCase()}${cleanPath}`;
  } catch {
    return null;
  }
}
