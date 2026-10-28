'use client';

import { GLOSSARY, type GlossaryEntry } from '@engine/api';
import { useId, useState, type KeyboardEvent } from 'react';
import styles from './help.module.css';

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PATTERN = new RegExp(`\\b(${GLOSSARY.map((e) => escape(e.term)).join('|')})\\b`, 'gi');
const BY_TERM = new Map(GLOSSARY.map((e) => [e.term.toLowerCase(), e]));

/**
 * Text with its keywords made explainable (GAME_DESIGN.md §8.4): every status
 * and terrain word is a button that opens its definition in place. Built from
 * the same glossary the engine's rules are described by.
 */
export function Keyworded({ text }: { text: string }) {
  const parts: (string | { word: string; entry: GlossaryEntry })[] = [];
  let last = 0;
  for (const match of text.matchAll(PATTERN)) {
    const entry = BY_TERM.get(match[0].toLowerCase());
    if (!entry || match.index === undefined) continue;
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push({ word: match[0], entry });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts.map((p, i) => (typeof p === 'string' ? p : <Term key={i} word={p.word} entry={p.entry} />))}</>;
}

function Term({ word, entry }: { word: string; entry: GlossaryEntry }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <span className={styles.term}>
      <button type="button" className={styles.word} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} onKeyDown={onKey}>
        {word}
      </button>
      {open && (
        <span id={id} className={styles.definition} role="note">
          <span className={styles.kind}>{entry.kind === 'status' ? 'Status' : 'Terrain'}</span> {entry.text}
        </span>
      )}
    </span>
  );
}
