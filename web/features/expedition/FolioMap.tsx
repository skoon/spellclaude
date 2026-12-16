'use client';

import { analyze, choices, glyphsOf, nodeById, scoutNode, type ExpeditionState, type MapNode, type NodeKind } from '@engine/api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NODE_LABELS, NODE_MARKS, NODE_SUMMARIES } from '@/lib/expedition';
import { Sigil } from '../sigil/Sigil';
import { PageHeader } from '../shell/PageHeader';
import { GlyphTag, RunStatus } from './parts';
import styles from './expedition.module.css';

interface FolioMapProps {
  readonly run: ExpeditionState;
  readonly onEnter: (node: MapNode) => void;
  readonly onTitle: () => void;
}

/** "Inkling ×2, Tide Acolyte": who waits at a node, counted. */
export function foesText(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(', ');
}

const LAYER_WIDTH = 104;

/**
 * The eleven layers of the Drowned Archive, entry on the left and the Warden
 * on the right. Nodes are buttons; the inked roads between them are drawn
 * underneath in the same percentage coordinates, so the two can never drift
 * apart. Focusing or hovering a node shows what it holds, and for a fight you
 * could walk to next, who waits there.
 */
export function FolioMap({ run, onEnter, onTitle }: FolioMapProps) {
  const { map } = run;
  const open = useMemo(() => choices(map, run.position), [map, run.position]);
  const reachable = new Set(open.map((n) => n.id));
  const visited = new Set(run.visited);
  const width = (layer: number) => map.nodes.filter((n) => n.layer === layer).length;
  const at = (n: MapNode) => ({ x: ((n.layer + 0.5) / map.layers) * 100, y: ((n.column + 0.5) / width(n.layer)) * 100 });
  const scouted = useMemo(() => new Map(open.map((n) => [n.id, scoutNode(run, n.id)])), [run, open]);
  const [inspected, setInspected] = useState<string>(open[0]?.id ?? run.position ?? map.nodes[0]!.id);
  const scroller = useRef<HTMLDivElement>(null);

  // Bring the next choices into view: the map is wider than most screens.
  useEffect(() => {
    const box = scroller.current;
    const layer = open[0]?.layer ?? 0;
    if (box) box.scrollLeft = Math.max(0, (layer - 1.5) * LAYER_WIDTH);
    if (open[0]) setInspected(open[0].id);
  }, [open]);

  const state = (n: MapNode): string => (n.id === run.position ? 'you are here' : reachable.has(n.id) ? 'reachable' : visited.has(n.id) ? 'visited' : 'not reachable from here');
  const foes = (n: MapNode): string | null => {
    const names = scouted.get(n.id);
    return names && names.length > 0 ? foesText(names) : null;
  };
  const shown = nodeById(map, inspected);

  return (
    <section className={styles.screen} aria-labelledby="map-title">
      <PageHeader
        eyebrow="The Drowned Archive"
        title="Choose your way"
        titleId="map-title"
        actions={
          <button type="button" onClick={onTitle}>
            Title screen
          </button>
        }
      />

      <RunStatus run={run} />

      <div className={styles.mapScroll} ref={scroller}>
        <div className={styles.map} style={{ minWidth: `${map.layers * LAYER_WIDTH}px` }}>
          <ol className={styles.layerMarks} aria-hidden="true">
            {Array.from({ length: map.layers }, (_, layer) => (
              <li key={layer}>{layer === 0 ? 'Entry' : layer === map.layers - 1 ? 'Warden' : layer + 1}</li>
            ))}
          </ol>
          <div className={styles.field}>
            <svg className={styles.edges} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {map.nodes.flatMap((from) =>
                from.next.map((id) => {
                  const to = nodeById(map, id);
                  const a = at(from);
                  const b = at(to);
                  const mid = (a.x + b.x) / 2;
                  const taken = visited.has(from.id) && visited.has(to.id);
                  const ahead = from.id === run.position;
                  return (
                    <path
                      key={`${from.id}>${id}`}
                      d={`M ${a.x} ${a.y} C ${mid} ${a.y}, ${mid} ${b.y}, ${b.x} ${b.y}`}
                      data-taken={taken || undefined}
                      data-open={ahead || undefined}
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                }),
              )}
            </svg>
            {map.nodes.map((n) => {
              const p = at(n);
              const isOpen = reachable.has(n.id);
              const scout = foes(n);
              return (
                <button
                  key={n.id}
                  type="button"
                  className={styles.node}
                  style={{ left: `${p.x}%`, top: `${p.y}%` }}
                  data-kind={n.kind}
                  data-state={n.id === run.position ? 'here' : isOpen ? 'open' : visited.has(n.id) ? 'visited' : 'closed'}
                  data-inspected={n.id === inspected || undefined}
                  aria-disabled={!isOpen}
                  aria-label={`Layer ${n.layer + 1}: ${NODE_LABELS[n.kind]}, ${state(n)}. ${NODE_SUMMARIES[n.kind]}${scout ? ` Waiting there: ${scout}.` : ''}`}
                  onClick={() => isOpen && onEnter(n)}
                  onFocus={() => setInspected(n.id)}
                  onMouseEnter={() => setInspected(n.id)}
                >
                  <span className={styles.nodeMark} aria-hidden="true">
                    {NODE_MARKS[n.kind]}
                  </span>
                  <span className={styles.nodeLabel} aria-hidden="true">
                    {NODE_LABELS[n.kind]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className={styles.scout} aria-hidden="true" data-kind={shown.kind}>
        <span className={styles.nodeMark}>{NODE_MARKS[shown.kind]}</span>
        <div>
          <p className={styles.scoutTitle}>
            {NODE_LABELS[shown.kind]}{' '}
            <span className={styles.muted}>
              · layer {shown.layer + 1} · {state(shown)}
            </span>
          </p>
          <p className={styles.muted}>{NODE_SUMMARIES[shown.kind]}</p>
          {foes(shown) && (
            <p>
              <strong>Waiting there:</strong> {foes(shown)}
            </p>
          )}
        </div>
      </div>

      <ul className={styles.legend} aria-label="Map legend">
        {(Object.keys(NODE_LABELS) as NodeKind[]).map((kind) => (
          <li key={kind} data-kind={kind}>
            <span className={styles.legendMark} aria-hidden="true">
              {NODE_MARKS[kind]}
            </span>
            {NODE_LABELS[kind]}
          </li>
        ))}
      </ul>

      <div className={styles.columns}>
        <section aria-labelledby="grimoire-title">
          <h2 id="grimoire-title" className={styles.panelTitle}>
            Grimoire
          </h2>
          <ol className={styles.spellList}>
            {run.grimoire.map((spell, i) => {
              const written = glyphsOf(spell).length > 0;
              const a = analyze(spell);
              return (
                <li key={i} className={styles.spellEntry}>
                  {written ? (
                    <>
                      <Sigil spell={spell} size={36} />
                      <div>
                        <strong>{a.name}</strong> <span className={styles.muted}>{a.validation.castable ? `${a.price.ap} AP · ${a.price.mana} mana` : 'unfinished'}</span>
                        <p className={styles.muted}>{a.description.text}</p>
                      </div>
                    </>
                  ) : (
                    <span className={styles.muted}>An empty page.</span>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
        <section aria-labelledby="satchel-title">
          <h2 id="satchel-title" className={styles.panelTitle}>
            Satchel
          </h2>
          {run.satchel.length === 0 ? (
            <p className={styles.muted}>Empty.</p>
          ) : (
            <ul className={styles.tagList}>
              {run.satchel.map((g, i) => (
                <li key={i}>
                  <GlyphTag glyph={g} />
                </li>
              ))}
            </ul>
          )}
          <p className={styles.muted}>Loose glyphs are written into spells at a Scriptorium, or one at a time with the Margin Note after a fight.</p>
        </section>
      </div>
    </section>
  );
}
