// Possessed Steward: section 8 of the rules document and the answers of 28.12.2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, actorOf } from './actions.ts';
import { cardBlocker, fromName as f, legalMoves, newCoins, pieceName, resolveConversion, scene, stewardMoves, type GameState, type PieceType } from './rules.ts';
import { frame, readFrame } from './replay.ts';
import { pending } from '../../api/notify.ts';

type Put = Parameters<typeof scene>[0];
const low = () => 0, high = () => 0.999;
const mv = (st: GameState, a: string, b: string, rng = low) => act(st, { type: 'move', from: f(a), to: f(b) }, rng);
const bribed = (pieces: Put, at: string, rng = low, purse: GameState['purse'] = { M: ['penny', 'farthing'], O: ['crown', 'penny', 'sov'] }) => {
  const st = scene(pieces); st.turn = 'O'; st.purse = purse;
  return act(st, { type: 'bribe', at: f(at), coin: 'crown' }, rng);
};
/** Board with the possessed Steward already in place. */
const running = (pieces: Put, steward: string, next: 'M' | 'O', turn: 'M' | 'O') => {
  const st = scene([...pieces, [steward, 'U:STW' as `U:${PieceType}`]]);
  st.turn = turn; st.demon = { next }; st.purse = { M: ['penny', 'farthing'], O: ['crown', 'sov'] };
  return st;
};
const at = (st: GameState, n: string) => st.board[f(n)];
const stw = (st: GameState) => st.board.findIndex((p) => p?.t === 'STW' && p.ugur);

test('Bestochener besessener Stein schlägt sofort den Offizier mit Schlagpflicht und nimmt eine Münze', () => {
  const st = bribed([['d8', 'FL'], ['a8', 'KAN'], ['a3', 'P:stone'], ['h1', 'stone'], ['e1', 'stone']], 'a3');
  assert.equal(stw(st), f('a8')); assert.equal(at(st, 'a3'), null);
  assert.equal(pieceName(at(st, 'a8')!), 'Besessener Steward');
  assert.deepEqual(st.captured.O, ['KAN']);
  assert.deepEqual(at(st, 'a8')!.coins, ['crown', 'penny']); assert.deepEqual(st.purse!.O, ['sov']);
  assert.equal(st.turn, 'O', 'danach führen die Offiziere ihren Zug aus');
  assert.ok(legalMoves(st, f('d8')).length > 0);
  assert.equal(st.demon?.next, 'M'); assert.equal(st.castleLost?.a, true);
});

test('Ein gewöhnlicher bestochener Stein bleibt ein gewöhnlicher Steward', () => {
  const st = bribed([['d8', 'FL'], ['a8', 'KAN'], ['a3', 'stone'], ['h1', 'P:stone']], 'a3');
  assert.equal(st.demon, undefined); assert.equal(at(st, 'a3')!.t, 'STW'); assert.equal(at(st, 'a8')!.t, 'KAN');
});

test('Erstes Opfer: unter mehreren Offizieren mit Schlagpflicht entscheidet der Würfel, andere sind nicht dabei', () => {
  const pieces: Put = [['d8', 'FL'], ['a8', 'KAN'], ['h3', 'KAN'], ['b5', 'MAR'], ['b8', 'KAP'], ['a3', 'P:stone'], ['h1', 'stone']];
  const hit = [0, 0.4, 0.999].map((x) => stw(bribed(pieces, 'a3', () => x)));
  assert.deepEqual(new Set(hit), new Set([f('a8'), f('h3'), f('b5')]));
});

test('Reihenfolge: nach jedem Zug der Mannschaft, abwechselnd nächster Mannschaftsstein und nächster Offizier', () => {
  let st = bribed([['d8', 'FL'], ['a8', 'KAN'], ['h8', 'MAR'], ['d7', 'INF'], ['a3', 'P:stone'], ['a1', 'stone'], ['c3', 'stone'], ['f2', 'stone']], 'a3');
  st = mv(st, 'h8', 'g6');
  assert.equal(stw(st), f('a8'), 'nach dem Zug der Offiziere schlägt er nicht');
  st = mv(st, 'f2', 'g3');
  assert.equal(stw(st), f('c3'), 'nächster Mannschaftsstein, trotz Entfernung');
  assert.deepEqual(st.captured.M, ['stone']); assert.equal(st.turn, 'O'); assert.equal(st.demon?.next, 'O');
  st = mv(st, 'g6', 'h8');
  st = mv(st, 'g3', 'f4');
  assert.equal(stw(st), f('d7'), 'nächster Offizier');
  assert.equal(st.purse!.M.length, 1); assert.equal(st.demon?.next, 'M');
});

test('Gleiche Entfernung: der Würfel entscheidet; Figuren im Weg stören nicht', () => {
  const st = running([['h8', 'FL'], ['g7', 'INF'], ['a8', 'stone'], ['g1', 'stone'], ['h1', 'stone']], 'd4', 'M', 'M');
  // After the move: a8 (distance 4) and h1/f2 – f2 is nearest (2).
  assert.equal(stw(mv(st, 'g1', 'f2')), f('f2'));
  const tie = running([['h8', 'FL'], ['c4', 'INF'], ['a1', 'stone'], ['a4', 'stone'], ['g1', 'stone']], 'd4', 'M', 'M');
  assert.equal(stw(mv(tie, 'g1', 'h2', low)), f('a4'));
  assert.equal(stw(mv(tie, 'g1', 'h2', high)), f('a1'));
});

test('Nur wenn beide Seiten ihn zugleich schlagen könnten, ist er sofort aus dem Spiel und es geht normal weiter', () => {
  // The Mörser d8 sees d4. The stone c3 can jump over d4 only after moving there.
  let st = running([['h8', 'FL'], ['d8', 'KAN'], ['b2', 'stone'], ['h1', 'stone']], 'd4', 'M', 'M');
  assert.equal(stw(mv(st, 'h1', 'g2')) >= 0, true, 'nur die Offiziere könnten schlagen');
  st = mv(st, 'b2', 'c3');
  assert.equal(stw(st), -1); assert.equal(st.demon, undefined);
  assert.deepEqual(st.captured.M, [], 'er schlägt vorher nicht mehr');
  assert.equal(st.phase, 'play'); assert.equal(st.turn, 'O');
  assert.ok(st.log.some((l) => l.includes('gebannt')));
  // The field behind him is taken: the stone could not jump.
  st = running([['h8', 'FL'], ['d8', 'KAN'], ['e5', 'INF'], ['b2', 'stone'], ['h1', 'stone']], 'd4', 'M', 'M');
  assert.ok(stw(mv(st, 'b2', 'c3')) >= 0);
});

test('Fällt der Captain, übernimmt der First Lieutenant; der Schiffsarzt holt den Captain nicht zurück', () => {
  let st = bribed([['d8', 'FL'], ['f6', 'CAP'], ['d7', 'P:stone'], ['h1', 'stone'], ['a1', 'stone']], 'd7');
  assert.equal(stw(st), f('d8')); assert.equal(at(st, 'f6')!.t, 'FL');
  assert.equal(st.phase, 'play'); assert.equal(st.demon?.out, undefined); assert.equal(st.turn, 'O');
  st.hands.O = ['arzt'];
  assert.match(cardBlocker(st, 'O', 'arzt'), /keine eigene Figur/);
  st = mv(st, 'f6', 'f5');
  assert.equal(st.turn, 'M');
});

test('Ohne First Lieutenant sind die Offiziere geschlagen: Figuren starr, aber schlagbar; er schlägt nur noch die Mannschaft', () => {
  let st = bribed([['d8', 'FL'], ['b3', 'INF'], ['h7', 'INF'], ['d7', 'P:stone'], ['a2', 'stone'], ['h1', 'stone'], ['f1', 'stone'], ['c1', 'stone']], 'd7');
  assert.equal(st.demon?.out, 'O'); assert.equal(st.phase, 'play'); assert.equal(st.turn, 'M', 'der Zug geht an die Mannschaft über');
  st = mv(st, 'a2', 'c4');
  assert.ok(st.captured.O.includes('INF'), 'starre Figuren sind schlagbar');
  assert.equal(st.turn, 'M'); assert.equal(stw(st), f('c4')); assert.deepEqual(st.captured.M, ['stone']);
  assert.deepEqual(legalMoves({ ...st, turn: 'O' }, f('d8')), []);
  st = mv(st, 'h1', 'g2');
  assert.equal(at(st, 'h7')!.t, 'INF', 'die Offiziere schlägt er nicht mehr');
  assert.equal(st.captured.M.length, 2);
});

test('Geschlagene Offiziere: Die Mannschaft gewinnt, sobald sie ihn allein schlagen kann', () => {
  let st = running([['h8', 'INF'], ['b2', 'stone'], ['h1', 'stone']], 'd4', 'M', 'M');
  st.demon!.out = 'O';
  st = mv(st, 'b2', 'c3');
  assert.equal(st.phase, 'over'); assert.equal(st.winner, 'M'); assert.match(st.winReason!, /besessenen Steward/);
});

test('Ausgelöschte Mannschaft: Zug um Zug nur Offiziere und Steward', () => {
  let st = running([['a8', 'FL'], ['g8', 'KAN'], ['e7', 'INF'], ['g1', 'stone']], 'h4', 'M', 'M');
  st = mv(st, 'g1', 'h2');
  assert.equal(st.demon?.out, 'M'); assert.equal(st.turn, 'O'); assert.equal(st.phase, 'play');
  st = mv(st, 'a8', 'b8');
  assert.equal(st.demon?.next, 'O'); assert.equal(st.captured.O.length, 1); assert.equal(st.turn, 'O');
  st = running([['a8', 'FL'], ['g8', 'KAN'], ['g1', 'stone']], 'h4', 'M', 'M');
  st = mv(mv(st, 'g1', 'h2'), 'g8', 'h8');
  assert.equal(st.winner, 'O', 'der Mörser h8 kann h2 schlagen');
});

test('Bleibt niemand übrig, zählt die Partie nicht und wird wiederholt', () => {
  let st = running([['h8', 'INF'], ['g1', 'stone']], 'a5', 'M', 'M');
  st.demon!.out = 'O';
  st = mv(st, 'g1', 'h2');
  assert.equal(st.phase, 'over'); assert.equal(st.winner, null); assert.equal(st.void, true);
  assert.equal(actorOf(st, { type: 'restart' }), null);
  const push = pending({ players: { M: 'm', O: 'o' }, state: st });
  assert.ok(push.every((p) => p.key === 'wiederholen') && push.length === 2);
  const again = act(st, { type: 'restart' }, Math.random);
  assert.equal(again.phase, 'setup'); assert.equal(again.void, undefined); assert.equal(again.demon, undefined);
  assert.equal(again.board.filter(Boolean).length, 32); assert.ok(again.v > st.v);
  assert.throws(() => act(again, { type: 'restart' }, Math.random));
});

test('Fällt der Captain ohne Nachfolger, wenn die Mannschaft schon ausgelöscht ist, zählt die Partie nicht', () => {
  let st = running([['a8', 'FL'], ['e8', 'INF']], 'b3', 'O', 'O');
  st.demon!.out = 'M';
  st.board[f('e8')] = null; st.board[f('h8')] = { t: 'INF', s: 'O' };
  st = mv(st, 'a8', 'a7');
  assert.equal(st.void, true); assert.equal(st.winner, null);
});

test('Gibt die Mannschaft auf, wenn die Offiziere schon verloren haben, gewinnt niemand', () => {
  const st = running([['h8', 'INF'], ['g1', 'stone']], 'a5', 'M', 'M');
  st.demon!.out = 'O';
  assert.equal(act(st, { type: 'resign', side: 'M' }, low).void, true);
  assert.equal(act(st, { type: 'resign', side: 'O' }, low).winner, 'M');
});

test('Schlägt die Mannschaft den Captain selbst, endet die Partie wie gewohnt', () => {
  let st = running([['d5', 'FL'], ['h8', 'CAP'], ['c4', 'stone'], ['a1', 'stone']], 'h3', 'M', 'M');
  st = mv(st, 'c4', 'e6');
  assert.equal(st.phase, 'over'); assert.equal(st.winner, 'M');
});

test('Rota Zora: Setzt die Mannschaft aus, ist trotzdem der besessene Steward an der Reihe', () => {
  let st = running([['d8', 'FL'], ['h8', 'MAR'], ['a1', 'stone'], ['c1', 'stone']], 'b5', 'M', 'O');
  st.hands.O = ['zora'];
  st = act(st, { type: 'card', side: 'O', index: 0 }, low);
  st = mv(st, 'd8', 'd7');
  assert.equal(st.turn, 'O'); assert.equal(st.captured.M.length, 1); assert.equal(st.demon?.next, 'O');
});

test('Neu geschlagene Figur: Ein wartender Fähnrich kann gleich umgewandelt werden', () => {
  let st = running([['d8', 'FL'], ['b6', 'MAR'], ['g1', 'INF'], ['a1', 'stone'], ['h3', 'stone']], 'b4', 'O', 'M');
  st = mv(st, 'h3', 'g4');
  assert.deepEqual(st.captured.O, ['MAR']);
  assert.equal(st.pending?.kind, 'promoO');
  assert.equal(resolveConversion(st, 'MAR').board[f('g1')]!.t, 'MAR');
});

test('Er lässt sich wie jeder Steward gegen eine Münze bewegen; Stewardkasse und Nachspielen stimmen', () => {
  const st = running([['d8', 'FL'], ['e5', 'INF'], ['a1', 'stone'], ['h1', 'stone']], 'd5', 'M', 'O');
  assert.ok(stewardMoves(st, f('d5')).includes(f('c4')));
  const next = act(st, { type: 'steward', from: f('d5'), to: f('c4'), coin: 'crown' }, low);
  assert.equal(stw(next), f('c4'));
  assert.deepEqual(newCoins(st, next), { crown: 1 });
  assert.equal(readFrame(frame(next)).board[f('c4')]!.ugur, true);
  // The move and the strike are two steps in the library.
  const m = running([['d8', 'FL'], ['a1', 'stone'], ['h1', 'stone']], 'b5', 'M', 'M');
  const after = mv(m, 'h1', 'g2');
  assert.equal(after.replay!.length, 2);
  assert.deepEqual(newCoins(m, after), { penny: 1 });
  assert.equal(after.strikes?.v, after.v);
});
