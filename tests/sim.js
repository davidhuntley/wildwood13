// Plays many AI-vs-AI games and checks invariants.
const WW = require('../engine.js'), AI = require('../ai.js');
const GAMES = +process.argv[2] || 300;
let hands = 0, totalScore = 0, maxHands = 0, meldStats = {};
function auditMeld(s) {
  for (const P of s.players) {
    if (s.meldCounted && P.counted.reduce((a, x) => a + x.points, 0) !== P.handMeld) throw new Error('counted meld mismatch');
    for (const m of P.claimed) {
      const cs = m.cards, k = (m.key || '').split(':')[1];
      const cnt = (kind, house) => cs.filter(c => c.kind === kind && (house == null || c.house === house)).length;
      let ok = true;
      if ((m.type === 'run' || m.type === 'extra' || m.type === 'rabbit') && m.house !== s.trump) throw new Error('run meld outside trump: ' + m.key);
      if (m.type === 'run') { const d = m.key.startsWith('run2') ? 2 : 1; ok = ['bear', 'wolf', 'fox'].every(a => cnt(a, m.house) === d) && cnt('doe', m.house) >= d && cnt('stag', m.house) >= d && cs.every(c => c.house === m.house); }
      else if (m.type === 'set') { const d = m.key.startsWith('set2') ? 2 : 1; ok = WW.HOUSES.every(h => cnt(k, h) === d) && cs.length === 4 * d; }
      else if (m.type === 'pair') ok = cs.length === 2 && cnt('doe', m.house) === 1 && cnt('stag', m.house) === 1;
      else if (m.type === 'ht') ok = cnt('hunter') === cnt('trap') && cnt('hunter') * 2 === cs.length;
      else if (m.type === 'extra') ok = cs.every(c => (c.kind === 'doe' || c.kind === 'stag') && c.house === m.house);
      else if (m.type === 'rabbit') ok = cs.every(c => c.kind === 'rabbit' && c.house === m.house);
      if (!ok) throw new Error('invalid meld laid: ' + m.label);
    }
  }
}
function check(s) {
  auditMeld(s);
  const all = [];
  for (const P of s.players) all.push(...P.hand, ...P.table, ...P.won);
  all.push(...s.stock, ...s.trick.map(t => t.card)); if (s.trumpCard) all.push(s.trumpCard);
  const ids = new Set(all.map(c => c.id));
  if (all.length !== 96 || ids.size !== 96) throw new Error('card conservation broken: ' + all.length);
}
for (let g = 0; g < GAMES; g++) {
  const n = 2 + (g % 3);
  const s = WW.newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'AI' + i })), seed: 1000 + g });
  let steps = 0, gh = 0;
  while (s.phase !== 'gameover') {
    if (++steps > 200000) throw new Error('stuck');
    check(s);
    if (s.phase === 'meld') { for (const o of AI.chooseMelds(s, s.meldTurn)) { meldStats[o.type] = (meldStats[o.type] || 0) + 1; if (o.type === 'pair' && o.house !== s.trump) { if (!s.finalMeld) throw new Error('AI laid an off-trump Doe & Stag before the final meld window'); meldStats.offTrumpPairFinal = (meldStats.offTrumpPairFinal || 0) + 1; } } WW.finishMeld(s, s.meldTurn); }
    else if (s.phase === 'play') {
      const P = s.players[s.turn];
      if (P.hand.length + P.table.length === 0) throw new Error('turn with no cards');
      if (!s.meldCounted && !P.hand.length) throw new Error('empty hand while drawing (table cards are locked)');
      if (!s.meldCounted) { const id0 = AI.choosePlay(s, s.turn); if (!P.hand.some(c => c.id === id0)) throw new Error('played a locked table card'); }
      if (!s.meldCounted) for (let q = 0; q < s.n; q++) if (WW.meldValue(s, q).items.some(x => x.status === 'broken')) throw new Error('meld broken before count');
      const legal = WW.legalPlays(s, s.turn); if (!legal.length) throw new Error('no legal play');
      WW.playCard(s, s.turn, AI.choosePlay(s, s.turn));
    } else if (s.phase === 'choose') WW.chooseFinal(s, s.chooser, AI.chooseFinal(s, s.chooser));
    else if (s.phase === 'count') { if (s.players.some(P => P.table.length)) throw new Error('table not picked up'); WW.continueAfterCount(s); }
    else if (s.phase === 'handover') {
      hands++; gh++;
      const counters = s.players.reduce((a, P) => a + P.handTricks, 0);
      if (counters !== 500) throw new Error('trick points should total 480 + 20 last trick, got ' + counters);
      WW.nextHand(s);
    }
  }
  hands++; gh++; maxHands = Math.max(maxHands, gh);
  totalScore += Math.max(...s.players.map(P => P.score));
}
console.log(`OK: ${GAMES} games, ${hands} hands, avg ${(hands / GAMES).toFixed(1)} hands/game (max ${maxHands}), avg winning score ${(totalScore / GAMES).toFixed(0)}`);
console.log('melds laid:', meldStats);
