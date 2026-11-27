/* Wildwood 13 computer players. */
(function (root) {
  'use strict';
  const WW = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.WW;
  const { HOUSES, ANIMALS, SET_POINTS, HT_POINTS, isWild, isCounter } = WW;

  // Rough value of the meld still achievable from a pool of cards (only matters while cards are still to be drawn).
  function potential(s, P, pool) {
    const used = f => P.used[f] || new Set();
    const cnt = (k, h, f) => pool.filter(c => c.kind === k && c.house === h && !used(f).has(c.id)).length;
    let v = 0;
    const frac4 = [0, 0.03, 0.12, 0.4, 1];
    const runFrac = [0, 0.05, 0.14, 0.3, 0.6, 1], RUN_W = 1.4;
    for (const h of HOUSES) {
      if (h === s.trump) { // runs only count in the trump house, and the run is the meld to build toward
        const counts = ANIMALS.map(k => cnt(k, h, 'run:' + h));
        const single = counts.filter(x => x >= 1).length, dbl = counts.filter(x => x >= 2).length;
        v += RUN_W * (150 * runFrac[single] + 1500 * runFrac[dbl] * 0.6);
        if (single >= 3) {
          v += 10 * pool.filter(c => c.kind === 'rabbit' && c.house === h && !used('rr:' + h).has(c.id)).length;
          // each extra Doe or Stag beyond the run's own is +40 once the run is made
          const extra = Math.max(0, cnt('doe', h, 'rx:' + h) - 1) + Math.max(0, cnt('stag', h, 'rx:' + h) - 1);
          v += 40 * extra * runFrac[single];
        }
      }
      const d = cnt('doe', h, 'pair:' + h), st = cnt('stag', h, 'pair:' + h);
      const pv = h === s.trump ? 40 : 20;
      v += Math.min(d, st) * pv + (d !== st ? pv * 0.25 : 0);
    }
    for (const k of ANIMALS) {
      const counts = HOUSES.map(h => cnt(k, h, 'set:' + k));
      const single = counts.filter(x => x >= 1).length, dbl = counts.filter(x => x >= 2).length;
      v += SET_POINTS[k] * frac4[single] + SET_POINTS[k] * 10 * frac4[dbl] * 0.6;
    }
    const hu = pool.filter(c => c.kind === 'hunter' && !used('ht').has(c.id)).length;
    const tr = pool.filter(c => c.kind === 'trap' && !used('ht').has(c.id)).length;
    v += HT_POINTS[Math.min(hu, tr)] + (hu !== tr ? 15 : 0);
    return v;
  }
  function keepValue(s, p, card, meldLeft) {
    if (!meldLeft) return 0;
    const P = s.players[p], pool = WW.poolOf(s, p);
    return potential(s, P, pool) - potential(s, P, pool.filter(c => c.id !== card.id));
  }
  function meldStillComing(s) { return !s.meldCounted; }
  const isTrumpCard = (s, c) => c.house === s.trump;
  // Meld points lost by playing a card off the table before the count (a meld only counts while intact).
  function tableLoss(s, p, card) {
    const P = s.players[p];
    if (s.meldCounted || !P.table.some(c => c.id === card.id)) return 0;
    const before = WW.meldValue(s, p).total;
    const saved = P.table; P.table = saved.filter(c => c.id !== card.id);
    const after = WW.meldValue(s, p).total; P.table = saved;
    return before - after;
  }

  function choosePlay(s, p) {
    const legal = WW.legalPlays(s, p);
    if (legal.length === 1) return legal[0].id;
    const meldLeft = meldStillComing(s);
    // Never break a meld that is scoring on the table unless forced.
    const kv = new Map(legal.map(c => { const tl = tableLoss(s, p, c); return [c.id, keepValue(s, p, c, meldLeft) + (tl ? 60 + tl : 0) + (meldLeft && isTrumpCard(s, c) ? 6 + 2 * c.rank : 0)]; }));
    const pool = WW.poolOf(s, p);
    let best = null, bestCost = Infinity;
    const consider = (c, cost) => { cost += s.rng() * 0.01; if (cost < bestCost) { bestCost = cost; best = c; } };

    // David's strategy: trump is the most valuable card. Never spend trump unless the rules force it.
    const isTrump = c => !isWild(c) && c.house === s.trump;
    const nonTrump = legal.filter(c => !isTrump(c));
    const lowestTrump = () => legal.filter(isTrump).sort((a, b) => a.rank - b.rank || kv.get(a.id) - kv.get(b.id))[0].id;
    // David: when forced to trump while cards are still being drawn, play what you have the most of
    // (a duplicate before a single), keeping single run pieces. In the play-out, play the smallest trump
    // so the high ones are left for the last trick.
    const forcedTrump = () => {
      const tr = legal.filter(c => c.house === s.trump);
      if (!meldLeft) return tr.slice().sort((a, b) => a.rank - b.rank || kv.get(a.id) - kv.get(b.id))[0].id;
      const copies = c => pool.filter(x => x.kind === c.kind && x.house === c.house).length;
      return tr.slice().sort((a, b) => copies(b) - copies(a) || kv.get(a.id) - kv.get(b.id) || a.rank - b.rank)[0].id;
    };

    if (!s.trick.length) { // leading: never lead trump unless only trump is left
      // A trump Hunter/Trap is the lowest trump: cheap, but still not led unless only trump is left.
      if (!nonTrump.length) return forcedTrump();
      const leadable = nonTrump.filter(c => !(isWild(c) && c.house === s.trump));
      if (!leadable.length) return nonTrump[0].id;
      for (const c of leadable) {
        if (isWild(c)) consider(c, meldLeft ? kv.get(c.id) + 3 : 6);
        else if (meldLeft) consider(c, kv.get(c.id) + (isCounter(c) ? 12 : 0) + c.rank);
        else consider(c, -c.rank * 4 + (c.rank < 3 ? 5 : 0));
      }
      return best.id;
    }
    // Following: if the only real cards we may play are trump, play a Hunter/Trap if we have one
    // (a trump Hunter/Trap is the cheapest trump and may even win), otherwise the lowest legal trump.
    if (!nonTrump.some(c => !isWild(c))) {
      const wild = legal.filter(c => isWild(c) && c.house !== s.trump);
      if (wild.length) { for (const c of wild) consider(c, kv.get(c.id)); return best.id; }
      return forcedTrump();
    }
    const wIdx = WW.trickWinnerIndex(s.trick, s.trump);
    const w = s.trick[wIdx].card;
    const trickPts = s.trick.filter(t => isCounter(t.card)).length * 10;
    const last = s.trick.length === s.n - 1;
    for (const c of nonTrump) {
      const k = kv.get(c.id);
      const wins = WW.beats(c, w, s.trump, WW.ledHouse(s.trick));
      if (wins) {
        let cost = k - trickPts * 0.6 - (isCounter(c) ? 6 : 0) + c.rank * (last ? 1.5 : 0.4);
        if (!last) cost -= 2;
        consider(c, cost);
      } else {
        consider(c, k + (isCounter(c) ? 10 : 0) + c.rank * 0.5);
      }
    }
    return best.id;
  }

  function chooseMelds(s, p) {
    // Lay melds greedily; hold a single when a double is close and plenty of draws remain.
    const laid = [];
    // Meld only counts if it is still on the table when the deck runs out, and laid cards can't be
    // picked back up. So hold melds in hand until the last few deals (keeps the cards flexible).
    if (WW.cardsLeftToDraw(s) > s.n * 2) return laid;
    for (let guard = 0; guard < 30; guard++) {
      const opts = WW.meldOptions(s, p);
      if (!opts.length) break;
      const plenty = s.stock.length > s.n * 3;
      const pool = WW.poolOf(s, p);
      let pickOpt = null;
      for (const o of opts) {
        if (plenty && (o.type === 'run' || o.type === 'set') && !o.key.startsWith('run2') && !o.key.startsWith('set2')) {
          const specs = o.type === 'run' ? ANIMALS.map(k => [k, o.house]) : HOUSES.map(h => [o.key.split(':')[1], h]);
          const have = specs.filter(([k, h]) => pool.filter(c => c.kind === k && c.house === h).length >= 2).length;
          if (have >= specs.length - 1) continue; // wait for the double
        }
        // A non-trump Doe & Stag (20) is weak meld: only put it down in the final window before the count.
        if (o.type === 'pair' && o.house !== s.trump && !(s.phase === 'meld' && s.finalMeld)) continue;
        if (plenty && o.type === 'ht' && o.key === 'ht1') continue; // pairs are worth far more together
        pickOpt = o; break;
      }
      if (!pickOpt) break;
      WW.layMeld(s, p, pickOpt.key); laid.push(pickOpt);
    }
    return laid;
  }
  function chooseFinal(s, p) {
    const t = s.trumpCard;
    if (!t) return 'top';
    const P = s.players[p], pool = WW.poolOf(s, p);
    const gain = potential(s, P, pool.concat([t])) - potential(s, P, pool);
    return (t.rank >= 2 || gain > 10) ? 'trump' : 'top';
  }
  const api = { choosePlay, chooseMelds, chooseFinal, potential, keepValue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WWAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
