/**
 * A stand-in for CanvasRenderingContext2D that records every call, with the
 * drawing state (fill, alpha, font…) at the moment of the call. jsdom has no
 * canvas; this lets the renderer run for real and be asserted on.
 */

export interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly state: Readonly<Record<string, unknown>>;
}

export interface Recording {
  readonly ctx: CanvasRenderingContext2D;
  readonly calls: Call[];
}

const INITIAL_STATE: Readonly<Record<string, unknown>> = {
  fillStyle: '#000000',
  strokeStyle: '#000000',
  lineWidth: 1,
  font: '10px sans-serif',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  globalAlpha: 1,
  lineCap: 'butt',
};

export function recordingContext(): Recording {
  const calls: Call[] = [];
  const state: Record<string, unknown> = { ...INITIAL_STATE };
  const saved: Record<string, unknown>[] = [];
  const results: Record<string, (...args: unknown[]) => unknown> = {
    save: () => saved.push({ ...state }),
    restore: () => Object.assign(state, saved.pop()),
    createPattern: (_image, repetition) => ({ pattern: calls.length, repetition }),
    measureText: (text) => ({ width: String(text).length * 6 }),
    createRadialGradient: (...args) => ({ gradient: args, addColorStop: () => undefined }),
  };
  const ctx = new Proxy(
    {},
    {
      get(_target, key) {
        if (typeof key !== 'string') return undefined;
        if (key in state) return state[key];
        return (...args: unknown[]) => {
          calls.push({ name: key, args, state: { ...state } });
          return results[key]?.(...args);
        };
      },
      set(_target, key, value) {
        state[String(key)] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, calls };
}

const recordings = new WeakMap<HTMLCanvasElement, Recording>();

/** Install on HTMLCanvasElement: each canvas keeps one recording context, as a real one keeps one context. */
export function recordingGetContext(this: HTMLCanvasElement): CanvasRenderingContext2D {
  let recording = recordings.get(this);
  if (!recording) {
    recording = recordingContext();
    recordings.set(this, recording);
  }
  return recording.ctx;
}

/** What has been drawn on a canvas in a test. */
export function recordingOf(canvas: HTMLCanvasElement): Recording {
  const recording = recordings.get(canvas);
  if (!recording) throw new Error('Nothing has drawn on this canvas');
  return recording;
}
