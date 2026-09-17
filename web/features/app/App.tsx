'use client';

import type { Incantation } from '@engine/api';
import { useState } from 'react';
import { Battle } from '../battle/Battle';
import { Scriptorium } from '../scriptorium/Scriptorium';

/**
 * The Scriptorium stays mounted (hidden) during a battle, so the grimoire,
 * undo history and arena board are exactly as you left them when you return.
 */
export function App() {
  const [grimoire, setGrimoire] = useState<readonly Incantation[] | null>(null);
  return (
    <>
      <div hidden={grimoire !== null}>
        <Scriptorium onEnterBattle={setGrimoire} />
      </div>
      {grimoire && <Battle grimoire={grimoire} onLeave={() => setGrimoire(null)} />}
    </>
  );
}
