import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { generateNodeMap, nodeById, reachableNodes } from '../src/run/nodeMap';
import { rollLoot } from '../src/run/loot';
import { applyResearch, newLedger } from '../src/run/unlocks';
import { availableMoves, endRun, enterNode, startRun } from '../src/run/runState';

describe('node map', () => {
  it('reaches every node from the entry layer', () => {
    for (let seed = 0; seed < 25; seed++) {
      const map = generateNodeMap(new Rng(seed));
      expect(reachableNodes(map).size, `seed ${seed}`).toBe(map.nodes.length);
    }
  });

  it('ends in a single boss', () => {
    const map = generateNodeMap(new Rng('boss'));
    const last = map.nodes.filter((node) => node.layer === map.layers - 1);
    expect(last).toHaveLength(1);
    expect(last[0]!.kind).toBe('boss');
    expect(last[0]!.next).toEqual([]);
  });

  it('opens on combat, so the first choice is never a free reward', () => {
    const map = generateNodeMap(new Rng('entry'));
    for (const id of map.entry) expect(nodeById(map, id)!.kind).toBe('combat');
  });

  it('only ever links forward, one layer at a time', () => {
    const map = generateNodeMap(new Rng('layers'));
    for (const node of map.nodes) {
      for (const next of node.next) {
        expect(nodeById(map, next)!.layer).toBe(node.layer + 1);
      }
    }
  });

  it('regenerates identically from the same seed', () => {
    const a = generateNodeMap(new Rng('same'));
    const b = generateNodeMap(new Rng('same'));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(generateNodeMap(new Rng('other')))).not.toBe(JSON.stringify(a));
  });
});

describe('loot', () => {
  it('drops more from an elite than from a normal fight, and nothing from a rest', () => {
    expect(rollLoot(new Rng(1), 'elite').length).toBeGreaterThan(rollLoot(new Rng(1), 'combat').length);
    expect(rollLoot(new Rng(1), 'rest')).toHaveLength(0);
    expect(rollLoot(new Rng(1), 'boss').length).toBeGreaterThan(rollLoot(new Rng(1), 'elite').length);
  });

  it('is reproducible from a seed', () => {
    expect(rollLoot(new Rng('l'), 'boss')).toEqual(rollLoot(new Rng('l'), 'boss'));
  });

  it('favours the parts that recombine over the parts that raise the ceiling', () => {
    const rng = new Rng('distribution');
    const counts = new Map<string, number>();
    for (let i = 0; i < 400; i++) {
      for (const item of rollLoot(rng, 'elite')) {
        counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
      }
    }
    expect(counts.get('catalyst') ?? 0).toBeGreaterThan(counts.get('focus') ?? 0);
  });
});

describe('unlock ledger', () => {
  it('starts with a deliberately narrow toolkit', () => {
    const ledger = newLedger();
    expect(ledger.archetypes.has('kinetic')).toBe(true);
    expect(ledger.archetypes.has('void')).toBe(false);
    expect(ledger.baseSockets).toBe(3);
  });

  it('grants archetypes and sockets through research', () => {
    const ledger = newLedger();
    expect(applyResearch(ledger, 'archetype.cryo')).toBe(true);
    expect(ledger.archetypes.has('cryo')).toBe(true);

    expect(applyResearch(ledger, 'socket.fifth')).toBe(true);
    expect(ledger.baseSockets).toBe(5);
  });

  it('never applies the same research twice, or an unknown node', () => {
    const ledger = newLedger();
    applyResearch(ledger, 'socket.fourth');
    expect(applyResearch(ledger, 'socket.fourth')).toBe(false);
    expect(applyResearch(ledger, 'not.a.real.node')).toBe(false);
  });

  it('never lowers the socket budget by applying a smaller upgrade later', () => {
    const ledger = newLedger();
    applyResearch(ledger, 'socket.fifth');
    applyResearch(ledger, 'socket.fourth');
    expect(ledger.baseSockets).toBe(5);
  });
});

describe('run state', () => {
  it('starts with the focus the ledger has earned', () => {
    const ledger = newLedger();
    applyResearch(ledger, 'socket.fifth');
    const run = startRun('run-1', ledger);
    expect(run.inventory).toContainEqual({ kind: 'focus', sockets: 5 });
  });

  it('offers the entry layer first, then only the routes out of the current node', () => {
    const run = startRun('run-2', newLedger());
    expect(availableMoves(run)).toEqual([...run.map.entry]);

    const first = run.map.entry[0]!;
    enterNode(run, first);
    expect(availableMoves(run)).toEqual(nodeById(run.map, first)!.next);
  });

  it('refuses to travel to a node that is not connected', () => {
    const run = startRun('run-3', newLedger());
    const unreachable = run.map.nodes.find((node) => node.layer === 3)!;
    expect(enterNode(run, unreachable.id)).toBeNull();
    expect(run.visited).toHaveLength(0);
  });

  it('awards loot and knowledge for a cleared node', () => {
    const run = startRun('run-4', newLedger());
    const before = run.inventory.length;
    const resolution = enterNode(run, run.map.entry[0]!);

    expect(resolution).not.toBeNull();
    expect(run.inventory.length).toBe(before + resolution!.loot.length);
    expect(run.knowledge).toBeGreaterThan(0);
  });

  it('heals at a rest node without exceeding the cap', () => {
    const run = startRun('run-5', newLedger());
    run.health = run.maxHealth - 5;

    // Walk until a rest node turns up on the route.
    for (let step = 0; step < 6; step++) {
      const next = availableMoves(run).find((id) => nodeById(run.map, id)!.kind === 'rest');
      if (next !== undefined) {
        enterNode(run, next);
        expect(run.health).toBe(run.maxHealth);
        return;
      }
      const any = availableMoves(run)[0];
      if (any === undefined) break;
      enterNode(run, any);
    }
  });

  it('records the deepest layer reached on death, and counts only survivals as completions', () => {
    const ledger = newLedger();
    const run = startRun('run-6', ledger);
    enterNode(run, run.map.entry[0]!);
    enterNode(run, availableMoves(run)[0]!);

    endRun(run, ledger, true);
    expect(run.status).toBe('dead');
    expect(ledger.deepestLayer).toBe(1);
    expect(ledger.runsCompleted).toBe(0);

    const second = startRun('run-7', ledger);
    endRun(second, ledger, false);
    expect(ledger.runsCompleted).toBe(1);
  });

  it('carries unlocks across permadeath', () => {
    const ledger = newLedger();
    applyResearch(ledger, 'archetype.voltage');
    const run = startRun('run-8', ledger);
    endRun(run, ledger, true);

    const nextRun = startRun('run-9', ledger);
    expect(ledger.archetypes.has('voltage')).toBe(true);
    expect(nextRun.status).toBe('in_progress');
  });

  it('is fully reproducible from its seed', () => {
    const play = (seed: string) => {
      const run = startRun(seed, newLedger());
      const path: number[] = [];
      for (let i = 0; i < 4; i++) {
        const next = availableMoves(run)[0];
        if (next === undefined) break;
        enterNode(run, next);
        path.push(next);
      }
      return { path, inventory: JSON.stringify(run.inventory), knowledge: run.knowledge };
    };
    expect(play('deterministic')).toEqual(play('deterministic'));
  });
});
