declare const brand: unique symbol;
type Brand<T, B> = T & { readonly [brand]: B };

export type EntityId = Brand<number, 'EntityId'>;
export type SpellId = Brand<string, 'SpellId'>;
export type VectorId = Brand<number, 'VectorId'>;

export const entityId = (n: number): EntityId => n as EntityId;
export const spellId = (s: string): SpellId => s as SpellId;
export const vectorId = (n: number): VectorId => n as VectorId;

/**
 * Monotonic id source. Kept as an explicit object (rather than a module-level
 * counter) so a World can be constructed, serialized and replayed without ids
 * leaking across instances.
 */
export class IdSource {
  private next = 1;

  constructor(start = 1) {
    this.next = start;
  }

  take(): number {
    return this.next++;
  }

  peek(): number {
    return this.next;
  }
}
