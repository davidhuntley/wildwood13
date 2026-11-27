const assert = require('assert');
const WW = require('../engine.js');
let id = 1000;
const C = (kind, house) => ({ id: id++, kind, house, rank: (kind === 'hunter' || kind === 'trap') ? -1 : WW.RANK[kind] });
function table(handSets, trump, trick) {
  const s = WW.newGame({ players: handSets.map((_, i) => ({ name: 'P' + i })), seed: 1 });
  s.trump = trump; s.phase = 'play';
  handSets.forEach((h, i) => { s.players[i].hand = h; s.players[i].table = []; s.players[i].claimed = []; s.players[i].used = {}; s.players[i].handMeld = 0; });
  s.trick = trick || []; s.turn = (s.trick.length) % handSets.length;
  return s;
}
const names = cs => cs.map(c => c.kind + (c.house ? '/' + c.house[0] : '')).sort().join(',');
let passed = 0; const t = (n, f) => { f(); passed++; console.log('ok -', n); };

t('deck is 96 cards with right counts', () => {
  const d = WW.buildDeck(); assert.equal(d.length, 96);
  assert.equal(d.filter(c => c.kind === 'rabbit').length, 8);
  assert.equal(d.filter(c => c.kind === 'hunter').length, 4);
  assert.equal(d.filter(c => c.kind === 'trap').length, 4);
  assert.equal(d.filter(c => c.kind === 'bear' && c.house === 'hollow').length, 4);
  for (const h of WW.HOUSES) { assert.equal(d.filter(c => c.kind === 'hunter' && c.house === h).length, 1); assert.equal(d.filter(c => c.kind === 'trap' && c.house === h).length, 1); }
});
t('deal gives 13 each; a turned-up Hunter/Trap sets trump to its house (no reflip)', () => {
  let sawWild = false;
  for (let seed = 0; seed < 400; seed++) {
    const s = WW.newGame({ players: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }], seed });
    s.players.forEach(P => assert.equal(P.hand.length, 13));
    assert.equal(s.stock.length, 96 - 52 - 1); assert.equal(s.trump, s.trumpCard.house);
    if (WW.isWild(s.trumpCard)) sawWild = true;
  }
  assert.ok(sawWild, 'expected some seeds to turn up a Hunter/Trap');
});
t('leader may play anything', () => {
  const s = table([[C('fox', 'meadow'), C('bear', 'hollow'), C('hunter', 'meadow')], [C('fox', 'hollow')]], 'thicket');
  assert.equal(WW.legalPlays(s, 0).length, 3);
});
t('must follow and beat if able', () => {
  const lead = C('stag', 'hollow');
  const s = table([[], [C('fox', 'hollow'), C('bear', 'hollow'), C('wolf', 'thicket'), C('trap', 'hollow'), C('hunter', 'meadow')]], 'thicket', [{ p: 0, card: lead }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'bear/h');
});
t('follow suit but cannot beat: any of the led house', () => {
  const s = table([[], [C('fox', 'hollow'), C('doe', 'hollow'), C('bear', 'thicket')]], 'thicket', [{ p: 0, card: C('wolf', 'hollow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'doe/h,fox/h');
});
t('identical card does not beat (first played wins)', () => {
  const s = table([[], [C('wolf', 'hollow'), C('fox', 'hollow')]], 'thicket', [{ p: 0, card: C('wolf', 'hollow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'fox/h,wolf/h');
  const trick = [{ p: 0, card: C('wolf', 'hollow') }, { p: 1, card: C('wolf', 'hollow') }];
  assert.equal(WW.trickWinnerIndex(trick, 'thicket'), 0);
});
t('void in led house must trump', () => {
  const s = table([[], [C('rabbit', 'thicket'), C('bear', 'meadow')]], 'thicket', [{ p: 0, card: C('bear', 'hollow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'rabbit/t');
});
t('a trump Rabbit beats a non-trump Bear', () => {
  assert.equal(WW.trickWinnerIndex([{ p: 0, card: C('bear', 'hollow') }, { p: 1, card: C('rabbit', 'thicket') }], 'thicket'), 1);
});
t('must over-trump if already trumped and void', () => {
  const s = table([[], [], [C('doe', 'thicket'), C('wolf', 'thicket'), C('bear', 'meadow')]], 'thicket',
    [{ p: 0, card: C('fox', 'hollow') }, { p: 1, card: C('stag', 'thicket') }]);
  s.turn = 2; assert.equal(names(WW.legalPlays(s, 2)), 'wolf/t');
});
t('void in led house and trump: anything', () => {
  const s = table([[], [C('fox', 'meadow'), C('bear', 'nightwood')]], 'thicket', [{ p: 0, card: C('fox', 'hollow') }]);
  s.turn = 1; assert.equal(WW.legalPlays(s, 1).length, 2);
});
t('Hunter/Trap must follow suit like any card (no play-anytime)', () => {
  const s = table([[], [C('fox', 'meadow'), C('hunter', 'thicket')]], 'thicket', [{ p: 0, card: C('fox', 'meadow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'fox/m'); // holds Meadow: must follow, Hunter not allowed
  const s2 = table([[], [C('trap', 'meadow'), C('bear', 'hollow')]], 'thicket', [{ p: 0, card: C('wolf', 'meadow') }]);
  s2.turn = 1; assert.equal(names(WW.legalPlays(s2, 1)), 'trap/m'); // Trap of Meadow is the only Meadow card
});
t('Hunter/Trap are playable when you cannot beat the winning card', () => {
  const s = table([[], [C('fox', 'meadow'), C('trap', 'meadow'), C('bear', 'hollow')]], 'thicket', [{ p: 0, card: C('wolf', 'meadow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'fox/m,trap/m');
});
t('must beat rule: holding a higher card of the house, you cannot duck with a Hunter/Trap', () => {
  const s = table([[], [C('bear', 'meadow'), C('hunter', 'meadow')]], 'thicket', [{ p: 0, card: C('wolf', 'meadow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'bear/m');
});
t('Hunter/Trap are the weakest of their house: even a Rabbit beats them', () => {
  assert.equal(WW.trickWinnerIndex([{ p: 0, card: C('hunter', 'meadow') }, { p: 1, card: C('rabbit', 'meadow') }], 'thicket'), 1);
  assert.equal(WW.trickWinnerIndex([{ p: 0, card: C('fox', 'hollow') }, { p: 1, card: C('trap', 'hollow') }], 'thicket'), 0);
});
t('Hunter and Trap are equal: first played wins', () => {
  assert.equal(WW.trickWinnerIndex([{ p: 0, card: C('trap', 'meadow') }, { p: 1, card: C('hunter', 'meadow') }], 'thicket'), 0);
  assert.equal(WW.trickWinnerIndex([{ p: 0, card: C('hunter', 'meadow') }, { p: 1, card: C('trap', 'meadow') }], 'thicket'), 0);
  const s = table([[], [C('hunter', 'meadow'), C('bear', 'hollow')]], 'thicket', [{ p: 0, card: C('trap', 'meadow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'hunter/m'); // must follow; equal card is allowed (cannot beat)
});
t('a trump Hunter/Trap beats any non-trump card, but loses to a higher trump', () => {
  assert.equal(WW.trickWinnerIndex([{ p: 0, card: C('bear', 'hollow') }, { p: 1, card: C('trap', 'thicket') }], 'thicket'), 1);
  assert.equal(WW.trickWinnerIndex([{ p: 0, card: C('bear', 'hollow') }, { p: 1, card: C('trap', 'thicket') }, { p: 2, card: C('rabbit', 'thicket') }], 'thicket'), 2);
});
t('void in led house: a trump Hunter counts as trump for must-trump', () => {
  const s = table([[], [C('hunter', 'thicket'), C('bear', 'meadow')]], 'thicket', [{ p: 0, card: C('bear', 'hollow') }]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'hunter/t');
  const s2 = table([[], [C('hunter', 'thicket'), C('fox', 'thicket')]], 'thicket', [{ p: 0, card: C('bear', 'hollow') }, { p: 2, card: C('rabbit', 'thicket') }]);
  s2.turn = 1; assert.equal(names(WW.legalPlays(s2, 1)), 'fox/t'); // must beat the trump Rabbit
});
t('a led non-trump Hunter wins if nobody follows or trumps', () => {
  const trick = [{ p: 0, card: C('hunter', 'meadow') }, { p: 1, card: C('bear', 'hollow') }, { p: 2, card: C('wolf', 'nightwood') }];
  assert.equal(WW.ledHouse(trick), 'meadow');
  assert.equal(WW.trickWinnerIndex(trick, 'thicket'), 0);
  const trick2 = [{ p: 0, card: C('hunter', 'meadow') }, { p: 1, card: C('fox', 'meadow') }, { p: 2, card: C('bear', 'hollow') }];
  assert.equal(WW.trickWinnerIndex(trick2, 'thicket'), 1);
  const s = table([[], [C('doe', 'meadow'), C('bear', 'hollow'), C('trap', 'meadow')]], 'thicket', [trick[0]]);
  s.turn = 1; assert.equal(names(WW.legalPlays(s, 1)), 'doe/m'); // must beat the led Hunter with a real Meadow card
});
t('trick winner leads the next trick (engine)', () => {
  for (let seed = 0; seed < 40; seed++) {
    const s = WW.newGame({ players: [{ name: 'a' }, { name: 'b' }, { name: 'c' }], seed });
    let lastWinner = null, checked = 0;
    while (s.phase !== 'handover' && s.phase !== 'gameover') {
      if (s.phase === 'meld') WW.finishMeld(s, s.meldTurn);
      else if (s.phase === 'count') WW.continueAfterCount(s);
      else if (s.phase === 'choose') WW.chooseFinal(s, s.chooser, 'top');
      else {
        if (!s.trick.length && lastWinner != null) { assert.equal(s.turn, lastWinner); checked++; }
        const r = WW.playCard(s, s.turn, WW.legalPlays(s, s.turn)[0].id);
        if (r.done) lastWinner = r.winner;
      }
    }
    assert.ok(checked >= 30);
  }
});
t('melded table cards are locked: never legal before the pickup', () => {
  const s = table([[], [C('fox', 'meadow')]], 'thicket', [{ p: 0, card: C('fox', 'hollow') }]);
  s.players[1].table = [C('bear', 'hollow')]; s.turn = 1;
  assert.equal(names(WW.legalPlays(s, 1)), 'fox/m'); // the Hollow Bear on the table can't follow
  assert.throws(() => WW.playCard(s, 1, s.players[1].table[0].id));
});

function meldState(hand, trump, tableCards) {
  // a spare card stays in hand (while drawing, a meld may not use your last card in hand)
  const s = table([hand.length ? hand.concat([C('fox', 'meadow')]) : hand, []], trump); s.phase = 'meld'; s.meldTurn = 0; s.meldOrder = [1];
  s.meldOpen = [true, true]; s.finalMeld = false; s.meldCounted = false;
  if (tableCards) s.players[0].table = tableCards;
  return s;
}
const optPts = (s, key) => (WW.meldOptions(s, 0).find(o => o.key === key) || {}).points;
const run = h => WW.ANIMALS.map(k => C(k, h));
const set = k => WW.HOUSES.map(h => C(k, h));
t('run 150, double run 1500, rabbits +10 each', () => {
  assert.equal(optPts(meldState(run('hollow'), 'hollow'), 'run1:hollow'), 150);
  assert.equal(optPts(meldState(run('hollow').concat(run('hollow')), 'hollow'), 'run2:hollow'), 1500);
  assert.equal(optPts(meldState(run('hollow').concat([C('rabbit', 'hollow'), C('rabbit', 'hollow')]), 'hollow'), 'run1:hollow'), 170);
  assert.equal(optPts(meldState(run('hollow').concat(run('hollow'), [C('rabbit', 'hollow')]), 'hollow'), 'run2:hollow'), 1510);
});
t('sets: Foxes 40/400, Does 60/600, Stags 80/800, Wolves 100/1000, Bears 150/1500', () => {
  const exp = { fox: [40, 400], doe: [60, 600], stag: [80, 800], wolf: [100, 1000], bear: [150, 1500] };
  for (const k in exp) {
    assert.equal(optPts(meldState(set(k), 'thicket'), 'set1:' + k), exp[k][0], k);
    assert.equal(optPts(meldState(set(k).concat(set(k)), 'thicket'), 'set2:' + k), exp[k][1], k + ' double');
  }
});
t('Doe+Stag 20, 40 in trump', () => {
  assert.equal(optPts(meldState([C('doe', 'meadow'), C('stag', 'meadow')], 'thicket'), 'pair:meadow'), 20);
  assert.equal(optPts(meldState([C('doe', 'meadow'), C('stag', 'meadow')], 'meadow'), 'pair:meadow'), 40);
  assert.equal(optPts(meldState([C('doe', 'meadow'), C('stag', 'hollow')], 'meadow'), 'pair:meadow'), undefined);
});
t('Hunter & Trap 40 / 300 / 600 / 900', () => {
  const ht = k => { const a = []; for (let i = 0; i < k; i++) a.push(C('hunter', WW.HOUSES[i]), C('trap', WW.HOUSES[3 - i])); return a; };
  [40, 300, 600, 900].forEach((v, i) => assert.equal(optPts(meldState(ht(i + 1), 'thicket'), 'ht' + (i + 1)), v));
  assert.equal(optPts(meldState([C('hunter', 'hollow'), C('hunter', 'meadow')], 'thicket'), 'ht1'), undefined);
  assert.equal(optPts(meldState([C('hunter', 'hollow'), C('trap', 'meadow')], 'thicket'), 'ht1'), 40); // any house mix
});
t('a card can count in several melds of different kinds, but not the same kind twice', () => {
  // Bear of Hollow used in a run, then in a Bear set
  const s = meldState(run('hollow').concat([C('bear', 'nightwood'), C('bear', 'thicket'), C('bear', 'meadow')]), 'hollow');
  WW.layMeld(s, 0, 'run1:hollow');
  assert.equal(optPts(s, 'set1:bear'), 150);
  WW.layMeld(s, 0, 'set1:bear');
  assert.equal(WW.meldValue(s, 0).total, 300);
  assert.equal(WW.meldOptions(s, 0).find(o => o.key === 'run1:hollow'), undefined);
  // Doe+Stag pair from cards already in the run: no hand card -> not allowed
  assert.equal(optPts(s, 'pair:hollow'), undefined);
  s.players[0].hand.push(C('doe', 'hollow'));
  assert.equal(optPts(s, 'pair:hollow'), undefined); // a Doe & Stag of the run's house is part of the run, not an extra 20
});
t('rabbit can be added to a run laid earlier', () => {
  const s = meldState(run('meadow'), 'meadow'); WW.layMeld(s, 0, 'run1:meadow');
  s.players[0].hand.push(C('rabbit', 'meadow'));
  assert.equal(optPts(s, 'rabbit:meadow'), 10);
  WW.layMeld(s, 0, 'rabbit:meadow'); assert.equal(WW.meldValue(s, 0).total, 160);
  assert.equal(optPts(s, 'rabbit:meadow'), undefined);
});
t('meld needs at least one card from hand', () => {
  const s = meldState([], 'thicket', set('fox')); assert.equal(WW.meldOptions(s, 0).length, 0);
});
t('final deal: winner may take the trump card', () => {
  const s = WW.newGame({ players: [{ name: 'a' }, { name: 'b' }], seed: 5 });
  s.stock = s.stock.slice(-1); s.phase = 'choose'; s.chooser = 1; const tc = s.trumpCard;
  s.players.forEach(P => P.hand.pop());
  WW.chooseFinal(s, 1, 'trump');
  assert.ok(s.players[1].hand.includes(tc)); assert.equal(s.trumpCard, null); assert.equal(s.stock.length, 0);
  assert.equal(s.phase, 'meld');
});

t('meld is not scored when laid; it is counted when the deck runs out, then cards are picked up', () => {
  const s = meldState(run('hollow').concat([C('bear', 'nightwood'), C('bear', 'thicket'), C('bear', 'meadow'), C('fox', 'meadow')]), 'hollow');
  WW.layMeld(s, 0, 'run1:hollow'); WW.layMeld(s, 0, 'set1:bear');
  assert.equal(s.players[0].score, 0); assert.equal(s.players[0].table.length, 8);
  s.stock = []; s.trumpCard = null; s.finalMeld = true;
  WW.finishMeld(s, 0); s.meldTurn = 1; WW.finishMeld(s, 1);
  assert.equal(s.phase, 'count');
  assert.equal(s.players[0].score, 300); assert.equal(s.players[0].handMeld, 300);
  assert.equal(s.players[0].table.length, 0); assert.equal(s.players[0].hand.length, 10); // everything back in hand (9 + the spare)
  WW.continueAfterCount(s); assert.equal(s.phase, 'play');
  assert.equal(WW.canMeld(s, 0), false); // no melding after the count
});
t('trick points and last-trick bonus (+20) at the end of the hand', () => {
  const s = table([[C('fox', 'meadow')], [C('rabbit', 'meadow')]], 'thicket');
  s.meldCounted = true; s.players[0].handMeld = 300; s.players[0].score = 300; s.turn = 0; s.leader = 0;
  s.players[0].won = [C('bear', 'hollow'), C('stag', 'meadow')]; s.stock = []; s.trumpCard = null;
  WW.playCard(s, 0, s.players[0].hand[0].id); WW.playCard(s, 1, s.players[1].hand[0].id);
  assert.equal(s.players[0].handLast, 20);
  assert.equal(s.players[0].score, 300 + 20 + 20); // 300 meld + 2 counters (Bear, Stag) + last trick
  assert.deepEqual(s.history[0].rows[0], { name: 'P0', meld: 300, tricks: 40, last: 20, total: 340 });
});
t('two Bears alone are not a meld; Bears need all four houses (one card may also be in the run)', () => {
  const s = meldState(run('hollow').concat([C('bear', 'nightwood'), C('bear', 'meadow')]), 'hollow');
  assert.equal(optPts(s, 'set1:bear'), undefined);
  WW.layMeld(s, 0, 'run1:hollow');
  assert.equal(WW.meldOptions(s, 0).length, 0, 'nothing else to lay');
  assert.equal(s.players[0].table.length, 5); // the two Bears stay in hand
  s.players[0].hand.push(C('bear', 'thicket'));
  assert.equal(optPts(s, 'set1:bear'), 150); // Hollow Bear from the run + Nightwood + Meadow + Thicket
  WW.layMeld(s, 0, 'set1:bear'); assert.equal(WW.meldValue(s, 0).total, 300);
});
t('while drawing, a meld must leave a card in hand; the final window may use everything', () => {
  const s = meldState(set('bear'), 'meadow'); s.players[0].hand.pop(); // drop the spare: hand is just the 4 Bears
  assert.equal(optPts(s, 'set1:bear'), undefined); // would empty the hand
  s.players[0].hand.push(C('fox', 'meadow'));
  assert.equal(optPts(s, 'set1:bear'), 150);
  const f = meldState(set('bear'), 'meadow'); f.players[0].hand.pop(); f.finalMeld = true;
  assert.equal(optPts(f, 'set1:bear'), 150);
});
t('run with extra Does/Stags: 190, 230, and a Stag extra too', () => {
  assert.equal(optPts(meldState(run('hollow').concat([C('doe', 'hollow')]), 'hollow'), 'run1:hollow'), 190);
  assert.equal(optPts(meldState(run('hollow').concat([C('doe', 'hollow'), C('doe', 'hollow')]), 'hollow'), 'run1:hollow'), 230);
  assert.equal(optPts(meldState(run('hollow').concat([C('doe', 'hollow'), C('stag', 'hollow')]), 'hollow'), 'run1:hollow'), 230);
  assert.equal(optPts(meldState(run('hollow').concat([C('doe', 'meadow')]), 'hollow'), 'run1:hollow'), 150); // other house: no extra
});
t('extra Doe/Stag can be added to a run later (+40)', () => {
  const s = meldState(run('meadow'), 'meadow'); WW.layMeld(s, 0, 'run1:meadow');
  s.players[0].hand.push(C('stag', 'meadow'));
  assert.equal(optPts(s, 'extra:meadow'), 40);
  WW.layMeld(s, 0, 'extra:meadow'); assert.equal(WW.meldValue(s, 0).total, 190);
});
t('a Doe & Stag pair laid before the run is replaced by the run (upgrade, not addition)', () => {
  const s = meldState(run('meadow'), 'meadow');
  WW.layMeld(s, 0, 'pair:meadow'); assert.equal(WW.meldValue(s, 0).total, 40);
  WW.layMeld(s, 0, 'run1:meadow');
  const v = WW.meldValue(s, 0);
  assert.equal(v.total, 150); assert.equal(v.items.find(x => x.claim.type === 'pair').status, 'inrun');
});
t('meld windows: open on your meld turn and until you play; final window only on your turn', () => {
  const s = meldState([C('doe', 'meadow'), C('stag', 'meadow')], 'thicket');
  assert.equal(WW.canMeld(s, 0), true); assert.equal(WW.canMeld(s, 1), false); // P1 still waiting for its turn
  s.finalMeld = true; s.meldTurn = 1; assert.equal(WW.canMeld(s, 0), false);
});
t('runs (single and double) only in the trump house; off-trump Doe & Stag still a 20 pair', () => {
  let s = meldState(run('hollow').concat([C('doe', 'hollow')]), 'thicket');
  assert.equal(optPts(s, 'run1:hollow'), undefined);
  assert.equal(optPts(s, 'pair:hollow'), 20);
  assert.equal(optPts(meldState(run('hollow').concat(run('hollow')), 'thicket'), 'run2:hollow'), undefined);
  assert.equal(optPts(meldState(run('hollow').concat(run('hollow')), 'hollow'), 'run2:hollow'), 1500);
  assert.equal(optPts(meldState(run('hollow'), 'hollow'), 'run1:hollow'), 150);
});
t('AI lays an off-trump Doe & Stag only in the final meld window', () => {
  const AI = require('../ai.js');
  const mk = final => { const s = meldState([C('doe', 'hollow'), C('stag', 'hollow'), C('fox', 'meadow')], 'thicket'); s.stock = []; s.trumpCard = null; s.finalMeld = final; return s; };
  assert.equal(AI.chooseMelds(mk(false), 0).length, 0);
  assert.deepEqual(AI.chooseMelds(mk(true), 0).map(o => o.key), ['pair:hollow']);
  const t = meldState([C('doe', 'thicket'), C('stag', 'thicket')], 'thicket'); t.stock = []; t.trumpCard = null;
  assert.deepEqual(AI.chooseMelds(t, 0).map(o => o.key), ['pair:thicket']); // trump pair (40) is fine any time
});
{
  const AI = require('../ai.js');
  // P0 led a Meadow Fox; P1 trumped with a Thicket (trump) Wolf; P2 (the bot) has no Meadow.
  const forced = (hand, counted) => {
    const s = table([[], [], hand], 'thicket', [{ p: 0, card: C('fox', 'meadow') }, { p: 1, card: C('wolf', 'thicket') }]);
    s.turn = 2; s.meldCounted = counted; return s;
  };
  t('must-beat: trump Wolf winning, only trump Bear beats it, so the bot plays the Bear (drawing and play-out)', () => {
    for (const counted of [false, true]) {
      const s = forced([C('bear', 'thicket'), C('doe', 'thicket'), C('fox', 'thicket'), C('fox', 'thicket')], counted);
      assert.equal(names(WW.legalPlays(s, 2)), 'bear/t');
      const id = AI.choosePlay(s, 2);
      assert.equal(s.players[2].hand.find(c => c.id === id).kind, 'bear');
    }
  });
  const nonTrumpWinner = (hand, counted) => {
    const s = table([[], hand], 'thicket', [{ p: 0, card: C('bear', 'meadow') }]);
    s.turn = 1; s.meldCounted = counted; return s;
  };
  t('drawing phase: forced to trump, the bot plays a duplicate before a single', () => {
    const s = nonTrumpWinner([C('wolf', 'thicket'), C('wolf', 'thicket'), C('doe', 'thicket'), C('bear', 'hollow')], false);
    const id = AI.choosePlay(s, 1);
    assert.equal(names(s.players[1].hand.filter(c => c.id === id)), 'wolf/t');
  });
  t('play-out: forced to trump, the bot plays its smallest legal trump', () => {
    const s = nonTrumpWinner([C('wolf', 'thicket'), C('wolf', 'thicket'), C('doe', 'thicket'), C('bear', 'hollow')], true);
    const id = AI.choosePlay(s, 1);
    assert.equal(names(s.players[1].hand.filter(c => c.id === id)), 'doe/t');
  });
}
console.log(`\n${passed} tests passed`);
