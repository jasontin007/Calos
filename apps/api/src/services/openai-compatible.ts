import {
  OPENROUTER_PINNED_PROVIDER_ROUTING,
  isOpenRouterUrl,
  type AnalyzeLabelRequest,
  type AnalyzePhotoRequest,
  type AnalyzeRefineRequest,
  type AnalyzeTextRequest,
  type FoodAnalysisResponse,
  type LabelAnalysisResponse,
  type Locale,
  type PhotoAnalysisResponse,
  type SourceKind,
} from '@calos/shared';
import { ApiError } from '../types.js';
import { GEMINI_TIMEOUT_MS, stripBase64DataUrl } from './gemini.js';
import {
  normalizeAnalysisResponse,
  normalizeLabelResponse,
  normalizePhotoResponse,
} from './normalize-analysis.js';
import {
  buildLabelUserPrompt,
  buildPhotoUserPrompt,
  buildRefineUserPrompt,
  buildTextUserPrompt,
  getLabelSystemInstruction,
  getPhotoSystemInstruction,
  getRefineSystemInstruction,
  getTextSystemInstruction,
} from './prompts.js';

const JSON_CONTRACT_INSTRUCTION = [
  'Return ONLY a single valid JSON object (no markdown fences, no commentary) matching this exact schema:',
  '{',
  '  "status": "ok" | "not_food" | "unclear",',
  '  "sourceKind": "photo_food" | "photo_label" | "text_ai",',
  '  "mealTitle": string,',
  '  "suggestedMealType": "breakfast" | "lunch" | "dinner" | "snack",',
  '  "confidence": "high" | "medium" | "low",',
  '  "category": "drink" | "rice_noodle" | "two_dish" | "soup_noodle" | "dim_sum" | "packaged" | "other",',
  '  "assumption": string,',
  '  "items": [',
  '    {',
  '      "name": string,',
  '      "portionLabel": string,',
  '      "estimatedGrams": number,',
  '      "calories": number,',
  '      "proteinG": number,',
  '      "carbsG": number,',
  '      "fatG": number,',
  '      "sugarG": number | null,',
  '      "sodiumMg": number | null',
  '    }',
  '  ],',
  '  "notes": string (optional)',
  '}',
  'IMPORTANT: Whenever "status" is "ok", "items" MUST contain at least 1 item (even for a single packaged nutrition label, represent it as 1 item inside "items"). All numeric fields MUST be JSON numbers (not strings).',
].join('\n');

const LABEL_JSON_CONTRACT_INSTRUCTION = [
  'Return ONLY a single valid JSON object (no markdown fences, no commentary) matching this exact schema:',
  '{',
  '  "status": "ok" | "unclear",',
  '  "sourceKind": "photo_label",',
  '  "productName": string | null,',
  '  "basis": "per_100g" | "per_100ml" | "per_serving" | null,',
  '  "servingSize": number | null,',
  '  "servingUnit": "g" | "ml" | null,',
  '  "servingsPerPackage": number | null,',
  '  "netContent": number | null,',
  '  "netContentUnit": "g" | "ml" | null,',
  '  "calories": number | null,',
  '  "energyKj": number | null,',
  '  "proteinG": number | null,',
  '  "carbsG": number | null,',
  '  "sugarG": number | null,',
  '  "fatG": number | null,',
  '  "sodiumMg": number | null,',
  '  "suggestedMealType": "breakfast" | "lunch" | "dinner" | "snack",',
  '  "confidence": "high" | "medium" | "low",',
  '  "notes": string (optional)',
  '}',
  'Transcribe only numbers printed on the label. Every value you cannot read MUST be null; if the basis or energy cannot be read, status MUST be "unclear" with all numeric fields null. All numeric fields MUST be JSON numbers or null (not strings).',
].join('\n');

const PHOTO_JSON_CONTRACT_INSTRUCTION = [
  'Return ONLY a single valid JSON object (no markdown fences, no commentary). First classify the image, then fill ONLY the matching branch:',
  'LABEL branch (nutrition label visible/readable, or present but unreadable):',
  '{ "resultType": "label", "status": "ok" | "unclear", "sourceKind": "photo_label", "productName": string | null, "basis": "per_100g" | "per_100ml" | "per_serving" | null, "servingSize": number | null, "servingUnit": "g" | "ml" | null, "servingsPerPackage": number | null, "netContent": number | null, "netContentUnit": "g" | "ml" | null, "calories": number | null, "energyKj": number | null, "proteinG": number | null, "carbsG": number | null, "sugarG": number | null, "fatG": number | null, "sodiumMg": number | null, "suggestedMealType": "breakfast" | "lunch" | "dinner" | "snack", "confidence": "high" | "medium" | "low", "notes": string (optional) }',
  'Transcribe only printed label numbers; unreadable label -> status "unclear" with all numeric fields null, never estimate.',
  'FOOD branch (food/drink, non-food, or unidentifiable):',
  '{ "resultType": "food", "status": "ok" | "not_food" | "unclear", "sourceKind": "photo_food", "mealTitle": string, "suggestedMealType": "breakfast" | "lunch" | "dinner" | "snack", "confidence": "high" | "medium" | "low", "category": "drink" | "rice_noodle" | "two_dish" | "soup_noodle" | "dim_sum" | "packaged" | "other", "assumption": string, "items": [{ "name": string, "portionLabel": string, "estimatedGrams": number, "calories": number, "proteinG": number, "carbsG": number, "fatG": number, "sugarG": null, "sodiumMg": null }], "notes": string (optional) }',
  'Whenever food status is "ok", items MUST contain at least 1 item. All numeric fields MUST be JSON numbers or null (not strings).',
].join('\n');

export interface OpenAICompatibleParams {
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

type OpenAIMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface ChatCompletionResponseShape {
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: string | Array<{ type?: string; text?: string }> | null;
    };
  }>;
  error?: {
    message?: string;
  };
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return true;
  }
  return /timed?\s*out|abort/i.test(error.message);
}

function extractAllBalancedJsonObjects(input: string): string[] {
  const results: string[] = [];
  let i = 0;

  while (i < input.length) {
    const start = input.indexOf('{', i);
    if (start === -1) break;

    let depth = 0;
    let inString = false;
    let escaped = false;
    let closedAt = -1;

    for (let j = start; j < input.length; j++) {
      const ch = input[j];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          closedAt = j;
          break;
        }
      }
    }

    if (closedAt !== -1) {
      results.push(input.slice(start, closedAt + 1));
      i = closedAt + 1;
    } else {
      i = start + 1;
    }
  }

  return results;
}

function stripReasoningBlocks(text: string): string {
  let cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const danglingCloseIdx = cleaned.toLowerCase().lastIndexOf('</think>');
  if (danglingCloseIdx !== -1) {
    cleaned = cleaned.slice(danglingCloseIdx + '</think>'.length).trim();
  }
  return cleaned;
}

export function extractOpenAICompatibleContent(rawContent: unknown): string {
  let text = '';
  if (typeof rawContent === 'string') {
    text = rawContent;
  } else if (Array.isArray(rawContent)) {
    text = rawContent
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('');
  }

  const cleaned = stripReasoningBlocks(text);
  if (!cleaned) return '';

  // Collect fenced code blocks (non-anchored) first, plus cleaned text as fallback
  const candidates: string[] = [];
  for (const match of cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/gi)) {
    if (match[1]?.trim()) {
      candidates.push(match[1].trim());
    }
  }
  candidates.push(cleaned);

  const validObjects: Array<{ rawJson: string; parsed: Record<string, unknown> }> = [];

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        validObjects.push({
          rawJson: candidate,
          parsed: parsed as Record<string, unknown>,
        });
        continue;
      }
    } catch {
      // Fall through to balanced object scan
    }

    for (const slice of extractAllBalancedJsonObjects(candidate)) {
      try {
        const parsed = JSON.parse(slice) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          validObjects.push({
            rawJson: slice,
            parsed: parsed as Record<string, unknown>,
          });
        }
      } catch {
        // Ignore non-JSON brace slices
      }
    }
  }

  if (validObjects.length > 0) {
    const preferred = validObjects.filter(
      ({ parsed }) => 'status' in parsed || 'items' in parsed || 'foods' in parsed || 'dishes' in parsed
    );
    const chosen = preferred.length > 0 ? preferred[preferred.length - 1] : validObjects[validObjects.length - 1];
    return chosen.rawJson;
  }

  return cleaned;
}

export function sanitizeUpstreamMessage(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/data:[^;\s]+;base64,[A-Za-z0-9+/=]+/gi, '[REDACTED_BASE64]')
    .slice(0, 240);
}

function extractConciseUpstreamMessage(status: number, bodyText: string): string {
  const fallback = `Upstream HTTP ${status}`;
  if (!bodyText.trim()) return fallback;

  let message = bodyText.trim();
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: unknown }; message?: unknown };
    if (typeof parsed?.error?.message === 'string' && parsed.error.message.trim()) {
      message = parsed.error.message.trim();
    } else if (typeof parsed?.message === 'string' && parsed.message.trim()) {
      message = parsed.message.trim();
    }
  } catch {
    // Plain text error body
  }

  return `Upstream HTTP ${status}: ${sanitizeUpstreamMessage(message)}`;
}

async function runChatCompletion<T>(params: {
  config: OpenAICompatibleParams;
  locale: Locale;
  defaultSourceKind: SourceKind;
  systemInstruction: string;
  userContent: string | OpenAIMessageContentPart[];
  jsonContract?: string;
  normalize?: (raw: unknown) => T;
}): Promise<T> {
  const fetchImpl = params.config.fetchFn ?? globalThis.fetch;
  const timeoutMs = params.config.timeoutMs ?? GEMINI_TIMEOUT_MS;
  const endpoint = `${params.config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const isOpenRouter = isOpenRouterUrl(params.config.baseUrl);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const apiKey = params.config.apiKey?.trim();
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  if (isOpenRouter) {
    headers['X-Title'] = 'Calos';
  }

  const systemPrompt = `${params.systemInstruction}\n\n${params.jsonContract ?? JSON_CONTRACT_INSTRUCTION}`;
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: params.userContent },
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const body: Record<string, unknown> = {
    model: params.config.model,
    messages,
    temperature: 0.2,
    response_format: { type: 'json_object' },
  };
  if (isOpenRouter) {
    // Restrict OpenRouter to disclosed ZDR, no-data-collection downstream
    // providers with no unapproved fallbacks.
    body.provider = {
      only: [...OPENROUTER_PINNED_PROVIDER_ROUTING.only],
      zdr: OPENROUTER_PINNED_PROVIDER_ROUTING.zdr,
      data_collection: OPENROUTER_PINNED_PROVIDER_ROUTING.data_collection,
      allow_fallbacks: OPENROUTER_PINNED_PROVIDER_ROUTING.allow_fallbacks,
    };
  }

  try {
    // Strictly single upstream attempt (no automatic format-error retry) so
    // global daily quota is an exact hard cap on outbound AI attempts.
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const responseText = await response.text();

    if (!response.ok) {
      throw new ApiError(
        502,
        'UPSTREAM_ERROR',
        extractConciseUpstreamMessage(response.status, responseText)
      );
    }

    let completionJson: ChatCompletionResponseShape;
    try {
      completionJson = JSON.parse(responseText) as ChatCompletionResponseShape;
    } catch {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'Upstream AI returned invalid HTTP JSON body');
    }

    const firstChoice = completionJson?.choices?.[0];
    const finishReason = firstChoice?.finish_reason;
    const rawContent = firstChoice?.message?.content;
    const jsonText = extractOpenAICompatibleContent(rawContent);
    if (!jsonText) {
      if (finishReason === 'length') {
        throw new ApiError(
          502,
          'UPSTREAM_ERROR',
          'Upstream AI response was truncated (finish_reason=length)'
        );
      }
      throw new ApiError(502, 'UPSTREAM_ERROR', 'Empty response returned by AI model');
    }

    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(jsonText);
    } catch {
      if (finishReason === 'length') {
        throw new ApiError(
          502,
          'UPSTREAM_ERROR',
          'Upstream AI response was truncated (finish_reason=length)'
        );
      }
      throw new ApiError(502, 'UPSTREAM_ERROR', 'AI model returned invalid JSON output');
    }

    if (params.normalize) {
      return params.normalize(parsedPayload);
    }
    return normalizeAnalysisResponse(parsedPayload, {
      locale: params.locale,
      defaultSourceKind: params.defaultSourceKind,
    }) as T;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (isTimeoutError(error)) {
      throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'AI analysis request timed out');
    }
    throw new ApiError(
      502,
      'UPSTREAM_ERROR',
      sanitizeUpstreamMessage(error instanceof Error ? error.message : 'Unexpected upstream error')
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeFoodPhotoWithOpenAICompatible(
  params: OpenAICompatibleParams & { request: AnalyzePhotoRequest }
): Promise<PhotoAnalysisResponse> {
  const cleanBase64 = stripBase64DataUrl(params.request.imageBase64);
  return runChatCompletion<PhotoAnalysisResponse>({
    config: params,
    locale: params.request.locale,
    defaultSourceKind: 'photo_food',
    systemInstruction: getPhotoSystemInstruction(params.request.locale),
    jsonContract: PHOTO_JSON_CONTRACT_INSTRUCTION,
    normalize: (raw) =>
      normalizePhotoResponse(raw, { locale: params.request.locale }),
    userContent: [
      {
        type: 'text',
        text: buildPhotoUserPrompt({
          locale: params.request.locale,
          note: params.request.note,
        }),
      },
      {
        type: 'image_url',
        image_url: {
          url: `data:${params.request.mimeType};base64,${cleanBase64}`,
        },
      },
    ],
  });
}

export async function analyzeFoodTextWithOpenAICompatible(
  params: OpenAICompatibleParams & { request: AnalyzeTextRequest }
): Promise<FoodAnalysisResponse> {
  return runChatCompletion<FoodAnalysisResponse>({
    config: params,
    locale: params.request.locale,
    defaultSourceKind: 'text_ai',
    systemInstruction: getTextSystemInstruction(params.request.locale),
    userContent: buildTextUserPrompt({
      locale: params.request.locale,
      text: params.request.text,
    }),
  });
}

export async function refineMealWithOpenAICompatible(
  params: OpenAICompatibleParams & { request: AnalyzeRefineRequest }
): Promise<FoodAnalysisResponse> {
  const promptText = buildRefineUserPrompt({
    locale: params.request.locale,
    currentMeal: params.request.currentMeal,
    instruction: params.request.instruction,
  });

  const userContent: string | OpenAIMessageContentPart[] =
    params.request.imageBase64 && params.request.mimeType
      ? [
          { type: 'text', text: promptText },
          {
            type: 'image_url',
            image_url: {
              url: `data:${params.request.mimeType};base64,${stripBase64DataUrl(params.request.imageBase64)}`,
            },
          },
        ]
      : promptText;

  return runChatCompletion<FoodAnalysisResponse>({
    config: params,
    locale: params.request.locale,
    defaultSourceKind: params.request.currentMeal.sourceKind,
    systemInstruction: getRefineSystemInstruction(params.request.locale),
    userContent,
  });
}

export async function analyzeLabelPhotoWithOpenAICompatible(
  params: OpenAICompatibleParams & { request: AnalyzeLabelRequest }
): Promise<LabelAnalysisResponse> {
  const cleanBase64 = stripBase64DataUrl(params.request.imageBase64);
  return runChatCompletion<LabelAnalysisResponse>({
    config: params,
    locale: params.request.locale,
    defaultSourceKind: 'photo_label',
    systemInstruction: getLabelSystemInstruction(params.request.locale),
    jsonContract: LABEL_JSON_CONTRACT_INSTRUCTION,
    normalize: (raw) =>
      normalizeLabelResponse(raw, { locale: params.request.locale }),
    userContent: [
      {
        type: 'text',
        text: buildLabelUserPrompt({
          locale: params.request.locale,
          note: params.request.note,
        }),
      },
      {
        type: 'image_url',
        image_url: {
          url: `data:${params.request.mimeType};base64,${cleanBase64}`,
        },
      },
    ],
  });
}
