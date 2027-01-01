import type { Locale } from '@calos/shared';
import {
  buildEatenAtIso,
  suggestMealTypeForDate,
  type ReviewDraftInput,
} from '../store/useReviewDraftStore';
import { clampDateKeyToToday } from './meal-datetime-picker';

export type CaptureInputMode = 'photo' | 'text';

export const MAX_MANUAL_NOTE_LENGTH = 1000;

/**
 * Resolve the note carried into the manual review draft based strictly on the
 * active capture mode (CALOS-REC-01):
 * - text mode reads ONLY `textInput` (never leaks an earlier photo `note`)
 * - photo mode reads ONLY `photoNote` (never leaks an earlier `textInput`)
 * - blank / whitespace-only input returns null
 */
export function resolveManualNoteForMode(
  mode: CaptureInputMode,
  photoNote: string,
  textInput: string
): string | null {
  const raw = mode === 'text' ? textInput : photoNote;
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.slice(0, MAX_MANUAL_NOTE_LENGTH);
}

export interface BuildManualFallbackDraftParams {
  mode: CaptureInputMode;
  photoNote: string;
  textInput: string;
  selectedDateKey: string;
  locale: Locale;
  now?: Date;
}

/**
 * Build a clean manual ReviewDraftInput preserving the active mode's text and
 * the user's selected date, with zero AI calls and zero invented nutrition values.
 */
export function buildManualFallbackDraft(
  params: BuildManualFallbackDraftParams
): ReviewDraftInput {
  const now = params.now ?? new Date();
  const safeDateKey = clampDateKeyToToday(params.selectedDateKey, now);
  const eatenAt = buildEatenAtIso(safeDateKey, now);
  const userNote = resolveManualNoteForMode(
    params.mode,
    params.photoNote,
    params.textInput
  );

  return {
    mealTitle: '',
    mealType: suggestMealTypeForDate(now),
    dateKey: safeDateKey,
    eatenAt,
    sourceType: 'manual',
    aiConfidence: null,
    userNote,
    tempPhotoUri: null,
    aiImageBase64: null,
    aiImageMimeType: null,
    items: [
      {
        name: params.locale === 'zh-TW' ? '自訂餐點' : 'Custom Meal',
        portionLabel: params.locale === 'zh-TW' ? '1 份' : '1 serving',
        estimatedGrams: 200,
        quantityMultiplier: 1,
        baseCalories: 0,
        baseProteinG: 0,
        baseCarbsG: 0,
        baseFatG: 0,
        sortOrder: 0,
      },
    ],
  };
}

export interface ConsentThenActionOptions {
  grantConsent: (options?: { signal?: AbortSignal }) => Promise<boolean>;
  isStillAllowed: () => boolean;
  onApproved: (seq: number) => void | Promise<void>;
}

/**
 * Monotonic operation sequence + AbortController + single-flight consent write
 * guard. Covers BOTH delayed consent writes AND in-flight AI requests so that:
 * - double-tapping Agree only triggers a single consent write & single AI call,
 * - switching to manual, leaving/unmounting, dismissing, or withdrawing consent
 *   during a delayed consent write immediately aborts and invalidates that
 *   in-flight authorization before any network request or late write commits,
 * - previously valid consent or newer consent/revocation actions are preserved,
 * - late/stale AI responses cannot overwrite a manual draft or duplicate routes.
 */
export class InFlightRequestGuard {
  private seq = 0;
  private controller: AbortController | null = null;
  private consentAbortController: AbortController | null = null;
  private consentPendingSeq: number | null = null;

  isConsentWriteInFlight(): boolean {
    return this.consentPendingSeq !== null;
  }

  /**
   * Reserve a new sequence token for a pending async step (such as writing
   * consent to SQLite) before opening an AbortController for network I/O.
   */
  beginPending(): number {
    this.cancel();
    return this.seq;
  }

  /**
   * Start an abortable network operation. When `existingPendingSeq` is passed
   * from `runConsentThenAction`, returns null if that pending token was
   * invalidated in the meantime.
   */
  begin(existingPendingSeq?: number): { seq: number; signal: AbortSignal } | null {
    if (existingPendingSeq !== undefined) {
      if (existingPendingSeq !== this.seq) {
        return null;
      }
      if (this.controller) {
        this.controller.abort();
      }
      const controller = new AbortController();
      this.controller = controller;
      return { seq: this.seq, signal: controller.signal };
    }

    this.cancel();
    const seq = this.seq;
    const controller = new AbortController();
    this.controller = controller;
    return { seq, signal: controller.signal };
  }

  /**
   * Single-flight consent agreement handler: ignores duplicate taps while a
   * consent write is pending, passes an AbortSignal so `cancel()` immediately
   * invalidates the in-flight grant, and re-verifies sequence + latest
   * consent/quota state immediately after the async write resolves.
   */
  async runConsentThenAction(
    options: ConsentThenActionOptions
  ): Promise<boolean> {
    if (this.consentPendingSeq !== null) {
      return false;
    }
    const pendingSeq = this.beginPending();
    this.consentPendingSeq = pendingSeq;
    const consentController = new AbortController();
    this.consentAbortController = consentController;

    let granted = false;
    try {
      granted = await options.grantConsent({
        signal: consentController.signal,
      });
    } catch {
      granted = false;
    } finally {
      if (this.consentAbortController === consentController) {
        this.consentAbortController = null;
      }
      if (this.consentPendingSeq === pendingSeq) {
        this.consentPendingSeq = null;
      }
    }

    if (
      !granted ||
      consentController.signal.aborted ||
      !this.isCurrent(pendingSeq) ||
      !options.isStillAllowed()
    ) {
      return false;
    }

    await options.onApproved(pendingSeq);
    return true;
  }

  cancel(): void {
    this.seq += 1;
    this.consentPendingSeq = null;
    if (this.consentAbortController) {
      const toAbort = this.consentAbortController;
      this.consentAbortController = null;
      toAbort.abort();
    }
    if (this.controller) {
      const toAbort = this.controller;
      this.controller = null;
      toAbort.abort();
    }
  }

  isCurrent(seq: number): boolean {
    return seq === this.seq;
  }

  finish(seq: number): void {
    if (seq === this.seq) {
      this.controller = null;
    }
  }
}
