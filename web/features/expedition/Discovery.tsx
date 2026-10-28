'use client';

import { discoveryEvent, type ExpeditionState } from '@engine/api';
import { RunStatus } from './parts';
import { PageHeader } from '../shell/PageHeader';
import styles from './expedition.module.css';

interface DiscoveryProps {
  readonly run: ExpeditionState;
  readonly event: string;
  readonly onChoose: (option: number) => void;
}

/** A lore event: every choice states exactly what it does before you make it. */
export function Discovery({ run, event, onChoose }: DiscoveryProps) {
  const discovery = discoveryEvent(event);
  return (
    <section className={styles.screen} aria-labelledby="discovery-title">
      <PageHeader eyebrow="Discovery" title={discovery.title} titleId="discovery-title" />
      <RunStatus run={run} />
      <p className={styles.prose}>{discovery.text}</p>
      <ul className={styles.options}>
        {discovery.options.map((option, i) => (
          <li key={option.label}>
            <button type="button" onClick={() => onChoose(i)}>
              <strong>{option.label}</strong>
              <span>{option.detail}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
