'use client';

import { analyze, choices, glyphsOf, type ExpeditionState, type MapNode } from '@engine/api';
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

/**
 * The seven layers of the Drowned Archive, entry on the left and the Warden on
 * the right. Nodes are buttons; the lines between them are drawn underneath,
 * in the same percentage coordinates, so the two can never drift apart.
 */
export function FolioMap({ run, onEnter, onTitle }: FolioMapProps) {
  const { map } = run;
  const reachable = new Set(choices(map, run.position).map((n) => n.id));
  const visited = new Set(run.visited);
  const width = (layer: number) => map.nodes.filter((n) => n.layer === layer).length;
  const at = (n: MapNode) => ({ x: ((n.layer + 0.5) / map.layers) * 100, y: ((n.column + 0.5) / width(n.layer)) * 100 });

  const state = (n: MapNode): string =>
    n.id === run.position ? 'you are here' : reachable.has(n.id) ? 'reachable' : visited.has(n.id) ? 'visited' : 'not reachable from here';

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

      <div className={styles.mapScroll}>
        <div className={styles.map}>
          <svg className={styles.edges} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {map.nodes.flatMap((from) =>
              from.next.map((id) => {
                const to = map.nodes.find((n) => n.id === id)!;
                const a = at(from);
                const b = at(to);
                const taken = visited.has(from.id) && visited.has(to.id);
                const open = from.id === run.position;
                return <line key={`${from.id}>${id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} data-taken={taken || undefined} data-open={open || undefined} vectorEffect="non-scaling-stroke" />;
              }),
            )}
          </svg>
          {map.nodes.map((n) => {
            const p = at(n);
            const open = reachable.has(n.id);
            return (
              <button
                key={n.id}
                type="button"
                className={styles.node}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                data-kind={n.kind}
                data-state={n.id === run.position ? 'here' : open ? 'open' : visited.has(n.id) ? 'visited' : 'closed'}
                aria-disabled={!open}
                aria-label={`Layer ${n.layer + 1}: ${NODE_LABELS[n.kind]}, ${state(n)}. ${NODE_SUMMARIES[n.kind]}`}
                onClick={() => open && onEnter(n)}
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
