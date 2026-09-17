import { TUNING } from '../content/tuning';
import type { SimContext } from '../sim/context';
import { scaled, type DamagePacket } from '../sim/damagePacket';
import { applyStatus, consumeStatus, getStatus } from './apply';

/**
 * Elemental combination table.
 *
 * Applied *before* mitigation so combos amplify the raw hit rather than
 * whatever survives armor. Each rule either consumes the enabling status
 * (a one-shot payoff you have to re-set up) or leaves it (an ongoing
 * vulnerability) — that choice is the balance lever.
 */
export function resolveElementalCombos(ctx: SimContext, packet: DamagePacket): DamagePacket {
  const target = packet.target;
  const fire = (name: string): void => {
    ctx.emit({ kind: 'combo.triggered', name, entity: target, element: packet.element });
  };

  switch (packet.element) {
    case 'kinetic': {
      // Frozen bodies are brittle: force shatters them outright.
      if (getStatus(ctx, target, 'frozen')) {
        consumeStatus(ctx, target, 'frozen', 'shatter');
        fire('shatter');
        return scaled(packet, TUNING.combos.shatterMultiplier, 'shatter');
      }
      return packet;
    }

    case 'voltage': {
      // Water carries the charge. The surface-level conduction flood is handled
      // in `surfaces/propagation`; this is the personal-contact half.
      if (getStatus(ctx, target, 'wet')) {
        fire('conduction');
        applyStatus(ctx, target, 'shocked', 2, { source: packet.source });
        return scaled(packet, TUNING.combos.conductionMultiplier, 'conduction');
      }
      return packet;
    }

    case 'pyro': {
      if (getStatus(ctx, target, 'oiled')) {
        consumeStatus(ctx, target, 'oiled', 'ignition');
        applyStatus(ctx, target, 'burning', 3, { stacks: 2, source: packet.source });
        fire('ignition');
        return scaled(packet, TUNING.combos.ignitionMultiplier, 'ignition');
      }
      // Fire strips the wet layer instead of burning through it.
      if (getStatus(ctx, target, 'wet')) {
        consumeStatus(ctx, target, 'wet', 'evaporation');
        fire('evaporation');
        return scaled(packet, 0.6, 'dampened');
      }
      return packet;
    }

    case 'cryo': {
      // Cryo on a wet target skips the chill ramp and freezes immediately.
      if (getStatus(ctx, target, 'wet')) {
        consumeStatus(ctx, target, 'wet', 'flash_freeze');
        applyStatus(ctx, target, 'frozen', TUNING.statuses.frozenDuration, { source: packet.source });
        fire('flash_freeze');
        return packet;
      }
      const chilled = getStatus(ctx, target, 'chilled');
      if (chilled && chilled.stacks >= TUNING.statuses.chilledToFrozen) {
        consumeStatus(ctx, target, 'chilled', 'deep_freeze');
        applyStatus(ctx, target, 'frozen', TUNING.statuses.frozenDuration, { source: packet.source });
        fire('deep_freeze');
      }
      // Cold puts out a fire on contact.
      if (getStatus(ctx, target, 'burning')) {
        consumeStatus(ctx, target, 'burning', 'extinguish');
        fire('extinguish');
      }
      return packet;
    }

    case 'void': {
      // Void compounds on its own mark.
      if (getStatus(ctx, target, 'void_marked')) {
        consumeStatus(ctx, target, 'void_marked', 'collapse');
        fire('collapse');
        return scaled(packet, 1.5, 'collapse');
      }
      return packet;
    }

    case 'radiant': {
      // Light burns off corruption; the payoff is removing the debuff, not damage.
      if (getStatus(ctx, target, 'void_marked')) {
        consumeStatus(ctx, target, 'void_marked', 'purge');
        fire('purge');
      }
      return packet;
    }

    case 'toxic':
      return packet;
  }
}
