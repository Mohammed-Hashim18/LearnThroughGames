import { format, isRtl, messages } from '@game-learning/locales';
import { type CardKind, isSabotage } from '@game-learning/protocol/race';
import { Flag, Shield, Swords, Timer, Trophy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { RaceOverlay } from '../../shared/bridge.ts';

const lookup = (table: object, key: string): string | undefined =>
  (table as Record<string, string>)[key];

const CARD_ICON: Record<CardKind, string> = {
  geo: '💰',
  mask: '❤️',
  soul: '🔵',
  ward: '🛡️',
  darkness: '🌑',
  'soul-drain': '🩸',
  'heavy-feet': '🐢',
};

/** How long a feed line stays on screen. */
const FEED_MS = 9000;

/**
 * The Study race on the overlay: a race bar (everyone's right answers vs the goal), the hand
 * (Ctrl+Alt+1..3), a feed of events, the incoming-attack banner (the defend question itself is
 * a normal question card), a target picker, and the end screen.
 */
export function RaceHud(props: {
  onRace: (listener: (race: RaceOverlay | null) => void) => () => void;
  onRaceKey: (listener: (slot: number) => void) => () => void;
  play: (card: string, target?: string) => void;
  /** The HUD needs clicks (target picker, end screen). */
  setInteractive: (on: boolean) => void;
  /** A question card is on screen: keep the hand small and out of its way. */
  cardOpen: boolean;
}) {
  const { onRace, onRaceKey, play, setInteractive } = props;
  const [race, setRace] = useState<RaceOverlay | null>(null);
  const [picking, setPicking] = useState<string | undefined>();
  const [endClosed, setEndClosed] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => onRace(setRace), [onRace]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  const view = race?.view;
  const endedKey = view?.ended ? JSON.stringify(view.ended.standings) : '';
  // A new end screen opens even if the last one was closed.
  useEffect(() => setEndClosed(endedKey === ''), [endedKey]);
  const showEnd = view?.phase === 'ended' && view.ended !== undefined && !endClosed;

  const rivals = view ? view.players.filter((p) => p.id !== view.me && p.connected) : [];
  // Read the latest values inside the key listener.
  const latest = useRef({ view, picking, rivals, showEnd });
  latest.current = { view, picking, rivals, showEnd };

  // A slot key (Ctrl+Alt+1..3) or a click on a card: play it, pick a rival, or close the end.
  const slotAction = useRef((_slot: number) => {});
  slotAction.current = (slot: number) => {
    const { view: v, picking: pick, rivals: rs, showEnd: end } = latest.current;
    if (!v) return;
    if (end) return setEndClosed(true);
    if (pick) {
      const rival = rs[slot - 1];
      if (rival) play(pick, rival.id);
      return setPicking(undefined);
    }
    const card = v.hand[slot - 1];
    if (!card || v.phase !== 'racing') return;
    if (isSabotage(card.kind) && rs.length > 1) return setPicking(card.id);
    play(card.id);
  };
  useEffect(() => onRaceKey((slot) => slotAction.current(slot)), [onRaceKey]);

  const interactive = picking !== undefined || showEnd;
  useEffect(() => setInteractive(interactive), [interactive, setInteractive]);
  useEffect(() => {
    if (view?.phase !== 'racing') setPicking(undefined);
  }, [view?.phase]);

  if (!view || !race) return null;
  const lang = race.language;
  const t = messages(lang).race;
  const cardName = (kind: CardKind) => lookup(t.cards, kind) ?? kind;
  const goal = view.rules?.goal ?? 20;
  const left = view.endsAt !== undefined ? Math.max(0, view.endsAt - now) : undefined;
  const cooldown =
    view.sabotageReadyAt !== undefined ? Math.ceil((view.sabotageReadyAt - now) / 1000) : 0;
  const me = view.players.find((p) => p.id === view.me);
  const feed = view.feed.filter((f) => now - f.at < FEED_MS).slice(-4);
  const pickCard = view.hand.find((c) => c.id === picking);

  return (
    <div className="race-hud" dir={isRtl(lang) ? 'rtl' : 'ltr'} lang={lang}>
      {view.phase !== 'lobby' && (
        <div className="race-bar" role="status" aria-label={t.goal}>
          <Trophy size="1em" aria-hidden className="icon" />
          {view.players.map((p) => (
            <span
              key={p.id}
              className={`racer${p.id === view.me ? ' me' : ''}${p.connected ? '' : ' off'}`}
            >
              <span className="name" dir="auto">
                {p.name}
              </span>
              <span className="track" aria-hidden>
                <span style={{ width: `${Math.min(100, (p.right / goal) * 100)}%` }} />
              </span>
              <b>
                {p.right}/{goal}
              </b>
              {p.ward && <Shield size="0.9em" aria-label={t.ward} className="icon ward" />}
            </span>
          ))}
          {left !== undefined && view.phase === 'racing' && (
            <span className="clock">
              <Timer size="1em" aria-hidden className="icon" />{' '}
              {format(t.timeLeft, { time: clock(left) })}
            </span>
          )}
        </div>
      )}

      {view.defend && (
        <div className="race-attack enter" role="alert">
          <Swords size="1.1em" aria-hidden className="icon" />{' '}
          <b>
            {format(t.defendTitle, {
              name: view.defend.fromName,
              card: cardName(view.defend.card),
            })}
          </b>{' '}
          {CARD_ICON[view.defend.card]} <span>{t.defendNote}</span>
          <span className="secs">
            {Math.max(
              0,
              Math.min(
                view.rules?.defendSeconds ?? 10,
                Math.ceil((view.defend.endsAt - Date.now()) / 1000),
              ),
            )}
          </span>
        </div>
      )}

      {feed.length > 0 && (
        <ul className="race-feed" aria-live="polite">
          {feed.map((f) => (
            <li key={f.id} className={f.mine ? 'mine' : ''}>
              {feedLine(t, f, cardName)}
            </li>
          ))}
        </ul>
      )}

      {view.phase === 'racing' && (
        <section className={`race-hand${props.cardOpen ? ' small' : ''}`} aria-label={t.hand}>
          <div className="hand-title">
            {t.hand}
            {me?.ward && (
              <span className="ward-up">
                <Shield size="0.9em" aria-hidden className="icon" /> {t.ward}
              </span>
            )}
            {cooldown > 0 && <span className="cool">{format(t.cooldown, { n: cooldown })}</span>}
          </div>
          {view.hand.length === 0 && <div className="empty">{t.handEmpty}</div>}
          <div className="cards">
            {view.hand.map((c, i) => (
              <button
                type="button"
                key={c.id}
                onClick={() => slotAction.current(i + 1)}
                className={`race-card ${isSabotage(c.kind) ? 'sabotage' : 'boost'}${
                  isSabotage(c.kind) && cooldown > 0 ? ' cooling' : ''
                }`}
              >
                <span className="art" aria-hidden>
                  {CARD_ICON[c.kind]}
                </span>
                <b>{cardName(c.kind)}</b>
                <small>{lookup(t.cardHelp, c.kind)}</small>
                <kbd dir="ltr">Ctrl+Alt+{i + 1}</kbd>
              </button>
            ))}
          </div>
        </section>
      )}

      {pickCard && (
        <div
          className="race-picker enter"
          role="dialog"
          aria-label={format(t.pickTarget, { card: cardName(pickCard.kind) })}
        >
          <div className="title">
            {CARD_ICON[pickCard.kind]} {format(t.pickTarget, { card: cardName(pickCard.kind) })}
          </div>
          {rivals.map((r, i) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                play(pickCard.id, r.id);
                setPicking(undefined);
              }}
            >
              <kbd dir="ltr">Ctrl+Alt+{i + 1}</kbd> <span dir="auto">{r.name}</span>{' '}
              <small>
                {r.right}/{goal}
              </small>
            </button>
          ))}
          <button type="button" className="cancel" onClick={() => setPicking(undefined)}>
            {t.cancel}
          </button>
        </div>
      )}

      {showEnd && view.ended && (
        <div className="race-end-card enter" role="dialog" aria-label={t.ended}>
          <div className="winner">
            <Flag size="1em" aria-hidden className="icon" />{' '}
            {view.ended.winner === view.me
              ? t.youWon
              : view.ended.winnerName
                ? format(t.winner, { name: view.ended.winnerName })
                : t.draw}
          </div>
          <ol className="standings">
            {view.ended.standings.map((s, i) => (
              <li key={s.id} className={s.id === view.me ? 'me' : ''}>
                <span className="place">{i + 1}</span>
                <b dir="auto">{s.name}</b>
                <span>
                  {s.right} {t.right} · {s.cardsPlayed} {t.cardsPlayed} · {s.defended}{' '}
                  {t.defendedCount}
                </span>
              </li>
            ))}
          </ol>
          <div className="facts">
            <div>
              <h3>{t.learned}</h3>
              {view.ended.learned.length === 0 ? (
                <p className="none">{t.nothing}</p>
              ) : (
                <ul>
                  {view.ended.learned.slice(0, 6).map((p) => (
                    <li key={p} dir="auto">
                      ✓ {p}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3>{t.missed}</h3>
              {view.ended.missed.length === 0 ? (
                <p className="none">{t.nothing}</p>
              ) : (
                <ul>
                  {view.ended.missed.slice(0, 6).map((m) => (
                    <li key={m.prompt} dir="auto">
                      ↻ {m.prompt}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <button type="button" className="close" onClick={() => setEndClosed(true)}>
            {t.close} <kbd dir="ltr">Ctrl+Alt+1</kbd>
          </button>
        </div>
      )}
    </div>
  );
}

function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function feedLine(
  t: ReturnType<typeof messages>['race'],
  f: NonNullable<RaceOverlay['view']['feed']>[number],
  cardName: (kind: CardKind) => string,
): string {
  const vars = {
    from: f.fromName ?? '?',
    to: f.toName ?? '?',
    card: f.card ? cardName(f.card) : '',
  };
  const self = f.from !== undefined && f.from === f.to;
  switch (f.kind) {
    case 'played':
      return format(self || !f.to ? t.feed.played : t.feed.sent, vars);
    case 'applied':
      return format(self ? t.feed.appliedBoost : t.feed.applied, vars);
    case 'fallback':
      return format(self ? t.feed.fallbackBoost : t.feed.fallback, vars);
    default:
      return format(t.feed[f.kind], vars);
  }
}
