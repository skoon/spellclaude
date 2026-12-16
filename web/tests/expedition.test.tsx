import {
  encounterAction,
  enterNode,
  newProfile,
  newSession,
  startExpedition,
  type ExpeditionState,
  type Glyph,
  type Session,
  type Stage,
} from '@engine/api';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Announcer } from '@/features/announcer';
import { App } from '@/features/app/App';
import { Run } from '@/features/expedition/Run';
import { RUN_KEY, PROFILE_KEY } from '@/lib/storage';

const g = (family: Glyph['family'], id: string): Glyph => ({ family, id }) as Glyph;

/** A returning player's run: the standard kit and the whole grammar. */
function run(stage?: Stage, change: (r: ExpeditionState) => void = () => undefined): Session & { run: ExpeditionState } {
  const veteran = { ...newSession(), profile: { ...newProfile(), runs: 1 } };
  const session = startExpedition(veteran, 'hearthwright', 'component-test').session as Session & { run: ExpeditionState };
  if (stage) session.run.stage = stage;
  change(session.run);
  return session;
}

/** Render one stage of a run, with the session held the way the App holds it. */
function renderRun(initial: Session & { run: ExpeditionState }) {
  const user = userEvent.setup();
  const sessions: Session[] = [initial];
  const onSession = vi.fn((s: Session) => {
    sessions.push(s);
    view.rerender(tree(s as Session & { run: ExpeditionState }));
  });
  const tree = (s: Session & { run: ExpeditionState }) => (
    <Announcer>
      <Run session={s} onSession={onSession} onTitle={() => undefined} onFinish={() => undefined} />
    </Announcer>
  );
  const view = render(tree(initial));
  return { user, latest: () => sessions[sessions.length - 1]!, onSession };
}

describe('title screen and saving', () => {
  beforeEach(() => localStorage.clear());

  it('begins an expedition as the unlocked Discipline; the other is shown with its price', async () => {
    const user = userEvent.setup();
    render(<App />);
    const hearth = await screen.findByRole('button', { name: /Begin as Hearthwright/ });
    expect(screen.getByRole('button', { name: /Begin as Tidebinder/ })).toBeDisabled();
    expect(screen.getByText('Unlock in the Codex for 10 Insight.')).toBeInTheDocument();

    await user.click(hearth);
    // A first expedition is the tutorial: it opens on a Margin Note that says what to do.
    expect(screen.getByRole('heading', { name: 'Margin Note' })).toBeInTheDocument();
    expect(screen.getByText(/The first room is burning/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip the Margin Note' }));
    expect(screen.getByRole('heading', { name: 'Choose your way' })).toBeInTheDocument();
    expect(screen.getByLabelText('Expedition')).toHaveTextContent('HP30/30');
    expect(localStorage.getItem(RUN_KEY)).toContain('"discipline":"hearthwright"');
    expect(localStorage.getItem(PROFILE_KEY)).toContain('"runs":1');
  });

  it('continues a saved expedition after a reload', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    await user.click(await screen.findByRole('button', { name: /Begin as Hearthwright/ }));
    first.unmount();

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Expedition in progress' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { name: 'Margin Note' })).toBeInTheDocument();
  });

  it('reports an unreadable save, leaves it untouched, and discards it only when asked', async () => {
    const user = userEvent.setup();
    localStorage.setItem(RUN_KEY, '{half a save');
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Your saved expedition is damaged and could not be read. It has been left untouched.');
    expect(localStorage.getItem(RUN_KEY)).toBe('{half a save');

    await user.click(screen.getByRole('button', { name: 'Discard it' }));
    expect(localStorage.getItem(RUN_KEY)).toBeNull();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks before a new expedition replaces one in progress', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Begin as Hearthwright/ }));
    await user.click(screen.getByRole('button', { name: 'Skip the Margin Note' }));
    await user.click(screen.getByRole('button', { name: 'Title screen' }));
    await user.click(screen.getByRole('button', { name: /Begin as Hearthwright/ }));
    expect(screen.getByRole('button', { name: /Abandon the current run and begin as Hearthwright/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Expedition in progress' })).toBeInTheDocument();
  });
});

describe('the Folio map', () => {
  it('only the reachable node can be entered; entering a fight opens the battle view', async () => {
    const session = run();
    const { user, latest } = renderRun(session);
    const nodes = screen.getAllByRole('button', { name: /^Layer / });
    const closed = nodes.find((n) => n.getAttribute('aria-disabled') === 'true')!;
    await user.click(closed);
    expect(latest()).toBe(session);

    const entry = screen.getByRole('button', { name: /^Layer 1: Skirmish, reachable/ });
    await user.click(entry);
    expect(latest().run!.stage.kind).toBe('encounter');
    expect(screen.getByText(/Drowned Archive · Skirmish · layer 1/)).toBeInTheDocument();
    expect(screen.getByRole('application', { name: /Battle board/ })).toBeInTheDocument();
    expect(latest().run!.position).toBe('0-0');
  });

  it('scouts the fight you could walk to next, names every kind of stop in a legend, and spans eleven layers', () => {
    renderRun(run());
    const entry = screen.getByRole('button', { name: /^Layer 1: Skirmish, reachable/ });
    expect(entry.getAttribute('aria-label')).toMatch(/Waiting there: .+\./);
    const legend = screen.getByRole('list', { name: 'Map legend' });
    for (const label of ['Skirmish', 'Elite', 'Discovery', 'Scriptorium', 'Merchant', 'Sealed Cache', 'Warden']) expect(within(legend).getByText(label)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Layer 11: Warden/ })).toHaveLength(1);
  });
});

describe('Merchant and Sealed Cache', () => {
  const wares: Extract<Stage, { kind: 'merchant' }>['wares'] = [
    { kind: 'glyph', glyph: g('source', 'frost'), price: 12, sold: false },
    { kind: 'glyph', glyph: g('behavior', 'bounce'), price: 25, sold: false },
    { kind: 'draught', heal: 8, price: 10, sold: true },
  ];

  it('sells what you can afford, marks what is sold, and leaves the rest disabled with how short you are', async () => {
    const { user, latest } = renderRun(run({ kind: 'merchant', node: '1-0', wares }, (r) => (r.ink = 20)));
    expect(screen.getByRole('button', { name: 'Buy Bounce for 25 Ink' })).toBeDisabled();
    expect(screen.getByText('5 Ink short')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Healing draught: sold' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Buy Frost for 12 Ink' }));
    expect(latest().run!.ink).toBe(8);
    expect(latest().run!.satchel).toContainEqual(g('source', 'frost'));
    expect(screen.getByRole('button', { name: 'Frost: sold' })).toBeDisabled();
  });

  it('sells a loose glyph for Ink, and goes back to the map', async () => {
    const { user, latest } = renderRun(run({ kind: 'merchant', node: '1-0', wares }, (r) => (r.ink = 0)));
    const before = latest().run!.satchel.length;
    const sell = screen.getAllByRole('button', { name: /^Sell / })[0]!;
    await user.click(sell);
    expect(latest().run!.satchel).toHaveLength(before - 1);
    expect(latest().run!.ink).toBe(3);
    await user.click(screen.getByRole('button', { name: 'Back to the map' }));
    expect(latest().run!.stage).toEqual({ kind: 'map' });
  });

  it('a Sealed Cache hands the chosen glyph to the loot screen', async () => {
    const { user, latest } = renderRun(run({ kind: 'cache', node: '1-0', glyphs: [g('behavior', 'pierce'), g('source', 'water'), g('form', 'beam')] }));
    await user.click(screen.getByRole('button', { name: 'Take Water' }));
    expect(latest().run!.stage).toMatchObject({ kind: 'loot', glyphs: [g('source', 'water')] });
    expect(screen.getByRole('heading', { name: 'Glyphs recovered' })).toBeInTheDocument();
  });

  it('the loot screen itemises a style bounty, and taking it pays loot and bounty together', async () => {
    const bounty = [
      { reason: '2 extra kills in a single cast', ink: 6 },
      { reason: 'Won without losing HP', ink: 5 },
    ];
    const { user, latest } = renderRun(run({ kind: 'loot', node: '0-0', ink: 10, glyphs: [], then: 'map', bounty }, (r) => (r.ink = 0)));
    expect(screen.getByRole('heading', { name: 'Style bounty · +11 Ink' })).toBeInTheDocument();
    expect(screen.getByText('2 extra kills in a single cast')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Take it all' }));
    expect(latest().run!.ink).toBe(21);
  });
});

describe('between fights', () => {
  it('loot over the Satchel limit waits until enough glyphs are chosen to dismantle', async () => {
    const full = run({ kind: 'loot', node: '0-0', ink: 9, glyphs: [g('source', 'frost'), g('behavior', 'chain')], then: 'margin_note', bounty: [] }, (r) => {
      r.satchel = Array.from({ length: 11 }, () => g('inflection', 'far'));
    });
    const { user, latest } = renderRun(full);
    expect(screen.getByText('Your Satchel holds 12. Choose 1 to dismantle, for 3 Ink each.')).toBeInTheDocument();
    const take = screen.getByRole('button', { name: 'Dismantle and take the rest' });
    expect(take).toBeDisabled();

    await user.click(screen.getAllByRole('checkbox')[0]!);
    expect(take).toBeEnabled();
    await user.click(take);
    expect(latest().run!.satchel).toHaveLength(12);
    expect(latest().run!.ink).toBe(9 + 3);
    expect(screen.getByRole('heading', { name: 'Margin Note' })).toBeInTheDocument();
  });

  it('the Margin Note editor offers only glyphs you own, and refuses a second change', async () => {
    const session = run({ kind: 'margin_note' });
    const { user, latest } = renderRun(session);
    const satchel = screen.getByRole('region', { name: 'Glyph satchel' });
    expect(within(satchel).getByRole('button', { name: /^Water, .*1 left/ })).toBeInTheDocument();
    expect(within(satchel).queryByRole('button', { name: /^Lightning,/ })).not.toBeInTheDocument();
    expect(within(satchel).getByRole('button', { name: /^Fire, .*0 left/ })).toBeInTheDocument();

    // Swap Ember Bolt's Fire for Water: one change.
    await user.click(within(satchel).getByRole('button', { name: /^Water,/ }));
    await user.click(screen.getByRole('button', { name: 'Replace with Water' }));
    await user.click(screen.getByRole('button', { name: 'Keep this revision' }));
    expect(latest().run!.stage).toEqual({ kind: 'map' });
    expect(latest().run!.grimoire[0]!.primary.source).toBe('water');
    expect(latest().run!.satchel).toContainEqual(g('source', 'fire'));
  });

  it('a Margin Note with two changes is refused, with the reason', async () => {
    const session = run({ kind: 'margin_note' });
    const { user } = renderRun(session);
    const satchel = screen.getByRole('region', { name: 'Glyph satchel' });
    await user.click(within(satchel).getByRole('button', { name: /^Water,/ }));
    await user.click(screen.getByRole('button', { name: 'Replace with Water' }));
    await user.click(within(satchel).getByRole('button', { name: 'Inflections' }));
    await user.click(within(satchel).getByRole('button', { name: /^Far,/ }));
    await user.click(screen.getByRole('button', { name: /Place Far/ }));
    await user.click(screen.getByRole('button', { name: 'Keep this revision' }));
    expect(within(screen.getByRole('group', { name: 'Keep or leave' })).getByText(/Not kept: a Margin Note allows one glyph added, removed or swapped, in one spell/)).toBeInTheDocument();
  });

  it('a Discovery states each choice and applies the one taken', async () => {
    const session = run({ kind: 'discovery', node: '2-0', event: 'sealed_index' });
    const { user, latest } = renderRun(session);
    expect(screen.getByRole('heading', { name: 'The Sealed Index' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Scrape the ink from its labels/ }));
    expect(latest().run!.stage).toMatchObject({ kind: 'loot', ink: 15 });
  });

  it('a Scriptorium rests you once', async () => {
    const session = run({ kind: 'scriptorium', node: '2-0', rested: false }, (r) => {
      r.hp = 12;
    });
    const { user, latest } = renderRun(session);
    await user.click(screen.getByRole('button', { name: 'Rest: recover 9 HP' }));
    expect(latest().run!.hp).toBe(21);
    expect(screen.getByRole('button', { name: 'Rested' })).toBeDisabled();
  });
});

describe('the end of a run', () => {
  it('shows the Post-Mortem of a real defeat: the cause, the marginal note, and the killing chain to step through', async () => {
    let session: Session = enterNode(run(), '0-0').session;
    const encounter = session.run!.encounter!;
    encounter.battle.units.find((u) => u.id === encounter.player)!.hp = 1;
    for (let i = 0; i < 12 && session.run!.stage.kind === 'encounter'; i++) session = encounterAction(session, { kind: 'end_turn' }).session;
    const pm = session.run!.postmortem!;
    expect(pm).not.toBeNull();

    const { user } = renderRun(session as Session & { run: ExpeditionState });
    expect(screen.getByRole('heading', { name: 'The Apostate falls' })).toBeInTheDocument();
    expect(screen.getByText(pm.cause)).toBeInTheDocument();
    expect(screen.getByText(`“${pm.note}”`)).toBeInTheDocument();
    const chain = screen.getByRole('region', { name: 'The killing chain' });
    expect(within(chain).getAllByText(/Apostate/, { selector: 'li li' }).length).toBeGreaterThan(0);
    const previous = within(chain).getByRole('button', { name: 'Previous step' });
    if (!(previous as HTMLButtonElement).disabled) await user.click(previous);
    expect(screen.getByText(/Recorded in the Codex · \+\d+ Insight/)).toBeInTheDocument();
  });
});

describe('Apprentice mode', () => {
  function apprentice(stage?: Stage) {
    const session = startExpedition(newSession(), 'hearthwright', 'apprentice-ui').session as Session & { run: ExpeditionState };
    if (stage) session.run.stage = stage;
    return session;
  }

  it('the first Margin Note shows only Source and Form, no Arena, and the opening lesson', () => {
    renderRun(apprentice());
    expect(screen.getByText(/Swap Ember Bolt’s Fire for the Water in your Satchel/)).toBeInTheDocument();
    const satchel = screen.getByRole('region', { name: 'Glyph satchel' });
    expect(within(satchel).getAllByRole('button').map((b) => b.textContent)).toEqual(expect.arrayContaining(['Sources', 'Forms']));
    expect(within(satchel).queryByRole('button', { name: 'Behaviors' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Behavior/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+ Linked clause/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Testing Arena' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cost rows/)).not.toBeInTheDocument();
  });

  it('Show full grammar reveals every slot, and is remembered in the profile', async () => {
    const { user, latest } = renderRun(apprentice());
    await user.click(screen.getByRole('checkbox', { name: 'Show full grammar' }));
    expect(latest().profile.fullGrammar).toBe(true);
    expect(within(screen.getByRole('region', { name: 'Glyph satchel' })).getByRole('button', { name: 'Behaviors' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Testing Arena' })).toBeInTheDocument();
  });

  it('taking a new kind of glyph announces what it opens, and the editor shows it', async () => {
    const { user } = renderRun(apprentice({ kind: 'loot', node: '0-0', ink: 8, glyphs: [{ family: 'behavior', id: 'bounce' }], then: 'margin_note', bounty: [] }));
    await user.click(screen.getByRole('button', { name: 'Take it all' }));
    const notice = screen.getByRole('complementary', { name: 'New in your grimoire' });
    expect(notice).toHaveTextContent('Behaviors. Every clause has a Behavior slot now.');
    expect(within(screen.getByRole('region', { name: 'Glyph satchel' })).getByRole('button', { name: 'Behaviors' })).toBeInTheDocument();
    await user.click(within(notice).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('complementary', { name: 'New in your grimoire' })).not.toBeInTheDocument();
  });

  it('a scripted fight states its lesson under the objective', async () => {
    const { user } = renderRun(apprentice({ kind: 'map' }));
    await user.click(screen.getByRole('button', { name: /^Layer 1: Skirmish, reachable/ }));
    expect(screen.getByRole('heading', { name: 'The Smouldering Carrel' })).toBeInTheDocument();
    expect(screen.getByText(/one Water bolt into the slick ahead of the flames makes a firebreak/)).toBeInTheDocument();
  });
});
