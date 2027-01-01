export interface AccelSample {
  x: number;
  y: number;
  z: number;
  timestamp: number;
}

export interface ShakeDetectorState {
  gx: number;
  gy: number;
  gz: number;
  initialized: boolean;
  lastTriggerMs: number;
}

export interface ShakeImpulse {
  triggered: boolean;
  ax: number;
  ay: number;
  magnitude: number;
}

export function createShakeDetectorState(): ShakeDetectorState {
  return {
    gx: 0,
    gy: 0,
    gz: 0,
    initialized: false,
    lastTriggerMs: 0,
  };
}

/**
 * Pure high-pass gravity filter + threshold detector for accelerometer shake input.
 * Works cleanly with either linear acceleration or accelerationIncludingGravity.
 */
export function processAccelSample(
  state: ShakeDetectorState,
  sample: AccelSample,
  options: {
    includesGravity?: boolean;
    threshold?: number;
    cooldownMs?: number;
  } = {},
): ShakeImpulse {
  const { includesGravity = true, threshold = 2.4, cooldownMs = 95 } = options;

  if (!state.initialized) {
    state.gx = includesGravity ? sample.x : 0;
    state.gy = includesGravity ? sample.y : 0;
    state.gz = includesGravity ? sample.z : 0;
    state.initialized = true;
    return { triggered: false, ax: 0, ay: 0, magnitude: 0 };
  }

  let lx = sample.x;
  let ly = sample.y;
  let lz = sample.z;

  if (includesGravity) {
    const alpha = 0.82;
    state.gx = alpha * state.gx + (1 - alpha) * sample.x;
    state.gy = alpha * state.gy + (1 - alpha) * sample.y;
    state.gz = alpha * state.gz + (1 - alpha) * sample.z;
    lx = sample.x - state.gx;
    ly = sample.y - state.gy;
    lz = sample.z - state.gz;
  }

  const magnitude = Math.hypot(lx, ly, lz);
  const elapsed = sample.timestamp - state.lastTriggerMs;

  if (magnitude >= threshold && elapsed >= cooldownMs) {
    state.lastTriggerMs = sample.timestamp;
    return {
      triggered: true,
      ax: lx,
      ay: ly,
      magnitude,
    };
  }

  return {
    triggered: false,
    ax: lx,
    ay: ly,
    magnitude,
  };
}

export type ShakePermissionStatus = 'idle' | 'granted' | 'denied' | 'unsupported';

interface DeviceMotionEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function isDeviceMotionSupported(): boolean {
  return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
}

export async function requestPhoneShakePermission(): Promise<ShakePermissionStatus> {
  if (!isDeviceMotionSupported()) {
    return 'unsupported';
  }
  const dme = window.DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
  const isTouchDevice =
    typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || 'ontouchstart' in window);
  if (typeof dme.requestPermission === 'function') {
    try {
      const result = await dme.requestPermission();
      if (result === 'granted') return 'granted';
      return isTouchDevice ? 'denied' : 'granted';
    } catch {
      // Desktop / non-HTTPS preview environments reject requestPermission even though listener works
      return 'granted';
    }
  }
  return 'granted';
}
