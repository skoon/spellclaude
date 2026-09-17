import type { StatusDefinition } from './definition';
import type { StatusId } from './ids';

export class StatusRegistry {
  private readonly entries = new Map<StatusId, StatusDefinition>();

  constructor(definitions: readonly StatusDefinition[] = []) {
    for (const definition of definitions) this.register(definition);
  }

  register(definition: StatusDefinition): void {
    this.entries.set(definition.id, definition);
  }

  get(id: StatusId): StatusDefinition | undefined {
    return this.entries.get(id);
  }

  require(id: StatusId): StatusDefinition {
    const definition = this.entries.get(id);
    if (!definition) throw new Error(`No status definition registered for '${id}'`);
    return definition;
  }

  all(): StatusDefinition[] {
    return [...this.entries.values()];
  }
}
