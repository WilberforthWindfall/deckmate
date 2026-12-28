// Rule answers of the testers from 28.12.2026: bribe once per game, promoted stones, Fähnrich conversion, Bilge refill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMove, bribe, bribeTargets, cardBlocker, conversionOptions, endTurn, fromName as f, legalMoves, pieceName, resolveConversion,
  resolvePromotionRoll, scene, sqName, type GameState,
} from './rules.ts';
import { frame, readFrame } from './replay.ts';

const targets = (st: GameState, from: string) => legalMoves(st, f(from)).map((m) => sqName(m.to)).sort();

test('Bestechung nur einmal pro Partie', () => {
  let st = scene([['d8', 'FL'], ['a8', 'KAN'], ['a3', 'stone'], ['h1', 'stone'], ['c1', 'stone']]);
  st.purse = { M: [], O: ['crown', 'penny'] }; st.turn = 'O';
  st = bribe(st, f('a3'), 'crown');
  st = applyMove(st, f('a8'), f('b8'));
  st = applyMove(st, f('c1'), f('b2'));
  assert.equal(st.turn, 'O');
  assert.ok(targets(st, 'b8').includes('b2'), 'die Offiziere müssten wieder schlagen');
  assert.deepEqual(bribeTargets(st), []);
});

test('Schlagpflicht: nur der beförderte Stein selbst darf sie erfüllen, unter mehreren besteht die Wahl', () => {
  const st = scene([['a8', 'PT'], ['a3', 'KAN'], ['c3', 'stone'], ['d4', 'KAP'], ['e8', 'FL'], ['h1', 'PL'], ['f3', 'MAR']]);
  st.turn = 'M';
  assert.deepEqual(targets(st, 'c3'), [], 'der Stein c3 könnte d4 schlagen, darf es aber nicht');
  assert.ok(targets(st, 'a8').includes('a3'));
  const two = scene([['a8', 'PT'], ['a3', 'KAN'], ['h1', 'PL'], ['f3', 'MAR'], ['h8', 'FL']]);
  two.turn = 'M';
  assert.ok(targets(two, 'a8').length && targets(two, 'h1').length);
});

test('Fähnrich: Umwandlung nur in geschlagene Figuren, die Figur ist danach verbraucht', () => {
  let st = scene([['d2', 'INF'], ['a2', 'stone'], ['h8', 'FL']]);
  st.turn = 'O'; st.captured.O = ['INF', 'MAR', 'KAN'];
  st = applyMove(st, f('d2'), f('d1'));
  assert.equal(st.pending?.kind, 'promoO');
  assert.deepEqual(conversionOptions(st), ['KAN', 'MAR']);
  assert.throws(() => resolveConversion(st, 'CAP'));
  st = resolveConversion(st, 'KAN');
  assert.deepEqual(st.captured.O, ['INF', 'MAR']);
  assert.equal(st.turn, 'M');
});

test('Fähnrich ohne passende Figur wartet auf Reihe 1 und wird später ohne Zugverlust umgewandelt', () => {
  let st = scene([['g2', 'INF'], ['d4', 'MAR'], ['c3', 'stone'], ['a1', 'stone'], ['h8', 'FL'], ['b7', 'INF']]);
  st.turn = 'O';
  st = applyMove(st, f('g2'), f('g1'));
  assert.equal(st.pending, null);
  assert.equal(st.turn, 'M');
  st = applyMove(st, f('c3'), f('e5'));
  assert.equal(st.turn, 'O');
  assert.deepEqual(st.pending, { kind: 'promoO', at: f('g1'), waited: true });
  st = resolveConversion(st, 'MAR');
  assert.equal(st.board[f('g1')]?.t, 'MAR');
  assert.equal(st.turn, 'O', 'die Offiziere haben ihren Zug noch');
  assert.ok(targets(st, 'h8').length > 0);
  assert.match(cardBlocker(st, 'O', 'arzt'), /keine eigene Figur/, 'der Schiffsarzt kann sie nicht noch einmal holen');
});

test('Besessener Stein zeigt sich bei der Beförderung, hat keine Schlagpflicht und wird beim Schlagen gebannt', () => {
  let st = scene([['b7', 'P:stone'], ['h8', 'FL'], ['a3', 'KAN'], ['h1', 'stone']]);
  st.turn = 'M';
  st = resolvePromotionRoll(applyMove(st, f('b7'), f('a8')), [4, 4]);
  const p = st.board[f('a8')]!;
  assert.equal(p.ugur, true); assert.equal(p.possessed, undefined);
  assert.equal(pieceName(p), 'Ugur (Mörser)');
  assert.equal(readFrame(frame(st)).board[f('a8')]?.ugur, true);
  const crew = { ...st, turn: 'M' as const };
  assert.ok(targets(crew, 'h1').length > 0, 'keine Schlagpflicht');
  assert.ok(targets(crew, 'a8').includes('b8'), 'Ugur darf auch ruhig ziehen');
  st = applyMove(st, f('a3'), f('a8'));
  assert.equal(st.board[f('a8')]?.s, 'O'); assert.equal(st.board[f('a8')]?.ugur, undefined);
  assert.ok(st.log.some((l) => l.includes('gebannt')));
});

test('Blockierte Mannschaft: die Bilge füllt sich, jedes Mal und nur auf freien Feldern', () => {
  let st = scene([['b8', 'KAN'], ['c6', 'MAR'], ['a4', 'stone'], ['d8', 'FL'], ['h1', 'INF']]);
  st.turn = 'O';
  for (let round = 0; round < 2; round++) {
    st = applyMove(st, f('b8'), f('b5'));
    assert.equal(st.turn, 'M');
    assert.equal(st.board.filter((p) => p?.t === 'stone').length, 8, 'a4 und sieben neue Steine');
    assert.equal(st.board[f('h1')]?.t, 'INF');
    assert.ok(targets(st, 'c1').length > 0);
    // Again: clear the new stones and block a4 once more.
    st.board = st.board.map((p, i) => (p?.t === 'stone' && i !== f('a4') ? null : p));
    st.board[f('b8')] = st.board[f('b5')]; st.board[f('b5')] = null; st.turn = 'O';
  }
});

test('Niemand bleibt ohne Zug hängen: blockierte Offiziere setzen aus, alte Partien gehen mit „Weiter“ weiter', () => {
  // The Captain's only neighbours are own Fähnriche that cannot move; the Steward stands in the way.
  let st = scene([['a1', 'FL'], ['b1', 'INF'], ['a2', 'INF'], ['b2', 'INF'], ['g3', 'stone']]);
  st.turn = 'M';
  st = applyMove(st, f('g3'), f('h4'));
  assert.equal(st.turn, 'M', 'die Offiziere setzen aus');
  assert.ok(st.log.some((l) => l.includes('setzen aus')));
  const old = scene([['b5', 'KAN'], ['c6', 'MAR'], ['a4', 'stone'], ['d8', 'FL']]);
  old.turn = 'M';
  const next = endTurn(old, 'M');
  assert.equal(next.turn, 'M');
  assert.equal(next.board.filter((p) => p?.t === 'stone').length, 9);
  assert.throws(() => endTurn(next, 'M'), /Erst ziehen/);
});
