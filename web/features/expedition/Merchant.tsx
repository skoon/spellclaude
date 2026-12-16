'use client';

import { DISMANTLE_INK, type ExpeditionState, type Stage, type Ware } from '@engine/api';
import { glyphInfo } from '@/lib/glyphs';
import { GlyphTag, RunStatus } from './parts';
import { PageHeader } from '../shell/PageHeader';
import styles from './expedition.module.css';

interface MerchantProps {
  readonly run: ExpeditionState;
  readonly shop: Extract<Stage, { kind: 'merchant' }>;
  readonly onBuy: (index: number) => void;
  readonly onSell: (index: number) => void;
  readonly onLeave: () => void;
}

const wareName = (ware: Ware): string => (ware.kind === 'glyph' ? glyphInfo(ware.glyph).name : 'Healing draught');

/** What a ware is for, in one line: the glyph's summary, or how much the draught heals. */
const wareDetail = (ware: Ware): string => (ware.kind === 'glyph' ? glyphInfo(ware.glyph).summary : `Recover ${ware.heal} HP, now.`);

/** A Merchant (§4.1): four wares, each sold once, and the Satchel to sell from. */
export function Merchant({ run, shop, onBuy, onSell, onLeave }: MerchantProps) {
  return (
    <section className={styles.screen} aria-labelledby="merchant-title">
      <PageHeader
        eyebrow="Merchant"
        title="A dealer in loose clauses"
        titleId="merchant-title"
        actions={
          <button type="button" onClick={onLeave}>
            Back to the map
          </button>
        }
      />
      <RunStatus run={run} />
      <p className={styles.prose}>Every ware is sold once. Ink you do not spend here only buys you this choice again at the next Merchant.</p>
      <ul className={styles.options} aria-label="Wares">
        {shop.wares.map((ware, i) => {
          const short = run.ink < ware.price;
          return (
            <li key={i}>
              <div className={styles.ware} data-sold={ware.sold || undefined}>
                {ware.kind === 'glyph' ? <GlyphTag glyph={ware.glyph} /> : <strong className={styles.wareName}>Healing draught</strong>}
                <span className={styles.muted}>{wareDetail(ware)}</span>
                <button type="button" disabled={ware.sold || short} aria-label={ware.sold ? `${wareName(ware)}: sold` : `Buy ${wareName(ware)} for ${ware.price} Ink`} onClick={() => onBuy(i)}>
                  {ware.sold ? 'Sold' : `Buy · ${ware.price} Ink`}
                </button>
                {!ware.sold && short && <span className={styles.muted}>{ware.price - run.ink} Ink short</span>}
              </div>
            </li>
          );
        })}
      </ul>

      <section className={styles.panel} aria-labelledby="sell-title">
        <h2 id="sell-title" className={styles.panelTitle}>
          Sell from your Satchel · {DISMANTLE_INK} Ink each
        </h2>
        {run.satchel.length === 0 ? (
          <p className={styles.muted}>Nothing loose to sell.</p>
        ) : (
          <ul className={styles.sellList}>
            {run.satchel.map((g, i) => (
              <li key={i}>
                <GlyphTag glyph={g} />
                <button type="button" aria-label={`Sell ${glyphInfo(g).name} for ${DISMANTLE_INK} Ink`} onClick={() => onSell(i)}>
                  Sell
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
