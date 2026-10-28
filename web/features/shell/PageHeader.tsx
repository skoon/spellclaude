import type { ReactNode, Ref } from 'react';
import styles from './shell.module.css';

interface PageHeaderProps {
  /** Where you are, above the title, e.g. "The Drowned Archive". */
  readonly eyebrow: ReactNode;
  readonly title: ReactNode;
  readonly titleId: string;
  readonly headingRef?: Ref<HTMLHeadingElement>;
  /** Navigation and the screen's own commands, on the right. */
  readonly actions?: ReactNode;
  /** Lines under the title: an objective, a law, a lesson. */
  readonly children?: ReactNode;
}

/**
 * Every screen's header. The title is focusable (tabIndex −1) so the shell
 * can move focus to it when the screen changes.
 */
export function PageHeader({ eyebrow, title, titleId, headingRef, actions, children }: PageHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.heading}>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1 id={titleId} ref={headingRef} className={styles.title} tabIndex={-1}>
          {title}
        </h1>
        {children}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
