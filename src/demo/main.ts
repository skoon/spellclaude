import { Battle } from '../combat/encounter';
import { buildDemoScenario } from '../content/encounters';
import { spellRegistries } from '../content/registries';
import {
  COLLAPSING_VOID_MINE,
  GLACIAL_RICOCHET,
  IGNITING_CHAIN_LIGHTNING,
} from '../content/spells.demo';
import { compileSpell, summarizeSpell } from '../spells/compiler';
import { describeModifier, describeShape, type SpellDefinition } from '../spells/nodes';
import { LEGEND, narrate, renderBoard, renderTelegraphs, renderUnit } from './ascii';
import { DEMO_SCRIPT } from './scenario';

const rule = (label = ''): void => {
  const line = '-'.repeat(72);
  console.log(label ? `\n${label}\n${line}` : line);
};

/** Show that the three showcase spells really are assembled from the node language. */
function showSpellMatrix(definition: SpellDefinition): void {
  const compiled = compileSpell(definition, spellRegistries);
  if (!compiled.ok) {
    console.log(`  ${definition.name}: FAILED TO COMPILE`);
    for (const error of compiled.error) console.log(`    ${error.code}: ${error.message}`);
    return;
  }
  const spell = compiled.value;

  console.log(`\n  ${spell.name}`);
  console.log(`    ${spell.description}`);
  console.log(`    matrix   shape=${describeShape(spell.shape)}  essence=${spell.element.kind} (potency ${spell.element.potency})`);
  for (const modifier of spell.modifiers) console.log(`             + ${describeModifier(modifier)}`);
  for (const infusion of spell.infusions) console.log(`             ~ ${infusion.kind} x${infusion.magnitude}`);
  console.log(
    `    derived  mana ${spell.manaCost}  ap ${spell.apCost}  entropy ${spell.entropy}  range ${spell.range}  aoe ${spell.areaOfEffect}  power ${spell.power}  cd ${spell.cooldown}  friendlyFire ${spell.friendlyFire}`,
  );
  console.log('    cost breakdown:');
  for (const line of spell.costBreakdown) {
    console.log(
      `      ${line.source.padEnd(14)} mana ${String(line.mana).padStart(6)}  entropy ${String(line.entropy).padStart(5)}  power ${String(line.power).padStart(5)}   ${line.note}`,
    );
  }
}

function main(): void {
  rule('SPELL MATRIX — three spells synthesised from shape + essence + catalysts + infusions');
  for (const definition of [GLACIAL_RICOCHET, IGNITING_CHAIN_LIGHTNING, COLLAPSING_VOID_MINE]) {
    showSpellMatrix(definition);
  }

  rule('TACTICAL PROTOTYPE');
  console.log(LEGEND);

  const { ctx, player } = buildDemoScenario('spellcraft-demo');
  const battle = new Battle(ctx, { maxRounds: 12 });
  battle.start();

  for (let index = 0; index < DEMO_SCRIPT.length; index++) {
    if (battle.outcome) break;
    const turn = DEMO_SCRIPT[index]!;

    rule(`ROUND ${battle.round} — player phase`);
    console.log(renderBoard(ctx));
    for (const unit of [player, ...battle.hostileUnits()]) {
      if (ctx.world.isAlive(unit)) console.log(`  ${renderUnit(ctx, unit)}`);
    }
    const telegraphs = renderTelegraphs(ctx);
    if (telegraphs.length > 0) {
      console.log('  incoming next round:');
      for (const line of telegraphs) console.log(`  ${line}`);
    }

    console.log(`\n  plan: ${turn.note}`);
    const mark = ctx.bus.mark();
    if (ctx.world.isAlive(player)) turn.act(ctx, player);
    for (const line of narrate(ctx, ctx.bus.since(mark))) console.log(`  ${line}`);

    const enemyMark = ctx.bus.mark();
    const outcome = battle.endPlayerPhase();
    console.log('\n  -- enemy phase --');
    for (const line of narrate(ctx, ctx.bus.since(enemyMark))) console.log(`  ${line}`);
    if (outcome) break;
  }

  rule('FINAL STATE');
  console.log(renderBoard(ctx));
  for (const unit of ctx.world.livingEntities()) console.log(`  ${renderUnit(ctx, unit)}`);
  console.log(`\n  outcome: ${battle.outcome ?? 'still fighting after the scripted turns'}`);
  console.log(`  events emitted: ${ctx.bus.history().length}`);
}

main();
