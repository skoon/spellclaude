'use client';

import { APOSTATE, pathKey, type Analysis, type Incantation } from '@engine/api';
import { useId } from 'react';
import { signed, sourceColor } from '@/lib/glyphs';
import { clauseLabel } from './IncantationEditor';
import styles from './scriptorium.module.css';

interface FolioProps {
  readonly spell: Incantation;
  readonly analysis: Analysis;
  readonly highlight: string | null;
  readonly onRename: (name: string) => void;
}

const percent = (n: number): string => `${Math.round(n * 100)}%`;

export function Folio({ spell, analysis, highlight, onRename }: FolioProps) {
  const nameId = useId();
  const { price, validation, description, lint } = analysis;
  const overComposure = price.instability > APOSTATE.composure;

  return (
    <section className={styles.folio} aria-labelledby="folio-title">
      <h2 id="folio-title" className={styles.panelTitle}>
        Folio
      </h2>

      <div className={styles.nameRow}>
        <Sigil spell={spell} />
        <div className={styles.nameField}>
          <label htmlFor={nameId} className="visually-hidden">
            Spell name
          </label>
          <input
            id={nameId}
            className={styles.nameInput}
            value={spell.name ?? ''}
            placeholder={analysis.generatedName}
            onChange={(e) => onRename(e.target.value)}
          />
          {spell.name && spell.name !== analysis.generatedName && <p className={styles.hint}>Generated name: {analysis.generatedName}</p>}
        </div>
      </div>

      <div className={styles.description} aria-live="off">
        {description.clauses.map((c) => (
          <p key={pathKey(c.path)} data-highlight={highlight === (c.path.join('.') || 'primary') || undefined}>
            {c.text}
          </p>
        ))}
      </div>

      <div role="group" aria-label="Cost">
      <dl className={styles.costs}>
        <div>
          <dt>AP</dt>
          <dd>
            <span className={styles.pips} aria-label={`${price.ap} of ${APOSTATE.ap}`}>
              {Array.from({ length: APOSTATE.ap }, (_, i) => (
                <span key={i} data-on={i < price.ap || undefined} />
              ))}
            </span>
          </dd>
        </div>
        <div>
          <dt>Mana</dt>
          <dd className={styles.number}>
            {price.mana}
            <span className={styles.of16}>/ {APOSTATE.mana}</span>
          </dd>
        </div>
        <div>
          <dt>Cooldown</dt>
          <dd className={styles.number}>{price.cooldown === 0 ? '—' : `${price.cooldown} rnd`}</dd>
        </div>
        <div className={styles.instability}>
          <dt>Instability</dt>
          <dd>
            <span className={styles.number} data-over={overComposure || undefined}>
              {price.instability}
            </span>
            <meter
              className={styles.meter}
              min={0}
              max={20}
              low={APOSTATE.composure}
              high={APOSTATE.composure + 1}
              optimum={0}
              value={Math.min(20, price.instability)}
              aria-label={`Instability ${price.instability} against Composure ${APOSTATE.composure}`}
            />
            <span className={styles.composureNote}>Composure {APOSTATE.composure}</span>
          </dd>
        </div>
      </dl>
      </div>

      <p className={styles.paradox} data-uncertain={analysis.paradoxAtRest > 0 || undefined}>
        {analysis.paradoxAtRest > 0 ? (
          <>
            <strong>Paradox {percent(analysis.paradoxAtRest)}</strong> even from zero Flux. Fizzle 40% · Misfire 30% · Surge 20% · Wild 10%.
          </>
        ) : (
          <>No Paradox from zero Flux. Casting it again this encounter adds +1 instability each time.</>
        )}
      </p>

      <details className={styles.rows}>
        <summary>Cost rows ({price.rows.length})</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Clause</th>
              <th scope="col">Glyph</th>
              <th scope="col">Mana</th>
              <th scope="col">Instab.</th>
            </tr>
          </thead>
          <tbody>
            {price.rows.map((row, i) => (
              <tr key={i} data-family={row.family}>
                <td>{row.path.length === 0 ? 'Primary' : row.path.map((n) => n + 1).join('.')}</td>
                <td>{row.label}</td>
                <td>{signed(row.mana)}</td>
                <td>{signed(row.instability)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>
                Total
              </th>
              <td>{price.mana}</td>
              <td>{price.instability}</td>
            </tr>
          </tfoot>
        </table>
      </details>

      {(validation.errors.length > 0 || validation.sealed.length > 0 || lint.length > 0) && (
        <ul className={styles.issues} aria-label="Problems and warnings">
          {validation.errors.map((e, i) => (
            <li key={`e${i}`} data-severity="error">
              <span className={styles.issueWhere}>{clauseLabel(e.path)}</span> {e.message}
            </li>
          ))}
          {validation.sealed.map((s, i) => (
            <li key={`s${i}`} data-severity="sealed">
              <span className={styles.issueWhere}>{clauseLabel(s.path)}</span> {s.label} is sealed in this build: it can be priced, not cast.
            </li>
          ))}
          {lint.map((n, i) => (
            <li key={`l${i}`} data-severity={n.severity}>
              <span className={styles.issueWhere}>{clauseLabel(n.path)}</span> {n.message}
            </li>
          ))}
        </ul>
      )}

      <p className={styles.castState} data-ok={validation.castable || undefined}>
        {validation.castable ? 'Ready to prepare and cast.' : validation.errors.length > 0 ? 'Not yet a legal spell.' : 'Legal, but sealed in this build.'}
      </p>
    </section>
  );
}

const FORM_SHAPES: Readonly<Record<string, string>> = {
  projectile: 'M24 4 L44 24 L24 44 L4 24 Z',
  beam: 'M4 18 H44 V30 H4 Z',
  cone: 'M24 4 L44 44 H4 Z',
  wave: 'M4 30 Q14 10 24 30 T44 30 V44 H4 Z',
  wall: 'M10 4 H38 V44 H10 Z',
  zone: 'M24 4 A20 20 0 1 1 23.99 4 Z',
  trap: 'M4 4 H44 V44 H4 Z',
  shield: 'M24 4 L44 12 V26 Q44 40 24 44 Q4 40 4 26 V12 Z',
  enchantment: 'M22 4 H26 V32 H34 V36 H26 V44 H22 V36 H14 V32 H22 Z',
  summon: 'M24 4 L30 18 L44 18 L33 28 L37 44 L24 35 L11 44 L15 28 L4 18 L18 18 Z',
};

/** Outer silhouette from the Form, fill from the Source, a notch per Behavior, a dot per linked clause. */
function Sigil({ spell }: { spell: Incantation }) {
  const { form, source, behaviors } = spell.primary;
  return (
    <svg className={styles.sigil} viewBox="0 0 48 48" role="img" aria-label="Spell sigil">
      <path d={form ? FORM_SHAPES[form] : FORM_SHAPES.zone} fill={source ? sourceColor(source) : 'var(--surface-sunk)'} stroke="var(--ink)" strokeWidth="1.5" />
      {behaviors.map((_, i) => (
        <rect key={i} x={20 + i * 6} y={1} width={4} height={6} fill="var(--ink)" />
      ))}
      {spell.links.map((_, i) => (
        <circle key={i} cx={10 + i * 8} cy={46} r={2} fill="var(--lapis)" />
      ))}
    </svg>
  );
}
