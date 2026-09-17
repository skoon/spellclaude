import { EMBER_BOLT, RIME_SHARD_OF_SPLINTERS } from '@engine/api';
import { describe, expect, it } from 'vitest';
import { initialWorkshop, workshopReducer } from '@/lib/workshop';

describe('workshop reducer', () => {
  it('opens with the four starter spells, the first one open', () => {
    const state = initialWorkshop();
    expect(state.grimoire).toHaveLength(4);
    expect(state.grimoire[0]).toEqual(EMBER_BOLT);
    expect(state.grimoire[3]).toEqual(RIME_SHARD_OF_SPLINTERS);
  });

  it('edits only the open spell and records history', () => {
    let state = workshopReducer(initialWorkshop(), { type: 'open', index: 1 });
    state = workshopReducer(state, { type: 'place', path: [], glyph: { family: 'inflection', id: 'far' } });
    expect(state.grimoire[1]!.primary.inflections).toContain('far');
    expect(state.grimoire[0]).toEqual(EMBER_BOLT);
    expect(state.past).toHaveLength(1);
  });

  it('undoes and redoes', () => {
    let state = workshopReducer(initialWorkshop(), { type: 'place', path: [], glyph: { family: 'source', id: 'frost' } });
    state = workshopReducer(state, { type: 'undo' });
    expect(state.grimoire[0]).toEqual(EMBER_BOLT);
    state = workshopReducer(state, { type: 'redo' });
    expect(state.grimoire[0]!.primary.source).toBe('frost');
  });

  it('does not record an edit that changes nothing', () => {
    const state = workshopReducer(initialWorkshop(), { type: 'place', path: [], glyph: { family: 'source', id: 'fire' } });
    expect(state.past).toHaveLength(0);
  });

  it('puts an armed glyph down once it is placed, and on opening another spell', () => {
    let state = workshopReducer(initialWorkshop(), { type: 'arm', glyph: { family: 'behavior', id: 'split' } });
    state = workshopReducer(state, { type: 'place', path: [], glyph: { family: 'behavior', id: 'split' } });
    expect(state.armed).toBeNull();
    state = workshopReducer(state, { type: 'arm', glyph: { family: 'source', id: 'water' } });
    state = workshopReducer(state, { type: 'open', index: 2 });
    expect(state.armed).toBeNull();
  });

  it('starts fresh history branches after an edit', () => {
    let state = workshopReducer(initialWorkshop(), { type: 'rename', name: 'One' });
    state = workshopReducer(state, { type: 'undo' });
    state = workshopReducer(state, { type: 'rename', name: 'Two' });
    expect(state.future).toHaveLength(0);
  });
});
