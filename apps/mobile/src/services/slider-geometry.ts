/**
 * Shared slider geometry so thumb, tick marks and tick labels all agree.
 * The thumb centre travels between thumbRadius and width - thumbRadius
 * (inset by its radius so it never clips at the ends); every other
 * element uses the same mapping.
 */
export const SLIDER_THUMB_RADIUS = 11;

export function sliderRatioForValue(
  value: number,
  min: number,
  max: number
): number {
  if (!(max > min) || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** X coordinate of the thumb/tick centre for a ratio within track width. */
export function sliderCenterX(
  ratio: number,
  trackWidth: number,
  thumbRadius: number = SLIDER_THUMB_RADIUS
): number {
  const clamped = Math.min(1, Math.max(0, ratio));
  const travel = Math.max(0, trackWidth - thumbRadius * 2);
  return thumbRadius + clamped * travel;
}

/** Inverse of sliderCenterX: touch x back to a 0–1 ratio. */
export function sliderRatioFromX(
  x: number,
  trackWidth: number,
  thumbRadius: number = SLIDER_THUMB_RADIUS
): number {
  const travel = trackWidth - thumbRadius * 2;
  if (travel <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, (x - thumbRadius) / travel));
}

/**
 * Left offset (px) for a tick label of fixed width centred on its tick,
 * clamped so the label never spills outside the track.
 */
export function sliderTickLabelLeft(
  value: number,
  min: number,
  max: number,
  trackWidth: number,
  labelWidth: number,
  thumbRadius: number = SLIDER_THUMB_RADIUS
): number {
  const center = sliderCenterX(
    sliderRatioForValue(value, min, max),
    trackWidth,
    thumbRadius
  );
  return Math.min(
    Math.max(0, trackWidth - labelWidth),
    Math.max(0, center - labelWidth / 2)
  );
}
