import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Table3D } from '../three/Table3D.ts';
import type { Action } from '../game/actions.ts';
import { TERRAIN, battleResult, capturedText, deployText } from '../game/battle.ts';
import { FeedbackButton } from './Feedback.tsx';
import { gameSnapshot } from '../game/snapshot.ts';
import {
  CARDS, COINS, PIECES, SIDE_NAME, articleStones, articleTargets, bribeTargets, cardBlocker, castleKind, coinsText, conversionOptions, legalMoves,
  maatCandidates, pieceName, pieceRule, picking, sqName, stewardMoves, type CardKey, type Coin, type GameState, type Move, type Options, type Side,
} from '../game/rules.ts';

interface Props {
  state: GameState;
  /** Side controlled in this browser; null means both (one device). */
  mySide: Side | null;
  names?: Record<Side, string | null>;
  onAction: (a: Action) => Promise<void> | void;
  /** Test scenes: any piece may move regardless of turn, no cards. */
  freeMode?: boolean;
  waiting?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  overActions?: ReactNode;
  onOptions?: (o: Options) => void;
  /** Where the in-game feedback comes from and extra facts for the report (game id, players …). */
  feedback?: { where?: string; context?: Record<string, string | number | boolean | null>; name?: string };
  /** Watching someone else's online game: everything visible, nothing can be moved or played (tester wish 05.12.2026). */
  spectator?: boolean;
}

type CoinAsk = { kind: 'bribe'; at: number } | { kind: 'steward'; from: number; to: number };

/** Coins of a purse, grouped and sorted by value. */
function coinGroups(list: Coin[]): [Coin, number][] {
  const n = new Map<Coin, number>();
  for (const c of list) n.set(c, (n.get(c) ?? 0) + 1);
  return [...n].sort((a, b) => COINS[b[0]].value - COINS[a[0]].value);
}

export function CoinChip({ c, n }: { c: Coin; n?: number }) {
  return <span className={`coin ${COINS[c].metal}`} title={`${COINS[c].n} (${COINS[c].metal})`}><i style={{ width: 10 + 6 * COINS[c].size, height: 10 + 6 * COINS[c].size }} />{n && n > 1 ? `${n}× ` : ''}{COINS[c].n}</span>;
}

const DICE = '⚀⚁⚂⚃⚄⚅';

/** Symbol of a card: Juri's pictures where there is one (28.12.2026), otherwise the character. */
function CardSym({ k }: { k: CardKey }) {
  const C = CARDS[k];
  return C.img ? <img src={C.img} alt="" style={{ width: '72%', height: '72%', objectFit: 'contain' }} /> : <>{C.sym}{'\uFE0E'}</>;
}

export default function GameView({ state: st, mySide, names, onAction, freeMode, waiting, header, footer, overActions, onOptions, feedback, spectator }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const table = useRef<Table3D | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [castleAsk, setCastleAsk] = useState<Move | null>(null);
  const [selCard, setSelCard] = useState<{ side: Side; index: number } | null>(null);
  const [follow, setFollow] = useState(mySide === null);
  const [toast, setToast] = useState('');
  const [hideOver, setHideOver] = useState(false);
  const [sending, setSending] = useState(false);
  const [bribeMode, setBribeMode] = useState(false);
  const [coinAsk, setCoinAsk] = useState<CoinAsk | null>(null);
  /** Marineartikel: the crew stone chosen to be pushed back (second click picks the square). */
  const [artSel, setArtSel] = useState<number | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const controls = (s: Side) => !spectator && (freeMode || mySide === null || mySide === s);

  // A card played by the other side is shown large over the board until it is clicked away (beta feedback #26).
  const lc = st.lastCard;
  const lcKey = lc ? `${location.pathname}|${lc.side}|${lc.v}` : '';
  const [seenCard, setSeenCard] = useState<string>(() => { try { return sessionStorage.getItem('deckmate-seen-card') ?? ''; } catch { return ''; } });
  const spotlight = !freeMode && lc && (mySide === null || lc.side !== mySide) && lc.moveNo >= st.moveNo - 1 && seenCard !== lcKey ? lc : null;
  const dismissCard = () => { setSeenCard(lcKey); try { sessionStorage.setItem('deckmate-seen-card', lcKey); } catch { /* private mode */ } };

  const bribes = !freeMode && controls('O') ? bribeTargets(st) : [];
  const ugurPick = st.pending?.kind === 'ugur' && controls('M') ? st.pending.options ?? [] : [];
  const maatPick = !freeMode && st.fx.maatPick && controls(st.turn) ? maatCandidates(st) : [];
  const artPick = !freeMode && st.fx.articlePick && controls(st.turn) ? articleStones(st) : [];
  const artMoves: Move[] = artSel !== null && artPick.includes(artSel) ? articleTargets(st, artSel).map((to) => ({ from: artSel, to, cap: [], path: [to] })) : [];
  const pickable = st.phase === 'setup' && st.deploy
    ? st.board.flatMap((q, i) => (q && controls(q.s) && (st.deploy?.[q.s]?.[q.t] ?? 0) > 0 ? [i] : []))
    : bribeMode ? bribes : ugurPick.length ? ugurPick : maatPick.length ? maatPick : artPick.length ? artPick.filter((i) => i !== artSel) : undefined;
  const result = battleResult(st);

  const moves = useMemo(() => {
    if (sel === null) return [];
    const p = st.board[sel];
    if (!p || sending) return [];
    // A Steward can be sent by whichever side is to move (if it commands him), one square in any direction.
    if (p.t === 'STW') return freeMode || !controls(st.turn) ? [] : stewardMoves(st, sel).map((to): Move => ({ from: sel, to, cap: [], path: [to] }));
    if (!controls(p.s)) return [];
    return legalMoves(st, sel, !!freeMode);
  }, [st, sel, mySide, freeMode, sending]);

  // Castling is offered via the Mörser (ring + question), not as extra target squares for the Captain.
  const castles = useMemo(() => moves.filter((m) => m.castle), [moves]);
  const plainMoves = useMemo(() => moves.filter((m) => !m.castle), [moves]);

  async function send(a: Action) {
    setSending(true);
    try { await onAction(a); } catch (err) { setToast((err as Error).message || 'Das hat nicht geklappt.'); setTimeout(() => setToast(''), 3200); }
    setSending(false);
  }

  const handlers = useRef({
    onSquare: (_i: number) => {},
    onCard: (side: Side, index: number) => setSelCard({ side, index }),
  });
  handlers.current.onSquare = (i: number) => {
    if (maatPick.length) {
      if (maatPick.includes(i)) send({ type: 'maat', at: i });
      else { setToast('Wähle einen der markierten Steine als Bootsmannsmaat.'); setTimeout(() => setToast(''), 2600); }
      return;
    }
    if (artPick.length) {
      const m = artMoves.find((x) => x.to === i);
      if (m) { setArtSel(null); send({ type: 'artikel', from: m.from, to: m.to }); return; }
      if (artPick.includes(i)) { setArtSel(i); return; }
      setToast('Wähle einen markierten Mannschaftsstein, dann das Feld schräg dahinter.'); setTimeout(() => setToast(''), 2600);
      return;
    }
    if (ugurPick.length) {
      if (ugurPick.includes(i)) send({ type: 'ugur', at: i });
      else { setToast('Wähle einen der markierten Offiziere für Ugur.'); setTimeout(() => setToast(''), 2600); }
      return;
    }
    if (bribeMode) {
      if (bribes.includes(i)) setCoinAsk({ kind: 'bribe', at: i });
      else { setBribeMode(false); setToast('Bestechung abgebrochen.'); setTimeout(() => setToast(''), 1800); }
      return;
    }
    if (sel !== null && st.board[sel]?.t === 'STW') {
      const m = moves.find((x) => x.to === i);
      if (m) { setCoinAsk({ kind: 'steward', from: sel, to: i }); return; }
    }
    if (st.phase === 'setup' && st.deploy) {
      const q = st.board[i];
      if (q && controls(q.s) && (st.deploy[q.s]?.[q.t] ?? 0) > 0) send({ type: 'remove', at: i });
      else if (q && controls(q.s)) { setToast(q.t === 'FL' ? 'Der Captain führt das Heer und bleibt auf dem Brett.' : 'Von dieser Figur fehlt deinem Heer keine.'); setTimeout(() => setToast(''), 2600); }
      return;
    }
    if (st.fx.shieldPick && controls(st.turn)) {
      const p = st.board[i];
      if (p && p.s === st.turn) send({ type: 'shield', at: i });
      else { setToast(`Wähle eine Figur der ${SIDE_NAME[st.turn]} für die Ehrenwache.`); setTimeout(() => setToast(''), 2600); }
      return;
    }
    if (sel !== null) {
      const c = castles.find((x) => x.castle!.rookFrom === i);
      if (c) { setCastleAsk(c); return; }
    }
    setCastleAsk(null);
    const m = sel !== null ? plainMoves.find((x) => x.to === i) : undefined;
    if (m) { setSel(null); send({ type: 'move', from: m.from, to: m.to, path: m.path }); return; }
    setSel(st.board[i] ? i : null);
  };

  useEffect(() => {
    if (!host.current) return;
    const t = new Table3D(host.current, {
      onSquare: (i) => handlers.current.onSquare(i),
      onCard: (s, i) => handlers.current.onCard(s, i),
    });
    table.current = t;
    if (mySide) t.face(mySide);
    return () => { t.dispose(); table.current = null; };
  }, []);

  useEffect(() => {
    table.current?.setLand(st.battle?.land);
    table.current?.update({ state: st, selected: artMoves.length ? artSel : sel, moves: artMoves.length ? artMoves : plainMoves, shieldPick: st.fx.shieldPick && controls(st.turn), selectedCard: selCard, pickable: [...(pickable ?? []), ...castles.map((c) => c.castle!.rookFrom)] });
  });

  useEffect(() => { if (follow && st.phase === 'play') table.current?.face(st.turn); }, [st.turn, st.phase, follow]);
  useEffect(() => { setSel(null); setCastleAsk(null); setCoinAsk(null); setBribeMode(false); setArtSel(null); }, [st.v]);
  // The log shows the whole game; keep it scrolled to the latest move unless the player scrolled up to read.
  const recordLen = st.record?.length ?? st.log.length;
  useEffect(() => {
    const el = logRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [recordLen]);
  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, []);
  useEffect(() => { setCastleAsk(null); }, [sel]);
  useEffect(() => { if (st.phase !== 'over') setHideOver(false); }, [st.phase]);
  useEffect(() => { if (selCard && !st.hands[selCard.side][selCard.index]) setSelCard(null); }, [st.hands, selCard]);

  const p = sel !== null ? st.board[sel] : null;
  const caps = plainMoves.filter((m) => m.cap.length).length;
  const mustCap = p && !freeMode && plainMoves.length && plainMoves.every((m) => m.cap.length) && caps > 0;
  const nameOf = (s: Side) => names?.[s] ?? SIDE_NAME[s];
  const myTurn = !spectator && (mySide === null || st.turn === mySide);

  const chips: string[] = [];
  if (st.fx.noPflicht) chips.push('Keine Schlagpflicht');
  if (st.fx.calm) chips.push(`Ruhe vor dem Sturm: ${SIDE_NAME[st.fx.calm]} schlagen nicht`);
  if (st.fx.retreat) chips.push('Böe: Zusatzschritt, 1 Feld in jede Richtung');
  if (st.fx.gust && !st.fx.moved) chips.push('Böe-Schritt gemacht – jetzt regulär ziehen');
  if (st.fx.shieldPick) chips.push('Figur für Ehrenwache wählen');
  if (st.fx.maatPick) chips.push('Stein für den Bootsmannsmaat wählen');
  if (st.fx.articlePick) chips.push('Marineartikel: Stein zurückversetzen');
  if (st.fx.onlyUgur) chips.push('Rota Zora: Die Mannschaft ist verwirrt, nur Ugur zieht');
  if (st.fx.bribed) chips.push('Steward bestochen');
  if (st.demon && st.phase === 'play') {
    chips.push(`Besessener Steward: schlägt nach dem ${st.demon.out === 'M' ? 'nächsten Zug' : 'nächsten Zug der Mannschaft'} ${st.demon.next === 'M' ? 'einen Mannschaftsstein' : 'einen Offizier'}`);
    if (st.demon.out) chips.push(`${SIDE_NAME[st.demon.out]} ausgeschaltet – jetzt zählt nur noch, den Steward zu schlagen`);
  }
  if (st.fx.stewardMoved) chips.push('Steward bewegt');
  if (st.fx.played && !st.fx.moved && !picking(st) && !st.fx.retreat && !st.fx.gust && st.phase === 'play') chips.push('Karte gespielt – jetzt ziehen');
  if (st.fx.moved && !picking(st)) chips.push('Gezogen – Karte noch möglich');
  (['M', 'O'] as Side[]).forEach((s) => { if (st.fx.skip[s]) chips.push(`${SIDE_NAME[s]} setzen nächsten Zug aus`); });
  st.board.forEach((q) => { if (q?.shielded) chips.push(`${pieceName(q)} unter Ehrenwache`); });

  const turnTitle = freeMode ? 'Testszene'
    : st.phase === 'setup' ? 'Vor dem Ablegen'
    : st.phase === 'over' ? (st.winner ? `${SIDE_NAME[st.winner]} gewinnen` : 'Partie nicht gewertet')
    : spectator ? `${nameOf(st.turn)} (${SIDE_NAME[st.turn]}) am Zug`
    : mySide === null ? `${SIDE_NAME[st.turn]} am Zug`
    : myTurn ? 'Du bist am Zug' : `${nameOf(st.turn)} ist am Zug`;
  const turnSub = freeMode ? 'Freies Ziehen ohne Zugreihenfolge'
    : st.phase === 'setup' ? 'Die Offiziere beginnen'
    : st.phase === 'over' ? st.winReason ?? ''
    : `Zug ${st.moveNo}${st.fx.played ? ' · Karte gespielt' : ''}`;
  const turnDot = st.phase === 'over' ? st.winner : st.phase === 'play' && !freeMode ? st.turn : null;

  const card = selCard ? st.hands[selCard.side][selCard.index] : undefined;
  const afterMoveWait = !freeMode && st.phase === 'play' && !!st.fx.moved && !picking(st) && controls(st.turn);
  const stuck = !freeMode && st.phase === 'play' && controls(st.turn) && !st.pending && !picking(st) && !st.fx.moved
    && !st.board.some((q, i) => q && q.s === st.turn && legalMoves(st, i).length);
  const cardWhy = card && selCard ? (freeMode ? 'In Testszenen gibt es keine Karten.' : !controls(selCard.side) ? 'Das ist eine Karte der Gegenseite.' : cardBlocker(st, selCard.side, card)) : '';

  return (
    <div className="app">
      <div className="stage" ref={host}>
        <div className="hud" title="Ziehen dreht · Mausrad zoomt"><h1>Deckmate</h1></div>
        <div className="feedback-fab">
          <FeedbackButton
            where={feedback?.where ?? (st.battle ? 'schlacht' : spectator ? 'zuschauen' : mySide === null ? 'lokal' : 'partie')}
            variant="game" className="primary" defaultName={feedback?.name}
            title="Feedback zu dieser Stelle"
            intro="Stimmt eine Regel nicht, hakt etwas oder hast du eine Idee? Beschreib kurz, was passiert ist."
            label={<><span aria-hidden="true">✎</span> Feedback</>}
            context={{
              Zug: st.moveNo,
              'Am Zug': st.phase === 'play' ? SIDE_NAME[st.turn] : st.phase === 'over' ? 'beendet' : 'vor dem Start',
              'Meine Seite': spectator ? 'Zuschauer' : mySide ? SIDE_NAME[mySide] : 'beide (ein Gerät)',
              Mannschaft: names?.M ?? null, Offiziere: names?.O ?? null,
              Schlacht: st.battle?.province ?? null,
              Testszene: freeMode ? true : null,
              ...feedback?.context,
            }}
            game={() => gameSnapshot(st)}
          />
        </div>
        {toast && <div className="toast" role="alert">{toast}</div>}
        <div className="viewbtns">
          <button type="button" onClick={() => table.current?.face('M')}>Mannschaft</button>
          <button type="button" onClick={() => table.current?.face('O')}>Offiziere</button>
          <button type="button" onClick={() => table.current?.topDown()}>Draufsicht</button>
          <button type="button" aria-label="Näher heran" onClick={() => table.current?.zoom(-1.5)}>+</button>
          <button type="button" aria-label="Weiter weg" onClick={() => table.current?.zoom(1.5)}>−</button>
        </div>
        {!freeMode && st.phase === 'play' && (st.fx.maatPick || st.fx.articlePick) && controls(st.turn) && (
          <div className="toast" role="status" style={{ top: 'auto', bottom: 64 }}>{st.fx.maatPick
            ? 'Bootsmannsmaat: Tippe einen markierten Stein an. Er bekommt einen zweiten Stein obendrauf.'
            : artSel === null ? 'Marineartikel: Tippe einen markierten Mannschaftsstein an.' : 'Marineartikel: Tippe jetzt das Feld schräg dahinter an.'}</div>
        )}
        {!freeMode && st.phase === 'play' && st.fx.shieldPick && controls(st.turn) && (
          <div className="toast" role="status" style={{ top: 'auto', bottom: 64 }}>Ehrenwache: Tippe jetzt eine eigene Figur an. Sie wird geschützt, danach ziehst du wie gewohnt.</div>
        )}
        {waiting && <div className="overlay"><div className="dialog">{waiting}</div></div>}
        {!waiting && castleAsk && sel !== null && (
          <div className="overlay" role="dialog" aria-modal="true" aria-label="Rochade">
            <div className="dialog">
              <h2>Rochade?</h2>
              <p>Captain {sqName(castleAsk.from)} → {sqName(castleAsk.to)}, Mörser {sqName(castleAsk.castle!.rookFrom)} → {sqName(castleAsk.castle!.rookTo)} ({castleKind(castleAsk) === 'kurz' ? 'kurze' : 'lange'} Rochade). Das zählt als dein Zug.</p>
              <div className="row">
                <button type="button" className="primary" autoFocus disabled={sending} onClick={() => { const m = castleAsk; setCastleAsk(null); setSel(null); send({ type: 'move', from: m.from, to: m.to, path: m.path }); }}>Rochade</button>
                <button type="button" className="ghost" onClick={() => setCastleAsk(null)}>Abbrechen</button>
              </div>
            </div>
          </div>
        )}
        {!waiting && spotlight && (
          <div className="overlay card-spot" role="dialog" aria-modal="true" aria-label={`Karte ausgespielt: ${CARDS[spotlight.key].t}`}>
            <div className="spot-wrap">
              <div className="spot-head">{mySide !== null && names?.[spotlight.side] ? `${names[spotlight.side]} spielt` : spotlight.side === 'M' ? 'Die Mannschaft spielt' : 'Die Offiziere spielen'} eine Karte</div>
              <div className={`spot-card ${spotlight.side}`}>
                <div className="spot-side">{spotlight.side === 'M' ? 'Mannschaft' : 'Offiziere'}</div>
                <div className="spot-sym" aria-hidden="true"><CardSym k={spotlight.key} /></div>
                <h2>{CARDS[spotlight.key].t}</h2>
                <p className="spot-story">{CARDS[spotlight.key].story}</p>
                <p className="spot-effect">{CARDS[spotlight.key].e}</p>
              </div>
              <button type="button" className="primary" autoFocus onClick={dismissCard}>Verstanden</button>
            </div>
          </div>
        )}
        {!waiting && !spotlight && st.pending && st.pending.kind !== 'ugur' && (st.pending.kind === 'promoM' ? controls('M') : controls('O')) && (
          <div className="overlay" role="dialog" aria-modal="true" aria-label={st.pending.kind === 'promoM' ? 'Beförderung' : 'Umwandlung'}>
            <div className="dialog promo-dialog">
              {st.pending.kind === 'promoM' ? <>
                <h2>Beförderung auf {sqName(st.pending.at)}</h2>
                <p>Der Stein hat das Achterdeck erreicht. Pasch ergibt einen Mörser (schwarz), kein Pasch einen Kaplan (weiß).</p>
                <div className="dice big" aria-hidden="true">⚂ ⚄</div>
                <div className="row" style={{ justifyContent: 'center' }}><button type="button" className="primary" autoFocus disabled={sending} onClick={() => send({ type: 'roll' })}>Würfeln</button></div>
              </> : <>
                <h2>Umwandlung auf {sqName(st.pending.at)}</h2>
                <p>{st.pending.waited ? 'Der wartende Fähnrich kann jetzt umgewandelt werden. Danach zieht ihr wie gewohnt.' : 'Der Fähnrich hat Reihe 1 erreicht.'} Zur Wahl stehen eure geschlagenen Figuren. Welche soll er werden?</p>
                <div className="pick-grid">{conversionOptions(st).map((t) =>
                  <button key={t} type="button" disabled={sending} onClick={() => send({ type: 'convert', t })}><b>{PIECES[t].n}</b><span>{PIECES[t].r.split('.')[0]}</span></button>)}</div>
              </>}
            </div>
          </div>
        )}
        {!waiting && st.pending && st.pending.kind !== 'ugur' && !(st.pending.kind === 'promoM' ? controls('M') : controls('O')) && (
          <div className="toast" role="status" style={{ top: 'auto', bottom: 64 }}>{st.pending.kind === 'promoM' ? 'Die Mannschaft würfelt die Beförderung aus …' : 'Die Offiziere wählen die neue Figur …'}</div>
        )}
        {!waiting && st.pending?.kind === 'ugur' && (
          <div className="toast ugur" role="status" style={{ top: 'auto', bottom: 64 }}>{ugurPick.length ? 'Ugur verlässt den Fähnrich: Tippe den markierten Offizier an, den er ergreifen soll.' : 'Die Mannschaft wählt, welchen Offizier Ugur ergreift …'}</div>
        )}
        {!waiting && bribeMode && (
          <div className="toast" role="status" style={{ top: 'auto', bottom: 64 }}>Bestechung: Tippe einen markierten Mannschaftsstein an. Woanders tippen bricht ab.</div>
        )}
        {!waiting && coinAsk && (
          <div className="overlay" role="dialog" aria-modal="true" aria-label="Münze wählen">
            <div className="dialog">
              <h2>{coinAsk.kind === 'bribe' ? `Stein ${sqName(coinAsk.at)} bestechen` : `Steward ${sqName(coinAsk.from)} → ${sqName(coinAsk.to)}`}</h2>
              <p>{coinAsk.kind === 'bribe'
                ? 'Die Münze bleibt auf dem Stein liegen. Er wird zum Steward: unschlagbar, schlägt selbst nicht, steht im Weg. Für ihn verfällt die Schlagpflicht; könnt ihr einen anderen Stein schlagen, müsst ihr das weiterhin. Vorsicht: Steckt Ugur in dem Stein, schlägt der Steward sofort einen eurer Offiziere.'
                : 'Für jeden Gang legt ihr eine weitere Münze auf den Steward. Danach zieht ihr wie gewohnt.'} Welche Münze?</p>
              <div className="pick-grid coins">{coinGroups(st.purse?.[coinAsk.kind === 'bribe' ? 'O' : st.turn] ?? []).map(([c, n]) => (
                <button key={c} type="button" disabled={sending} onClick={() => {
                  const a = coinAsk; setCoinAsk(null); setBribeMode(false); setSel(null);
                  send(a.kind === 'bribe' ? { type: 'bribe', at: a.at, coin: c } : { type: 'steward', from: a.from, to: a.to, coin: c });
                }}><CoinChip c={c} /><span>{n} übrig</span></button>))}</div>
              <div className="row" style={{ justifyContent: 'center' }}><button type="button" className="ghost" onClick={() => setCoinAsk(null)}>Abbrechen</button></div>
            </div>
          </div>
        )}
        {!waiting && !freeMode && !spectator && st.phase === 'setup' && st.deploy && (
          <div className="toast" role="status" style={{ top: 'auto', bottom: 64 }}>Aufstellung: Tippe die Figuren an, die deinem Heer fehlen. Ihre Felder bleiben in der Schlacht leer.</div>
        )}
        {!waiting && !freeMode && !spectator && st.phase === 'setup' && !st.deploy && (
          <div className="overlay"><div className="dialog">
            <h2>{st.battle ? `Schlacht um ${st.battle.province}` : 'Klar zum Auslaufen'}</h2>
            <p>{st.battle ? 'Die Karten liegen vor jeder Seite auf dem Tisch.' : 'Jede Seite hat ihre vier Karten vor sich auf dem Tisch, jede ist einmal spielbar.'} Pro Zug darf eine Karte gespielt werden, vor oder nach dem Ziehen.</p>
            {(st.options.zora || st.options.ugur || st.options.steward) && (
              <div className="ext-list">
                {st.options.zora && <div><b>Die Rota Zora</b> liegt bei den Offizieren: einmal pro Partie ein weiterer Zug.</div>}
                {st.options.ugur && <div><b>Ugur</b> lauert in einem der Mannschaftssteine. Niemand weiß, in welchem.</div>}
                {st.options.steward && st.purse && <div><b>Münzen</b> ausgewürfelt – Mannschaft: {coinsText(st.purse.M)} · Offiziere: {coinsText(st.purse.O)}</div>}
              </div>
            )}
            <p className="rule">Die Offiziere beginnen – sie haben immer die Initiative.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button type="button" className="primary" disabled={sending} onClick={() => send({ type: 'start' })}>Leinen los – Offiziere beginnen</button>
            </div>
          </div></div>
        )}
        {!freeMode && st.phase === 'over' && !hideOver && (
          <div className="overlay"><div className="dialog">
            <h2>{!st.winner ? 'Partie nicht gewertet' : result ? result.headline : mySide === null || spectator ? `${SIDE_NAME[st.winner]} gewinnen` : st.winner === mySide ? 'Sieg!' : 'Niederlage'}</h2>
            <p>{st.winReason} Die Partie dauerte {st.moveNo - 1} Züge.</p>
            {result && <>
              <p>{result.detail}</p>
              <div className="stack" style={{ gap: 4, textAlign: 'left' }}>
                <div className="rule"><b>{result.attacker.house}</b> (Offiziere): {result.attacker.size} Figuren zurück aufs Kartenfeld, {result.attacker.lost} verloren</div>
                <div className="rule"><b>{result.defender.house}</b> (Mannschaft): {result.defender.size} Steine zurück, {result.defender.lost} verloren</div>
              </div>
            </>}
            <div className="row" style={{ justifyContent: 'center' }}>{st.void ? !spectator && <button type="button" className="primary" disabled={sending} onClick={() => send({ type: 'restart' })}>Partie wiederholen</button> : overActions}<button type="button" onClick={() => setHideOver(true)}>Brett ansehen</button></div>
          </div></div>
        )}
      </div>

      <aside className="panel">
        {header}
        <div className="card">
          <div className="turn">
            <span className={`dot ${turnDot ?? ''}`} style={turnDot ? undefined : { background: freeMode ? 'var(--brass)' : 'var(--muted)' }} />
            <div><div className="who">{turnTitle}</div><div className="sub">{turnSub}</div></div>
          </div>
          {chips.length > 0 && !freeMode && <div className="fx">{chips.map((c) => <span key={c}>{c}</span>)}</div>}
        </div>

        {st.pending && (
          <div className="card promo">
            <h2>{st.pending.kind === 'promoM' ? `Beförderung auf ${sqName(st.pending.at)}` : st.pending.kind === 'promoO' ? `Umwandlung auf ${sqName(st.pending.at)}` : 'Ugur sucht ein neues Opfer'}</h2>
            <div className="rule">{st.pending.kind === 'ugur'
              ? (ugurPick.length ? 'Tippe auf dem Brett einen der markierten Offiziere an.' : 'Die Mannschaft wählt.')
              : 'Die Auswahl liegt über dem Spielfeld.'}</div>
          </div>
        )}
        {st.battle && (
          <div className="card">
            <div className="lbl">Schlacht um {st.battle.province}</div>
            <div className="rule" style={{ marginTop: 4 }}><b>{st.battle.attacker.house}</b> greift an (Offiziere) · <b>{st.battle.defender.house}</b> verteidigt (Mannschaft)</div>
            <div className="rule" style={{ marginTop: 4 }}>Gelände {TERRAIN[st.battle.terrain].n}: {TERRAIN[st.battle.terrain].rule}</div>
          </div>
        )}
        {st.phase === 'setup' && st.deploy && (
          <div className="card promo">
            <h2>Aufstellung</h2>
            <div className="rule">Jede Seite nimmt selbst die Figuren vom Brett, die ihrem Heer fehlen. Die hellblau markierten Figuren kommen dafür infrage.</div>
            {(['O', 'M'] as Side[]).map((s) => st.deploy?.[s] && (
              <div key={s} className={`side ${s}`} style={{ marginTop: 8 }}>{SIDE_NAME[s]}: noch {deployText(st, s)} entfernen</div>
            ))}
          </div>
        )}
        {st.void && hideOver && !spectator && (
          <div className="card promo">
            <h2>Partie nicht gewertet</h2>
            <div className="rule">Niemand kann mehr gewinnen. Die Partie wird mit denselben Seiten wiederholt.</div>
            <div className="row" style={{ marginTop: 10 }}><button type="button" className="primary" disabled={sending} onClick={() => send({ type: 'restart' })}>Partie wiederholen</button></div>
          </div>
        )}
        {afterMoveWait && (
          <div className="card promo">
            <h2>Zug ausgeführt</h2>
            <div className="rule">Du kannst jetzt noch eine Karte ausspielen oder den Zug beenden.</div>
            <div className="row" style={{ marginTop: 10 }}><button type="button" className="primary" disabled={sending} onClick={() => send({ type: 'endTurn' })}>Zug beenden</button></div>
          </div>
        )}
        {bribes.length > 0 && !bribeMode && (
          <div className="card promo">
            <h2>Schlagpflicht – oder bestechen?</h2>
            <div className="rule">Legt eine Münze auf einen Mannschaftsstein, den ihr schlagen müsstet. Er wird zum Steward und ist unschlagbar. Die Schlagpflicht gegenüber anderen Steinen bleibt. Das geht nur einmal pro Partie.</div>
            <div className="row" style={{ marginTop: 10 }}><button type="button" disabled={sending} onClick={() => { setSel(null); setBribeMode(true); }}>Steward bestechen</button></div>
          </div>
        )}
        {stuck && <div className="card"><div className="warn">Die {SIDE_NAME[st.turn]} haben gerade keinen erlaubten Zug.</div><div className="row" style={{ marginTop: 10 }}><button type="button" className="primary" disabled={sending} onClick={() => send({ type: 'endTurn' })}>Weiter</button></div></div>}
        {st.lastDice && <div className="card"><div className="lbl">Letzter Wurf</div><div className="dice">{DICE[st.lastDice[0] - 1]} {DICE[st.lastDice[1] - 1]}</div></div>}

        {!freeMode && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="lbl">Karten auf dem Tisch</div>
            {(['O', 'M'] as Side[]).map((s) => (
              <div key={s} className="stack" style={{ gap: 6 }}>
                <div className={`side ${s}`}>{nameOf(s)}{mySide === s ? ' (du)' : ''}</div>
                {st.purse && <div className="purse">{st.purse[s].length ? coinGroups(st.purse[s]).map(([c, n]) => <CoinChip key={c} c={c} n={n} />) : <span className="rule">Keine Münzen mehr</span>}</div>}
                <div className="row">{st.hands[s].length ? st.hands[s].map((k, i) => (
                  <button key={i} type="button" className={`chip${selCard?.side === s && selCard.index === i ? ' on' : ''}`} onClick={() => setSelCard({ side: s, index: i })}>
                    <i style={{ background: s === 'M' ? 'var(--coral)' : 'var(--navy)' }} />{CARDS[k].t}
                  </button>)) : <span className="rule">Keine Karten</span>}</div>
              </div>
            ))}
          </div>
        )}
        {card && selCard && (
          <div className="card">
            <h2>{CARDS[card].t}</h2>
            <div className={`side ${selCard.side}`}>Karte der {SIDE_NAME[selCard.side]}</div>
            <div className="story">{CARDS[card].story}</div>
            <div>{CARDS[card].e}</div>
            {!spectator && <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className={cardWhy ? 'muted' : 'primary'} disabled={sending} onClick={() => { if (!cardWhy) { send({ type: 'card', side: selCard.side, index: selCard.index }); setSelCard(null); } }}>Karte ausspielen</button>
            </div>}
            {!spectator && cardWhy && <div className="warn" style={{ marginTop: 8 }}>{cardWhy}</div>}
          </div>
        )}

        <div className="card">
          {st.fx.shieldPick && controls(st.turn) ? <>
            <h2>Ehrenwache</h2><div className="rule">Klicke eine Figur der {SIDE_NAME[st.turn]} an. Sie ist bis zum Ende des nächsten gegnerischen Zugs geschützt.</div>
          </> : st.fx.maatPick && controls(st.turn) ? <>
            <h2>Bootsmannsmaat</h2><div className="rule">Klicke einen gewöhnlichen Stein der Mannschaft an. Er wird Bootsmannsmaat und darf ab jetzt auch diagonal rückwärts ziehen. Steine neben ihm dürfen zweimal diagonal vorwärts ziehen.</div>
          </> : st.fx.articlePick && controls(st.turn) ? <>
            <h2>Verlesung der Marineartikel</h2><div className="rule">Klicke einen markierten Mannschaftsstein an und dann ein freies Feld schräg hinter ihm (Richtung Bilge).</div>
          </> : p ? <>
            <h2>{pieceName(p)}</h2>
            <div className={`side ${p.t === 'STW' ? '' : p.s}`} style={{ marginBottom: 8 }}>{p.t === 'STW' ? (p.ugur ? 'gegen alle' : 'neutral') : SIDE_NAME[p.s]} · Feld {sqName(sel!)}{p.shielded ? ' · unter Ehrenwache' : ''}</div>
            <div className="rule">{pieceRule(p)}</div>
            {p.t === 'STW' ? <>
              {p.coins?.length ? <div className="purse" style={{ marginTop: 8 }}>{coinGroups(p.coins).map(([c, n]) => <CoinChip key={c} c={c} n={n} />)}</div> : null}
              {!spectator && <div className="count">{plainMoves.length ? `${plainMoves.length} Felder erreichbar – Ziel antippen, dann Münze wählen` : 'Gerade nicht bewegbar (keine eigene Figur daneben oder in Schlagreichweite, schon bewegt oder keine Münzen).'}</div>}
            </> : spectator ? null : <div className="count">{plainMoves.length} legale Züge, davon {caps} Schläge</div>}
            {castles.length > 0 && <div className="rule" style={{ marginTop: 8 }}>Rochade möglich: Klicke den markierten Mörser an.</div>}
            {!freeMode && !spectator && st.phase === 'play' && p.t !== 'STW' && p.s !== st.turn && <div className="warn" style={{ marginTop: 8 }}>Die {SIDE_NAME[p.s]} sind nicht am Zug.</div>}
            {!freeMode && mySide && p.t !== 'STW' && p.s !== mySide && p.s === st.turn && <div className="warn" style={{ marginTop: 8 }}>Das ist eine Figur der Gegenseite.</div>}
            {!freeMode && !spectator && st.fx.onlyUgur && p.s === 'M' && !p.ugur && p.t !== 'STW' && <div className="warn" style={{ marginTop: 8 }}>Die Rota Zora verwirrt die Mannschaft: Nur Ugur darf ziehen.</div>}
            {mustCap && !spectator ? <div className="warn" style={{ marginTop: 8 }}>Schlagpflicht aktiv.</div> : null}
          </> : <>
            <div className="rule">{spectator ? 'Du schaust zu. Figur antippen, um zu sehen, was sie kann.' : 'Figur antippen, um ihre Züge zu sehen.'}</div>
          </>}
        </div>

        <details className="fold">
          <summary>Einstellungen und Zeichen</summary>
          {onOptions ? <>
            <label className="opt"><input type="checkbox" checked={st.options.sideFirst} onChange={(e) => onOptions({ ...st.options, sideFirst: e.target.checked })} /> Seitlicher Schlag als erster Schlag erlaubt</label>
          </> : <div className="rule">Seitlicher Erstschlag: {st.options.sideFirst ? 'ja' : 'nein'}</div>}
          <div className="rule">Schlagpflicht gilt für die Offiziere und für beförderte Steine. Gewöhnliche Mannschaftssteine dürfen schlagen, müssen aber nicht.</div>
          <label className="opt"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Kamera dreht zur Seite, die am Zug ist</label>
          <div className="legend">
            <span><i style={{ background: 'var(--mark)', borderRadius: '50%' }} />Zug</span>
            <span><i style={{ border: '2px solid var(--hit)', borderRadius: '50%', boxSizing: 'border-box' }} />Schlag</span>
            <span><i style={{ background: 'var(--brass)' }} />Serienpfad (über ein Schlagziel fahren)</span>
          </div>
        </details>
        {footer}
        <div className="stack" style={{ gap: 6 }}>
          {(st.captured?.M?.length || st.captured?.O?.length) ? (
            <div className="rule" style={{ fontSize: 12, marginBottom: 6 }}>
              <div><b>Geschlagen, Mannschaft:</b> {capturedText(st.captured.M) || '–'}</div>
              <div><b>Geschlagen, Offiziere:</b> {capturedText(st.captured.O) || '–'}</div>
            </div>
          ) : null}
          <div className="lbl">Logbuch · alle Züge</div>
          <div className="log full" ref={logRef} tabIndex={0} aria-label="Logbuch der Partie">
            {(st.record?.length ? st.record : [...st.log].reverse()).map((l, i, all) => <div key={i} className={i === all.length - 1 ? 'latest' : undefined}>{l}</div>)}
            {!(st.record?.length || st.log.length) && <div>Noch keine Züge.</div>}
          </div>
        </div>
      </aside>
    </div>
  );
}
