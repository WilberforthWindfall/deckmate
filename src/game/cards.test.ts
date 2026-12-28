// Card set of 28.12.2026 (tester Juri): fixed hands, Böe as extra step, Bootsmannsmaat, Marineartikel, The Silvertongue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARDS, applyMove, articleTargets, cardBlocker, chooseArticle, chooseMaat, endTurn, extraCard, fromName as f, legalMoves,
  newGame, playCard, scene, sqName, type GameState,
} from './rules.ts';
import { frame, readFrame } from './replay.ts';

const targets = (st: GameState, from: string) => legalMoves(st, f(from)).map((m) => sqName(m.to)).sort();

test('Feste Hände: jede Seite hat ihre vier Karten, Grog-Fass wird nicht mehr ausgeteilt', () => {
  for (let i = 0; i < 20; i++) {
    const st = newGame(Math.random);
    assert.ok(st.hands.M.every((k) => CARDS[k].owner === 'M'));
    assert.ok(st.hands.O.every((k) => CARDS[k].owner === 'O'));
    assert.ok(![...st.hands.M, ...st.hands.O].includes('grog'));
  }
  assert.equal(CARDS.blatt.t, 'The Silvertongue');
  for (let i = 0; i < 30; i++) assert.notEqual(extraCard('O', Math.random), 'zora');
});

test('Böe von Steuerbord: Zusatzschritt in jede Richtung, danach ein regulärer Zug', () => {
  let st = scene([['d4', 'stone'], ['a1', 'stone'], ['d8', 'FL'], ['h8', 'KAN']]);
  st.turn = 'M'; st.hands.M = ['boee'];
  st = playCard(st, 'M', 0, Math.random);
  // The stone may step one square in any direction, also backwards and sideways.
  assert.deepEqual(targets(st, 'd4'), ['c3', 'c4', 'c5', 'd3', 'd5', 'e3', 'e4', 'e5']);
  st = applyMove(st, f('d4'), f('d3'));
  assert.equal(st.turn, 'M', 'nach dem Böe-Schritt ist die Mannschaft weiter am Zug');
  assert.equal(st.fx.gust, true);
  assert.deepEqual(targets(st, 'd3'), ['c4', 'e4'], 'jetzt gelten wieder die normalen Züge');
  st = applyMove(st, f('d3'), f('e4'));
  assert.equal(st.turn, 'O');
});

test('Böe von Steuerbord: kein Zusatzschritt auf das Achterdeck, Schlagpflicht entfällt', () => {
  let st = scene([['d7', 'stone'], ['a1', 'stone'], ['d8', 'FL'], ['h3', 'KAN'], ['h1', 'stone']]);
  st.turn = 'M'; st.hands.M = ['boee'];
  st = playCard(st, 'M', 0, Math.random);
  // c8 and e8 stay normal moves (with promotion, ending the turn), they are never the extra step.
  assert.ok(legalMoves(st, f('d7')).filter((m) => m.retreat).every((m) => !sqName(m.to).endsWith('8')), 'kein Böe-Schritt auf Reihe 8');
  // The obligation to capture is lifted (Böe belongs to the crew, but works the same for whoever holds it, e.g. in older games).
  let o = scene([['h3', 'KAN'], ['h1', 'stone'], ['d8', 'FL'], ['a1', 'stone']]);
  o.turn = 'O'; o.hands.O = ['boee'];
  assert.deepEqual(targets(o, 'h3'), ['h1']);
  o = playCard(o, 'O', 0, Math.random);
  o = applyMove(o, f('d8'), f('d7'));
  assert.equal(o.turn, 'O');
  assert.ok(targets(o, 'h3').includes('h4'), 'nach dem Böe-Schritt keine Schlagpflicht');
});

test('Bootsmannsmaat: erst nach einem geschlagenen Stein, zieht auch rückwärts, Nachbarstein zieht doppelt', () => {
  let st = scene([['d4', 'stone'], ['c3', 'stone'], ['a1', 'stone'], ['d8', 'FL']]);
  st.turn = 'M'; st.hands.M = ['maat'];
  assert.match(cardBlocker(st, 'M', 'maat'), /geschlagen/);
  st.captured.M = ['stone'];
  st = playCard(st, 'M', 0, Math.random);
  assert.equal(st.fx.maatPick, true);
  assert.deepEqual(targets(st, 'd4'), [], 'erst den Stein bestimmen');
  assert.throws(() => endTurn(st, 'M'));
  st = chooseMaat(st, f('d4'));
  assert.equal(st.board[f('d4')]?.maat, true);
  // The Bootsmannsmaat: forwards and diagonally backwards (c3 is taken by the neighbour).
  assert.deepEqual(targets(st, 'd4'), ['c5', 'e3', 'e5']);
  // The neighbour on c3: once or twice diagonally forwards (d4 is taken by the Bootsmannsmaat, so only via b4).
  assert.deepEqual(targets(st, 'c3'), ['a5', 'b4', 'c5']);
  // Not next to him: a normal stone.
  assert.deepEqual(targets(st, 'a1'), ['b2']);
  const two = applyMove(st, f('c3'), f('a5'));
  assert.equal(two.board[f('a5')]?.t, 'stone');
  assert.equal(two.turn, 'O');
  // The double step cannot capture and is shown in the replay frame as well.
  assert.equal(readFrame(frame(st)).board[f('d4')]?.maat, true);
});

test('Bootsmannsmaat schlägt nicht rückwärts', () => {
  const st = scene([['d4', 'stone'], ['c3', 'MAR'], ['e5', 'MAR'], ['d8', 'FL'], ['a1', 'stone']]);
  st.board[f('d4')] = { t: 'stone', s: 'M', maat: true };
  st.turn = 'M';
  const caps = legalMoves(st, f('d4')).filter((m) => m.cap.length).map((m) => sqName(m.to));
  assert.deepEqual(caps, ['f6'], 'nur vorwärts geschlagen');
});

test('Marineartikel: gewöhnlicher Stein weicht schräg zur Bilge zurück, nicht Maat oder beförderte Steine', () => {
  let st = scene([['d4', 'stone'], ['f4', 'PT'], ['b4', 'stone'], ['d8', 'FL'], ['c3', 'stone']]);
  st.board[f('b4')] = { t: 'stone', s: 'M', maat: true };
  st.turn = 'O'; st.hands.O = ['artikel'];
  assert.deepEqual(articleTargets(st, f('d4')).map(sqName), ['e3']);
  assert.deepEqual(articleTargets(st, f('f4')), []);
  assert.deepEqual(articleTargets(st, f('b4')), []);
  st = playCard(st, 'O', 0, Math.random);
  assert.throws(() => chooseArticle(st, f('d4'), f('c3')));
  st = chooseArticle(st, f('d4'), f('e3'));
  assert.equal(st.board[f('e3')]?.t, 'stone');
  assert.equal(st.turn, 'O', 'vor dem Ziehen gespielt: die Offiziere ziehen noch');
  // Not playable if no stone can be pushed back.
  const none = scene([['a1', 'stone'], ['d8', 'FL']]);
  none.turn = 'O'; none.hands.O = ['artikel'];
  assert.match(cardBlocker(none, 'O', 'artikel'), /Kein Mannschaftsstein/);
});
