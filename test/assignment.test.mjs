import assert from 'node:assert/strict';
import test from 'node:test';
import { assignment, exclusionConflict, randomInt } from '../public/game.js';

const participants = count => Array.from({ length: count }, (_, index) => String(index));
const allPairs = ids => ids.flatMap(giver => ids.filter(id => id !== giver).map(recipient => [giver, recipient]));
const pairKey = ([giver, recipient]) => giver + ':' + recipient;

function assertDraw(ids, exclusions, recipients) {
  const blocked = new Set(exclusions.map(pairKey));
  assert.deepEqual(new Set(recipients), new Set(ids));
  assert.equal(recipients.length, ids.length);
  for (const [index, giver] of ids.entries()) {
    const recipient = recipients[index];
    assert.notEqual(giver, recipient);
    assert.equal(blocked.has(pairKey([giver, recipient])), false);
  }
}

function* permutations(ids) {
  if (!ids.length) yield [];
  for (const [index, first] of ids.entries()) {
    const rest = ids.filter((_, position) => position !== index);
    for (const tail of permutations(rest)) yield [first, ...tail];
  }
}

test('gruppi senza esclusioni anche ai limiti', () => {
  assert.equal(assignment([]), null);
  assert.equal(assignment(['uno']), null);
  assert.equal(assignment(['uno', 'uno']), null);
  assert.throws(() => randomInt(0), RangeError);
  for (const size of [2, 3, 10, 60, 1000]) {
    const ids = participants(size);
    for (let run = 0; run < 50; run++) assertDraw(ids, [], assignment(ids));
  }
});

test('tutte le configurazioni di esclusioni da 2 a 4 persone, confrontate con tutte le permutazioni', () => {
  for (const size of [2, 3, 4]) {
    const ids = participants(size);
    const pairs = allPairs(ids);
    const candidates = [...permutations(ids)].filter(order => order.every((recipient, index) => recipient !== ids[index]));
    for (let mask = 0; mask < 2 ** pairs.length; mask++) {
      const exclusions = pairs.filter((_, index) => mask & (1 << index));
      const blocked = new Set(exclusions.map(pairKey));
      const possible = candidates.some(order => order.every((recipient, index) => !blocked.has(pairKey([ids[index], recipient]))));
      const result = assignment(ids, exclusions);
      const conflict = exclusionConflict(ids, exclusions);
      if (possible) {
        assertDraw(ids, exclusions, result);
        assert.equal(conflict, null);
      } else {
        assert.equal(result, null);
        const reachable = new Set(conflict.givers.flatMap(giver => ids.filter(recipient =>
          giver !== recipient && !blocked.has(pairKey([giver, recipient])))));
        assert.deepEqual(new Set(conflict.recipients), reachable);
        assert(conflict.givers.length > reachable.size);
      }
    }
  }
});

test('gruppo grande con un solo abbinamento possibile e conflitto con candidati per tutti', () => {
  const ids = participants(160);
  const cycle = ids.map((_, index) => ids[(index + 1) % ids.length]);
  const exclusions = allPairs(ids).filter(([giver, recipient]) => recipient !== cycle[Number(giver)]);
  assert.deepEqual(assignment(ids, exclusions), cycle);
  assertDraw(ids, exclusions, cycle);

  const swap = [['0', '2'], ['1', '2']];
  const contested = exclusions.filter(([giver, recipient]) => giver !== '0' || recipient !== '2');
  contested.push(['0', '1']);
  const conflict = exclusionConflict(ids, contested);
  assert.deepEqual(new Set(conflict.givers), new Set(swap.map(([giver]) => giver)));
  assert.deepEqual(conflict.recipients, ['2']);
  assert.equal(assignment(ids, contested), null);
});
