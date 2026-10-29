'use client';

import { GLOSSARY } from '@engine/api';
import { useEffect, useRef } from 'react';
import styles from './help.module.css';

const KEYS: readonly { readonly where: string; readonly keys: readonly (readonly [string, string])[] }[] = [
  { where: 'Anywhere', keys: [['?', 'Open or close this help'], ['Esc', 'Close it']] },
  {
    where: 'On a board',
    keys: [
      ['← ↑ → ↓', 'Move the cursor'],
      ['Enter / Space', 'Act on the tile: move, strike, interact or cast'],
    ],
  },
  {
    where: 'In battle',
    keys: [
      ['1–6', 'Ready the spell in that slot'],
      ['M', 'Stride'],
      ['S', 'Strike'],
      ['T', 'Steady'],
      ['I', 'Interact'],
      ['E', 'End turn'],
      ['V', 'Tactical View'],
      ['Esc', 'Cancel the readied action'],
    ],
  },
  {
    where: 'In the Scriptorium',
    keys: [
      ['Ctrl+Z', 'Undo'],
      ['Ctrl+Shift+Z', 'Redo'],
      ['Esc', 'Put an armed glyph back'],
    ],
  },
];

const GRAMMAR: readonly (readonly [string, string])[] = [
  ['Source', 'What it is made of: damage, status, the terrain it leaves.'],
  ['Form', 'What shape it takes: bolt, beam, cone, wall, zone, trap… and its AP cost.'],
  ['Behavior', 'How it moves: bounce, pierce, split, chain, home, linger. Two per clause.'],
  ['Trigger', 'When a linked clause echoes: on impact, after a delay, on death.'],
  ['Inflection', 'How it is said: range, area, potency, duration. Three per clause.'],
];

const BOARD: readonly (readonly [string, string])[] = [
  ['Solid blue outline', 'Your spell will certainly touch this tile.'],
  ['Dashed blue outline', 'It touches this tile only if a condition holds.'],
  ['Dashed green square', 'Where the readied action can go.'],
  ['Dashed red outline', 'An enemy intent lands here. Thicker means more damage.'],
  ['Numbered red badge', 'The order enemies act in, next round.'],
  ['Segmented ring', 'Rounds left on terrain, a wall or a zone: one segment per round.'],
  ['−N over a unit', 'Damage the previewed cast would deal.'],
  ['▲N', 'Raised ground, and how high.'],
];

const byTerm = (kind: 'status' | 'terrain') => GLOSSARY.filter((e) => e.kind === kind).sort((a, b) => a.term.localeCompare(b.term));

/** Typing in a field must not open help. */
const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * The help sheet: controls, the spell grammar, how to read the board, and
 * every status and terrain. One per page, opened by its button or `?`.
 */
export function Help() {
  const dialog = useRef<HTMLDialogElement>(null);
  const toggle = () => (dialog.current?.open ? dialog.current.close() : dialog.current?.showModal());

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button type="button" className={styles.open} onClick={toggle} aria-haspopup="dialog" aria-keyshortcuts="?">
        Help <kbd>?</kbd>
      </button>
      <dialog ref={dialog} className={styles.sheet} aria-labelledby="help-title">
        <div className={styles.top}>
          <h2 id="help-title">Help</h2>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close <kbd>Esc</kbd>
          </button>
        </div>

        <section aria-labelledby="help-keys">
          <h3 id="help-keys">Controls</h3>
          <div className={styles.columns}>
            {KEYS.map((group) => (
              <div key={group.where}>
                <h4 className={styles.where}>{group.where}</h4>
                <dl className={styles.keys}>
                  {group.keys.map(([key, what]) => (
                    <div key={key + what}>
                      <dt>
                        <kbd>{key}</kbd>
                      </dt>
                      <dd>{what}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="help-grammar">
          <h3 id="help-grammar">Writing a spell</h3>
          <p>
            A spell is a sentence: a primary clause, <em>[Form] of [Source]</em>, plus up to three linked clauses that echo it. The description beside
            the editor is generated from exactly what the spell will do.
          </p>
          <dl className={styles.terms}>
            {GRAMMAR.map(([term, text]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <p>
            Casting adds instability to your Flux. Push Flux past your Composure and the spell risks Paradox; its odds are shown before you cast.
            Flux falls at the end of each of your turns, and Steady lowers it further.
          </p>
        </section>

        <section aria-labelledby="help-board">
          <h3 id="help-board">Reading the board</h3>
          <dl className={styles.terms}>
            {BOARD.map(([term, text]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <p>Every terrain and Source has a pattern as well as a colour: ripples are water, crosshatch is ice, triangles are fire, zigzags are lightning.</p>
        </section>

        {(['status', 'terrain'] as const).map((kind) => (
          <section key={kind} aria-labelledby={`help-${kind}`}>
            <h3 id={`help-${kind}`}>{kind === 'status' ? 'Statuses' : 'Terrain'}</h3>
            <dl className={styles.terms}>
              {byTerm(kind).map((e) => (
                <div key={e.term}>
                  <dt>{e.term}</dt>
                  <dd>{e.text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </dialog>
    </>
  );
}
