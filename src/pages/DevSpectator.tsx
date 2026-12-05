import GameView from '../components/GameView.tsx';
import { applyMove, endTurn, legalMoves, newGame, startGame, type GameState } from '../game/rules.ts';

// Development only: the spectator view of an online game without Firebase. /dev/zuschauen

function sample(): GameState {
  let st = startGame(newGame(Math.random), 'O');
  for (let n = 0; n < 8 && st.phase === 'play' && !st.pending; n++) {
    const from = st.board.findIndex((p, i) => p && p.s === st.turn && p.t !== 'STW' && legalMoves(st, i).length);
    if (from < 0) break;
    const m = legalMoves(st, from)[0];
    st = applyMove(st, m.from, m.to, m.path);
    if (st.fx.moved && st.phase === 'play') st = endTurn(st, st.turn);
  }
  return st;
}

export default function DevSpectator() {
  const st = sample();
  return (
    <GameView state={st} mySide={null} spectator names={{ M: 'Mr. Juniper', O: 'Lord Wright' }} onAction={() => { throw new Error('Du schaust nur zu.'); }}
      header={<div className="stack" style={{ gap: 10 }}><span className="rule">Wache auf der Tempest</span><div className="spectate-badge">Du schaust zu – das Brett aktualisiert sich von selbst.</div></div>} />
  );
}
