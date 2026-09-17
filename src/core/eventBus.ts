/**
 * Generic ordered event bus.
 *
 * Deliberately knows nothing about the game: the concrete `GameEvent` union
 * lives in `src/sim/events.ts`, above the layers it references. Every emitted
 * event is appended to an ordered log, which is the single source of truth that
 * both the renderer and the test-suite read. Listeners are dispatched
 * synchronously and in registration order so replays are deterministic.
 */

export type Listener<E> = (event: E) => void;

export class EventBus<E extends { kind: string }> {
  private readonly log: E[] = [];
  private readonly byKind = new Map<string, Listener<E>[]>();
  private readonly anyListeners: Listener<E>[] = [];
  private depth = 0;

  /** Guards against a listener that re-emits into an unbounded cycle. */
  constructor(private readonly maxReentrancy = 64) {}

  emit(event: E): E {
    this.log.push(event);
    if (this.depth >= this.maxReentrancy) {
      throw new Error(`EventBus re-entrancy limit (${this.maxReentrancy}) exceeded at '${event.kind}'`);
    }
    this.depth++;
    try {
      for (const listener of this.byKind.get(event.kind) ?? []) listener(event);
      for (const listener of this.anyListeners) listener(event);
    } finally {
      this.depth--;
    }
    return event;
  }

  emitAll(events: readonly E[]): void {
    for (const event of events) this.emit(event);
  }

  on<K extends E['kind']>(kind: K, listener: (event: Extract<E, { kind: K }>) => void): () => void {
    const list = this.byKind.get(kind) ?? [];
    list.push(listener as Listener<E>);
    this.byKind.set(kind, list);
    return () => {
      const current = this.byKind.get(kind);
      if (!current) return;
      const index = current.indexOf(listener as Listener<E>);
      if (index >= 0) current.splice(index, 1);
    };
  }

  onAny(listener: Listener<E>): () => void {
    this.anyListeners.push(listener);
    return () => {
      const index = this.anyListeners.indexOf(listener);
      if (index >= 0) this.anyListeners.splice(index, 1);
    };
  }

  /** Full ordered history since the last `clear()`. */
  history(): readonly E[] {
    return this.log;
  }

  /** Events emitted since a previously captured `mark()`. */
  since(mark: number): readonly E[] {
    return this.log.slice(mark);
  }

  mark(): number {
    return this.log.length;
  }

  clear(): void {
    this.log.length = 0;
  }
}
