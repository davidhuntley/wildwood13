/* Wildwood 13 rules engine (pure logic, no DOM). Works in browser (window.WW) and Node (require). */
(function (root) {
  'use strict';
  const HOUSES = ['nightwood', 'thicket', 'hollow', 'meadow'];
  const HOUSE_INFO = {
    nightwood: { name: 'Nightwood', icon: '\u{1F319}', color: '#3d3a8c' },
    thicket: { name: 'Thicket', icon: '\u{1F353}', color: '#a3263a' },
    hollow: { name: 'Hollow', icon: '\u{1F344}', color: '#2f6b35' },
    meadow: { name: 'Meadow', icon: '\u{1F33C}', color: '#b8892a' },
  };
  const ANIMALS = ['bear', 'wolf', 'stag', 'doe', 'fox'];
  const RANK = { bear: 5, wolf: 4, stag: 3, doe: 2, fox: 1, rabbit: 0 };
  const KIND_NAME = { bear: 'Bear', wolf: 'Wolf', stag: 'Stag', doe: 'Doe', fox: 'Fox', rabbit: 'Rabbit', hunter: 'Hunter', trap: 'Trap' };
  const SET_POINTS = { fox: 40, doe: 60, stag: 80, wolf: 100, bear: 150 };
  const SET_NAME = { fox: 'Foxes', doe: 'Does', stag: 'Stags', wolf: 'Wolves', bear: 'Bears' };
  const RUN_POINTS = 150, DOUBLE_RUN_POINTS = 1500, RABBIT_RUN_BONUS = 10, RUN_EXTRA_BONUS = 40;
  const LAST_TRICK_BONUS = 20; // 'per deck'; this 96-card deck counts as one deck (two Pinochle decks)
  const HT_POINTS = [0, 40, 300, 600, 900];
  const WIN_SCORE = 5000;

  function buildDeck() {
    const deck = []; let id = 0;
    for (const h of HOUSES) {
      for (const k of ANIMALS) for (let c = 0; c < 4; c++) deck.push({ id: id++, kind: k, house: h, rank: RANK[k] });
      for (let c = 0; c < 2; c++) deck.push({ id: id++, kind: 'rabbit', house: h, rank: 0 });
      // One Hunter and one Trap per house: lowest cards of the house (below the Rabbit), equal to each other.
      deck.push({ id: id++, kind: 'hunter', house: h, rank: -1 });
      deck.push({ id: id++, kind: 'trap', house: h, rank: -1 });
    }
    return deck;
  }
  const isWild = c => c.kind === 'hunter' || c.kind === 'trap';
  const isCounter = c => c.rank >= 3; // Stag, Wolf, Bear
  const cardName = c => KIND_NAME[c.kind] + ' of ' + HOUSE_INFO[c.house].name;
  const cardImg = c => 'img/' + c.kind + '_of_' + c.house + '.webp';

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function mulberry32(seed) {
    return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // ---------- Game setup ----------
  function newGame(opts) {
    const n = opts.players.length;
    if (n < 2 || n > 4) throw new Error('2-4 players');
    const rng = opts.seed != null ? mulberry32(opts.seed) : Math.random;
    const s = {
      n, rng, handNo: 0, dealer: opts.dealer != null ? opts.dealer : Math.floor(rng() * n),
      players: opts.players.map(p => ({ name: p.name, human: !!p.human, score: 0, hand: [], table: [], claimed: [], used: {}, won: [], handMeld: 0, handTricks: 0, handLast: 0, counted: null })),
      log: [], history: [], phase: 'idle', winner: null,
    };
    startHand(s);
    return s;
  }
  function log(s, msg) { s.log.push(msg); if (s.log.length > 200) s.log.shift(); }
  const left = (s, p) => (p + 1) % s.n;

  function startHand(s) {
    s.handNo++;
    const deck = shuffle(buildDeck(), s.rng);
    for (const p of s.players) { p.hand = []; p.table = []; p.claimed = []; p.used = {}; p.won = []; p.handMeld = 0; p.handTricks = 0; p.handLast = 0; p.counted = null; }
    s.meldCounted = false; s.finalMeld = false; s.meldOpen = [];
    // Deal 3-2-3-2-3 starting left of dealer
    for (const packet of [3, 2, 3, 2, 3]) {
      for (let i = 1; i <= s.n; i++) {
        const p = s.players[(s.dealer + i) % s.n];
        for (let k = 0; k < packet; k++) p.hand.push(deck.pop());
      }
    }
    // Turn up trump: any card (Hunters and Traps included) sets trump to its house
    const t = deck.pop();
    s.trumpCard = t; s.trump = t.house; s.stock = deck; // stock: top = end of array
    s.leader = left(s, s.dealer); s.trick = []; s.lastTrick = null;
    log(s, `Hand ${s.handNo}: ${s.players[s.dealer].name} deals. Trump is ${HOUSE_INFO[s.trump].name} (${cardName(t)}).`);
    beginMeldPhase(s);
  }
  function cardsLeftToDraw(s) { return s.stock.length + (s.trumpCard ? 1 : 0); }

  // Meld window: after each draw (and before the first trick). Players meld in turn order from the leader.
  // A player's window stays open until they play their next card (lets the app skip a pop-up every turn).
  // The final window (deck gone) closes for everyone, then meld is counted and everyone picks up.
  function beginMeldPhase(s) {
    s.phase = 'meld';
    s.finalMeld = cardsLeftToDraw(s) === 0;
    s.meldOpen = s.players.map(() => true);
    s.meldOrder = []; for (let i = 0; i < s.n; i++) s.meldOrder.push((s.leader + i) % s.n);
    s.meldTurn = s.meldOrder.shift();
  }
  function finishMeld(s, p) {
    if (s.phase !== 'meld' || p !== s.meldTurn) throw new Error('not your meld turn');
    if (s.meldOrder.length) { s.meldTurn = s.meldOrder.shift(); return; }
    s.meldTurn = null;
    if (s.finalMeld) { s.meldOpen = s.players.map(() => false); countMeld(s); return; }
    s.phase = 'play'; s.turn = s.leader; s.trick = [];
  }

  // ---------- Trick logic ----------
  // Trick strength: trump beats the led house, which beats anything else.
  // Hunters/Traps rank -1: lowest of their house (below the Rabbit) and equal to each other.
  function strength(c, trump, led) {
    if (c.house === trump) return 200 + c.rank;
    if (c.house === led) return 100 + c.rank;
    return 0;
  }
  function beats(a, b, trump, led) { return strength(a, trump, led) > strength(b, trump, led); } // ties: first played wins
  function ledHouse(trick) { return trick.length ? trick[0].card.house : null; }
  function trickWinnerIndex(trick, trump) {
    const led = ledHouse(trick);
    let w = 0;
    for (let i = 1; i < trick.length; i++) if (beats(trick[i].card, trick[w].card, trump, led)) w = i;
    return w;
  }
  function poolOf(s, p) { const P = s.players[p]; return P.hand.concat(P.table); }
  // Melded cards are locked on the table until they're picked up after the count; only the hand is playable.
  function playable(s, p) { const P = s.players[p]; return s.meldCounted ? P.hand.concat(P.table) : P.hand.slice(); }
  function legalPlays(s, p) {
    const pool = playable(s, p);
    const led = ledHouse(s.trick);
    if (!led) return pool.slice();
    const w = s.trick[trickWinnerIndex(s.trick, s.trump)].card;
    let cand = pool.filter(c => c.house === led);
    if (!cand.length) cand = pool.filter(c => c.house === s.trump);
    if (!cand.length) cand = pool;
    // Must beat the winning card if able (a trump Hunter/Trap counts: it beats any non-trump card).
    const beaters = cand.filter(c => beats(c, w, s.trump, led));
    if (beaters.length) cand = beaters;
    return cand;
  }
  function playCard(s, p, cardId) {
    if (s.phase !== 'play' || s.turn !== p) throw new Error('not your turn');
    const legal = legalPlays(s, p);
    const card = legal.find(c => c.id === cardId);
    if (!card) throw new Error('illegal play');
    const P = s.players[p];
    if (s.meldOpen) s.meldOpen[p] = false;
    let i = P.hand.findIndex(c => c.id === cardId);
    if (i >= 0) P.hand.splice(i, 1); else { i = P.table.findIndex(c => c.id === cardId); P.table.splice(i, 1); }
    s.trick.push({ p, card });
    if (s.trick.length < s.n) { s.turn = left(s, p); return { done: false }; }
    // resolve
    const wi = trickWinnerIndex(s.trick, s.trump), winner = s.trick[wi].p;
    s.players[winner].won.push(...s.trick.map(t => t.card));
    s.lastTrick = { cards: s.trick.slice(), winner };
    log(s, `${s.players[winner].name} wins the trick with ${cardName(s.trick[wi].card)}.`);
    s.trick = []; s.leader = winner; s.turn = null;
    if (cardsLeftToDraw(s) > 0) {
      if (cardsLeftToDraw(s) === s.n) { s.phase = 'choose'; s.chooser = winner; return { done: true, winner }; }
      drawRound(s, winner, null); beginMeldPhase(s);
    } else if (s.players.every(P => P.hand.length + P.table.length === 0)) {
      s.players[winner].handLast = LAST_TRICK_BONUS;
      log(s, `${s.players[winner].name} takes the last trick (+${LAST_TRICK_BONUS}).`);
      endHand(s);
    } else { s.phase = 'play'; s.turn = winner; }
    return { done: true, winner };
  }
  function drawRound(s, winner, choice) {
    for (let i = 0; i < s.n; i++) {
      const P = s.players[(winner + i) % s.n];
      let c;
      if (i === 0 && choice === 'trump') { c = s.trumpCard; s.trumpCard = null; }
      else if (s.stock.length) c = s.stock.pop();
      else { c = s.trumpCard; s.trumpCard = null; }
      P.hand.push(c);
    }
  }
  // Final deal: trick winner chooses the top card or the face-up trump card.
  function chooseFinal(s, p, choice) {
    if (s.phase !== 'choose' || p !== s.chooser) throw new Error('not your choice');
    log(s, `${s.players[p].name} takes the ${choice === 'trump' ? 'trump card (' + cardName(s.trumpCard) + ')' : 'top card'} on the last deal.`);
    drawRound(s, p, choice === 'trump' ? 'trump' : 'top'); s.chooser = null;
    beginMeldPhase(s);
  }
  function endHand(s) {
    const rows = [];
    for (const P of s.players) {
      P.handTricks = P.won.filter(isCounter).length * 10 + P.handLast;
      P.score += P.handTricks; // meld was added when it was counted (deck ran out)
      rows.push({ name: P.name, meld: P.handMeld, tricks: P.handTricks, last: P.handLast, total: P.score });
    }
    s.history.push({ hand: s.handNo, rows });
    log(s, `Hand ${s.handNo} over.`);
    const best = Math.max(...s.players.map(P => P.score));
    if (best >= WIN_SCORE) {
      s.phase = 'gameover';
      s.winner = s.players.findIndex(P => P.score === best);
      log(s, `${s.players[s.winner].name} wins the game with ${best}!`);
    } else s.phase = 'handover';
  }
  function nextHand(s) { if (s.phase !== 'handover') throw new Error('hand not over'); s.dealer = left(s, s.dealer); startHand(s); }

  // ---------- Meld ----------
  // A meld must use at least one card from the hand. Cards already on the table can be reused
  // in a different kind of meld, but never twice in the same kind (family).
  function pick(pool, specs, usedSet, inHand) {
    const chosen = [];
    const slots = [];
    for (const sp of specs) {
      const cand = pool.filter(c => c.kind === sp.kind && (sp.house == null || c.house === sp.house) && !usedSet.has(c.id) && !chosen.includes(c));
      if (cand.length < sp.count) return null;
      cand.sort((a, b) => (inHand(a) ? 1 : 0) - (inHand(b) ? 1 : 0)); // prefer table cards
      const take = cand.slice(0, sp.count); chosen.push(...take);
      slots.push({ take, spare: cand.slice(sp.count) });
    }
    if (!chosen.some(inHand)) {
      for (const sl of slots) {
        const h = sl.spare.find(inHand);
        if (h) { chosen[chosen.indexOf(sl.take[0])] = h; return chosen; }
      }
      return null;
    }
    return chosen;
  }
  function meldOptions(s, p) {
    const P = s.players[p];
    const pool = poolOf(s, p);
    const handIds = new Set(P.hand.map(c => c.id));
    const inHand = c => handIds.has(c.id);
    const used = f => P.used[f] || new Set();
    const opts = [];
    // A meld needs at least one card from the hand. While cards are still being drawn, it must also leave
    // at least one card in the hand (locked table cards can't be played, so an empty hand couldn't play a trick).
    const add = (o) => { o.handCount = o.cards.filter(inHand).length; if (o.handCount > 0 && (s.finalMeld || o.handCount < P.hand.length)) opts.push(o); };
    for (const h of HOUSES) {
      const HN = HOUSE_INFO[h].name;
      // Runs (trump house only), with optional Rabbits of the same house, +10 each
      for (const dbl of (h === s.trump ? [2, 1] : [])) {
        const cards = pick(pool, ANIMALS.map(k => ({ kind: k, house: h, count: dbl })), used('run:' + h), inHand);
        if (!cards) continue;
        const rabbits = pool.filter(c => c.kind === 'rabbit' && c.house === h && !used('rr:' + h).has(c.id));
        // each extra Doe or Stag of the house beyond the run's own: +40
        const extras = pool.filter(c => (c.kind === 'doe' || c.kind === 'stag') && c.house === h && !cards.includes(c) && !used('rx:' + h).has(c.id) && !used('run:' + h).has(c.id));
        const pts = (dbl === 2 ? DOUBLE_RUN_POINTS : RUN_POINTS) + rabbits.length * RABBIT_RUN_BONUS + extras.length * RUN_EXTRA_BONUS;
        const bits = [];
        if (extras.length) bits.push(`${extras.length} extra Doe/Stag`);
        if (rabbits.length) bits.push(`${rabbits.length} Rabbit${rabbits.length > 1 ? 's' : ''}`);
        add({ key: `run${dbl}:${h}`, type: 'run', family: 'run:' + h, house: h, label: (dbl === 2 ? 'Double Run of ' : 'Run of ') + HN + (bits.length ? ' + ' + bits.join(' + ') : ''), points: pts, cards: cards.concat(extras, rabbits), rabbits, extras, base: cards });
      }
      // Rabbits / extra Does and Stags added onto a run already laid
      if (P.claimed.some(m => m.type === 'run' && m.house === h)) {
        const rb = P.hand.filter(c => c.kind === 'rabbit' && c.house === h && !used('rr:' + h).has(c.id));
        if (rb.length) add({ key: 'rabbit:' + h, type: 'rabbit', family: 'rr:' + h, house: h, label: `Rabbit${rb.length > 1 ? 's' : ''} added to ${HN} Run`, points: rb.length * RABBIT_RUN_BONUS, cards: rb });
        const ex = P.hand.filter(c => (c.kind === 'doe' || c.kind === 'stag') && c.house === h && !used('rx:' + h).has(c.id) && !used('run:' + h).has(c.id));
        if (ex.length) add({ key: 'extra:' + h, type: 'extra', family: 'rx:' + h, house: h, label: `Extra Doe/Stag added to ${HN} Run (x${ex.length})`, points: ex.length * RUN_EXTRA_BONUS, cards: ex });
      }
      // Doe + Stag of the same house (not from a run: the run already includes that pair)
      const pairBlocked = new Set([...used('pair:' + h), ...used('run:' + h), ...used('rx:' + h)]);
      const pc = pick(pool, [{ kind: 'doe', house: h, count: 1 }, { kind: 'stag', house: h, count: 1 }], pairBlocked, inHand);
      if (pc) add({ key: 'pair:' + h, type: 'pair', family: 'pair:' + h, house: h, label: `Doe & Stag of ${HN}${h === s.trump ? ' (trump)' : ''}`, points: h === s.trump ? 40 : 20, cards: pc });
    }
    // One (or two) of each house of the same animal
    for (const k of ANIMALS) {
      for (const dbl of [2, 1]) {
        const cards = pick(pool, HOUSES.map(h => ({ kind: k, house: h, count: dbl })), used('set:' + k), inHand);
        if (cards) add({ key: `set${dbl}:${k}`, type: 'set', family: 'set:' + k, label: (dbl === 2 ? 'Double ' : '') + SET_NAME[k] + ' (one of each house' + (dbl === 2 ? ' x2' : '') + ')', points: SET_POINTS[k] * (dbl === 2 ? 10 : 1), cards });
      }
    }
    // Hunter + Trap pairs
    for (let k = 4; k >= 1; k--) {
      const cards = pick(pool, [{ kind: 'hunter', house: null, count: k }, { kind: 'trap', house: null, count: k }], used('ht'), inHand);
      if (cards) add({ key: 'ht' + k, type: 'ht', family: 'ht', label: k === 1 ? 'Hunter & Trap' : `${k} Hunter & Trap pairs`, points: HT_POINTS[k], cards });
    }
    opts.sort((a, b) => b.points - a.points);
    return opts;
  }
  function canMeld(s, p) {
    if (s.meldCounted || !s.meldOpen || !s.meldOpen[p]) return false;
    if (s.phase === 'meld') return s.finalMeld ? p === s.meldTurn : (p === s.meldTurn || !s.meldOrder.includes(p));
    return s.phase === 'play' && !s.finalMeld; // window stays open until this player plays a card
  }
  function layMeld(s, p, key) {
    if (!canMeld(s, p)) throw new Error('not your meld turn');
    const o = meldOptions(s, p).find(x => x.key === key);
    if (!o) throw new Error('meld not available');
    const P = s.players[p];
    for (const c of o.cards) {
      const i = P.hand.findIndex(x => x.id === c.id);
      if (i >= 0) { P.hand.splice(i, 1); P.table.push(c); }
    }
    const mark = (f, cs) => { if (!P.used[f]) P.used[f] = new Set(); cs.forEach(c => P.used[f].add(c.id)); };
    if (o.type === 'run') { mark(o.family, o.base); mark('rr:' + o.house, o.rabbits); mark('rx:' + o.house, o.extras); }
    else mark(o.family, o.cards);
    P.claimed.push({ key: o.key, type: o.type, house: o.house, label: o.label, points: o.points, ids: o.cards.map(c => c.id), cards: o.cards.map(c => ({ id: c.id, kind: c.kind, house: c.house, rank: c.rank })) });
    log(s, `${P.name} melds ${o.label} for ${o.points}.`);
    return o;
  }

  // Meld value of what is on the table now. A meld counts only while all its cards are still on the table.
  // A Doe & Stag pair whose cards belong to a run (or its extras) is part of the run, not extra points.
  function meldValue(s, p) {
    const P = s.players[p];
    const onTable = new Set(P.table.map(c => c.id));
    const intact = m => m.ids.every(id => onTable.has(id));
    const runIds = new Set();
    for (const m of P.claimed) if ((m.type === 'run' || m.type === 'extra') && intact(m)) m.ids.forEach(id => runIds.add(id));
    const items = P.claimed.map(m => {
      let status = 'counts', points = m.points;
      if (!intact(m)) { status = 'broken'; points = 0; }
      else if ((m.type === 'rabbit' || m.type === 'extra') && !P.claimed.some(r => r.type === 'run' && r.house === m.house && intact(r))) { status = 'norun'; points = 0; }
      else if (m.type === 'pair' && m.ids.some(id => runIds.has(id))) { status = 'inrun'; points = 0; }
      return { claim: m, status, points };
    });
    return { total: items.reduce((a, x) => a + x.points, 0), items };
  }
  // Deck is gone and the final meld window closed: count meld, then everyone picks up their table cards.
  function countMeld(s) {
    for (let p = 0; p < s.n; p++) {
      const P = s.players[p], v = meldValue(s, p);
      P.counted = v.items; P.handMeld = v.total; P.score += v.total;
      log(s, `${P.name} counts ${v.total} meld.`);
      P.hand.push(...P.table); P.table = [];
    }
    s.meldCounted = true; s.phase = 'count';
  }
  function continueAfterCount(s) {
    if (s.phase !== 'count') throw new Error('not counting');
    s.phase = 'play'; s.turn = s.leader; s.trick = [];
  }

  const api = { LAST_TRICK_BONUS, RUN_EXTRA_BONUS, canMeld, meldValue, countMeld, continueAfterCount, HOUSES, HOUSE_INFO, ANIMALS, RANK, KIND_NAME, SET_POINTS, HT_POINTS, WIN_SCORE, buildDeck, isWild, isCounter, cardName, cardImg, shuffle, mulberry32,
    strength, newGame, startHand, nextHand, beginMeldPhase, finishMeld, beats, ledHouse, trickWinnerIndex, legalPlays, playable, playCard, chooseFinal, endHand, meldOptions, layMeld, poolOf, cardsLeftToDraw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WW = api;
})(typeof window !== 'undefined' ? window : globalThis);
