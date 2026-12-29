import { GoogleGenAI } from '@google/genai';
import {
  FOOD_ANALYSIS_JSON_SCHEMA,
  LABEL_ANALYSIS_JSON_SCHEMA,
  PHOTO_ANALYSIS_JSON_SCHEMA,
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
import { ApiError, type ThinkingLevel } from '../types.js';
import {
  normalizeAnalysisResponse,
  normalizeLabelResponse,
  normalizePhotoResponse,
} from './normalize-analysis.js';
import { sanitizeUpstreamMessage } from './openai-compatible.js';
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

export const GEMINI_TIMEOUT_MS = 25_000;

export function stripBase64DataUrl(raw: string): string {
  return raw.trim().replace(/^data:[^;]+;base64,/i, '');
}

interface InteractionTextPart {
  type?: string;
  text?: string;
}

interface InteractionLike {
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<InteractionTextPart>;
  }>;
  outputs?: Array<InteractionTextPart>;
}

export function extractInteractionText(interaction: InteractionLike): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim().length > 0) {
    return interaction.output_text;
  }

  if (Array.isArray(interaction.steps)) {
    const stepTexts: string[] = [];
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const part of step.content) {
          if (part?.type === 'text' && typeof part.text === 'string') {
            stepTexts.push(part.text);
          }
        }
      }
    }
    const combined = stepTexts.join('');
    if (combined.trim().length > 0) {
      return combined;
    }
  }

  if (Array.isArray(interaction.outputs)) {
    const legacyTexts: string[] = [];
    for (const output of interaction.outputs) {
      if (output?.type === 'text' && typeof output.text === 'string') {
        legacyTexts.push(output.text);
      }
    }
    const combined = legacyTexts.join('');
    if (combined.trim().length > 0) {
      return combined;
    }
  }

  return '';
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'AbortError' || error.name === 'RequestTimeoutError') {
    return true;
  }
  return /timed?\s*out|abort/i.test(error.message);
}

async function runStructuredInteraction<T>(params: {
  apiKey: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  locale: Locale;
  defaultSourceKind: SourceKind;
  systemInstruction: string;
  responseSchema?: unknown;
  normalize?: (raw: unknown) => T;
  input:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image'; data: string; mime_type: 'image/jpeg' | 'image/png' | 'image/webp' }
      >;
  timeoutMs?: number;
}): Promise<T> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const timeoutMs = params.timeoutMs ?? GEMINI_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const interaction = await ai.interactions.create(
      {
        model: params.model,
        store: false,
        system_instruction: params.systemInstruction,
        input: params.input,
        generation_config: {
          thinking_level: params.thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.responseSchema ?? FOOD_ANALYSIS_JSON_SCHEMA,
        },
      },
      {
        signal: controller.signal,
        timeout_ms: timeoutMs,
        // Disable SDK automatic retries so global daily quota is an exact hard
        // cap on every actual outbound attempt to Gemini.
        retries: { strategy: 'none' },
        retry_codes: [],
      }
    );

    const rawText = extractInteractionText(interaction as unknown as InteractionLike);
    if (!rawText) {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'Empty response returned by AI model');
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'AI model returned invalid JSON output');
    }

    if (params.normalize) {
      return params.normalize(parsedJson);
    }
    return normalizeAnalysisResponse(parsedJson, {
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
      sanitizeUpstreamMessage(error instanceof Error ? error.message : 'Upstream AI service error')
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeFoodPhotoWithGemini(params: {
  apiKey: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  request: AnalyzePhotoRequest;
  timeoutMs?: number;
}): Promise<PhotoAnalysisResponse> {
  const cleanBase64 = stripBase64DataUrl(params.request.imageBase64);
  return runStructuredInteraction<PhotoAnalysisResponse>({
    apiKey: params.apiKey,
    model: params.model,
    thinkingLevel: params.thinkingLevel,
    locale: params.request.locale,
    defaultSourceKind: 'photo_food',
    systemInstruction: getPhotoSystemInstruction(params.request.locale),
    responseSchema: PHOTO_ANALYSIS_JSON_SCHEMA,
    normalize: (raw) =>
      normalizePhotoResponse(raw, { locale: params.request.locale }),
    input: [
      {
        type: 'text',
        text: buildPhotoUserPrompt({
          locale: params.request.locale,
          note: params.request.note,
        }),
      },
      {
        type: 'image',
        data: cleanBase64,
        mime_type: params.request.mimeType,
      },
    ],
    timeoutMs: params.timeoutMs,
  });
}

export async function analyzeFoodTextWithGemini(params: {
  apiKey: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  request: AnalyzeTextRequest;
  timeoutMs?: number;
}): Promise<FoodAnalysisResponse> {
  return runStructuredInteraction<FoodAnalysisResponse>({
    apiKey: params.apiKey,
    model: params.model,
    thinkingLevel: params.thinkingLevel,
    locale: params.request.locale,
    defaultSourceKind: 'text_ai',
    systemInstruction: getTextSystemInstruction(params.request.locale),
    input: buildTextUserPrompt({
      locale: params.request.locale,
      text: params.request.text,
    }),
    timeoutMs: params.timeoutMs,
  });
}

export async function refineMealWithGemini(params: {
  apiKey: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  request: AnalyzeRefineRequest;
  timeoutMs?: number;
}): Promise<FoodAnalysisResponse> {
  const promptText = buildRefineUserPrompt({
    locale: params.request.locale,
    currentMeal: params.request.currentMeal,
    instruction: params.request.instruction,
  });

  const input:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image'; data: string; mime_type: 'image/jpeg' | 'image/png' | 'image/webp' }
      > =
    params.request.imageBase64 && params.request.mimeType
      ? [
          { type: 'text', text: promptText },
          {
            type: 'image',
            data: stripBase64DataUrl(params.request.imageBase64),
            mime_type: params.request.mimeType,
          },
        ]
      : promptText;

  return runStructuredInteraction<FoodAnalysisResponse>({
    apiKey: params.apiKey,
    model: params.model,
    thinkingLevel: params.thinkingLevel,
    locale: params.request.locale,
    defaultSourceKind: params.request.currentMeal.sourceKind,
    systemInstruction: getRefineSystemInstruction(params.request.locale),
    input,
    timeoutMs: params.timeoutMs,
  });
}

export async function analyzeLabelPhotoWithGemini(params: {
  apiKey: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  request: AnalyzeLabelRequest;
  timeoutMs?: number;
}): Promise<LabelAnalysisResponse> {
  const cleanBase64 = stripBase64DataUrl(params.request.imageBase64);
  return runStructuredInteraction<LabelAnalysisResponse>({
    apiKey: params.apiKey,
    model: params.model,
    thinkingLevel: params.thinkingLevel,
    locale: params.request.locale,
    defaultSourceKind: 'photo_label',
    systemInstruction: getLabelSystemInstruction(params.request.locale),
    responseSchema: LABEL_ANALYSIS_JSON_SCHEMA,
    normalize: (raw) =>
      normalizeLabelResponse(raw, { locale: params.request.locale }),
    input: [
      {
        type: 'text',
        text: buildLabelUserPrompt({
          locale: params.request.locale,
          note: params.request.note,
        }),
      },
      {
        type: 'image',
        data: cleanBase64,
        mime_type: params.request.mimeType,
      },
    ],
    timeoutMs: params.timeoutMs,
  });
}
