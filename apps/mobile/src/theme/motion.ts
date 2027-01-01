import { Easing } from 'react-native-reanimated';
import { MOTION_BEZIER_OUT } from './tokens';

export function resolveEaseOut() {
  return typeof Easing.bezier === 'function'
    ? Easing.bezier(...MOTION_BEZIER_OUT)
    : Easing.out(Easing.cubic);
}

function sampleCubicBezier(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

function sampleCubicBezierDerivative(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2);
}

export function computeCubicBezierProgress(
  t: number,
  x1: number = MOTION_BEZIER_OUT[0],
  y1: number = MOTION_BEZIER_OUT[1],
  x2: number = MOTION_BEZIER_OUT[2],
  y2: number = MOTION_BEZIER_OUT[3]
): number {
  if (t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return 1;
  }

  let u = t;
  for (let i = 0; i < 8; i += 1) {
    const xErr = sampleCubicBezier(u, x1, x2) - t;
    if (Math.abs(xErr) < 1e-6) {
      return sampleCubicBezier(u, y1, y2);
    }
    const slope = sampleCubicBezierDerivative(u, x1, x2);
    if (Math.abs(slope) < 1e-6) {
      break;
    }
    const next = u - xErr / slope;
    if (next < 0 || next > 1) {
      break;
    }
    u = next;
  }

  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 12; i += 1) {
    const x = sampleCubicBezier(u, x1, x2);
    if (Math.abs(x - t) < 1e-6) {
      break;
    }
    if (x < t) {
      lo = u;
    } else {
      hi = u;
    }
    u = (lo + hi) / 2;
  }

  return sampleCubicBezier(u, y1, y2);
}
