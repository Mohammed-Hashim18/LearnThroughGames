import { format, LOCALES } from '@game-learning/locales';
import { Copy, Flag, Globe, LogOut, Play, Trophy, Users, Wifi } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { HomeAction, RaceHome } from '../../shared/home-bridge.ts';

type Lang = 'ar' | 'en';
const lookup = (table: object, key: string): string | undefined =>
  (table as Record<string, string>)[key];

/** "Race with friends" in the main window: host, join, the lobby, the race and its end. */
export function RaceSection(props: {
  race: RaceHome;
  lang: Lang;
  act: (action: HomeAction, value?: string) => void;
}) {
  const { race, lang, act } = props;
  const t = LOCALES[lang].race;
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [link, setLink] = useState(race.pendingLink ?? '');
  useEffect(() => {
    if (race.pendingLink) setLink(race.pendingLink);
  }, [race.pendingLink]);

  const session = race.session;
  const view = session?.view;
  const errorText = race.error
    ? race.error === 'no-relay'
      ? t.noRelay
      : race.error === 'relay-down'
        ? t.relayDown
        : race.error === 'not-allowed'
          ? t.notAllowed
          : (lookup(t.errors, race.error) ?? format(t.errors.generic, { message: race.error }))
    : view?.error
      ? (lookup(t.errors, view.error.code) ??
        format(t.errors.generic, { message: view.error.message }))
      : undefined;
  const offerLan = race.error === 'no-relay' || race.error === 'relay-down';

  return (
    <section className="race" aria-labelledby="race-title">
      <h2 id="race-title">
        <Trophy size="1em" aria-hidden className="icon" /> {t.title}
      </h2>
      {errorText && (
        <div className="race-error" role="alert">
          <span>{errorText}</span>
          {offerLan && (
            <button type="button" className="primary" onClick={() => act('raceHostLan')}>
              <Wifi size="1em" aria-hidden className="icon" /> {t.hostOnLanInstead}
            </button>
          )}
        </div>
      )}
      {!race.allowed && !session && <p className="note">{t.notAllowed}</p>}

      {race.allowed && !session && (
        <>
          <p className="note">{t.intro}</p>
          <div className="race-host">
            <button type="button" className="primary" onClick={() => act('raceHostLan')}>
              <Wifi size="1.2em" aria-hidden className="icon" /> {t.hostLan}
              <small>{t.hostLanNote}</small>
            </button>
            <button type="button" onClick={() => act('raceHostOnline')}>
              <Globe size="1.2em" aria-hidden className="icon" /> {t.hostOnline}
              <small>{race.relay ? t.hostOnlineNote : t.noRelay}</small>
            </button>
          </div>
          <form
            className="race-join"
            onSubmit={(e) => {
              e.preventDefault();
              act('raceJoin', JSON.stringify({ code, address, link }));
            }}
          >
            <h3>
              <Users size="1em" aria-hidden className="icon" /> {t.join}
            </h3>
            <label>
              <span>{t.code}</span>
              <input
                dir="ltr"
                value={code}
                maxLength={8}
                autoComplete="off"
                spellCheck={false}
                placeholder="ACD4FG"
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </label>
            <label>
              <span>{t.address}</span>
              <input
                dir="ltr"
                value={address}
                maxLength={60}
                placeholder="192.168.1.20"
                onChange={(e) => setAddress(e.target.value)}
              />
            </label>
            <label className="wide">
              <span>{t.link}</span>
              <input
                dir="ltr"
                value={link}
                maxLength={200}
                placeholder="glrace://192.168.1.20:47476/ACD4FG"
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            <button type="submit" className="primary" disabled={!link.trim() && !code.trim()}>
              {t.joinButton}
            </button>
          </form>
          <p className="note">
            {t.name}: <b dir="auto">{race.name}</b>
          </p>
        </>
      )}

      {session && view && (
        <div className="race-room">
          {view.status !== 'connected' && view.status !== 'closed' && (
            <p className="note" aria-live="polite">
              {view.status === 'reconnecting' ? t.reconnecting : t.connecting}
            </p>
          )}
          {view.phase === 'lobby' &&
            (session.info.mode === 'lan' || session.info.mode === 'online') && (
              <Share info={session.info} t={t} act={act} />
            )}
          <h3>{view.phase === 'lobby' ? t.lobby : view.phase === 'racing' ? t.racing : t.ended}</h3>
          {view.phase === 'ended' && view.ended && (
            <p className="race-winner" aria-live="polite">
              <Flag size="1em" aria-hidden className="icon" />{' '}
              {view.ended.winner === view.me
                ? t.youWon
                : view.ended.winnerName
                  ? format(t.winner, { name: view.ended.winnerName })
                  : t.draw}
            </p>
          )}
          <ul className="race-players" aria-label={t.players}>
            {view.players.map((p) => {
              const goal = view.rules?.goal ?? 20;
              return (
                <li key={p.id} className={p.connected ? '' : 'offline'}>
                  <span className="who">
                    <b dir="auto">{p.name}</b>
                    {p.id === view.me && <span className="tag">{t.you}</span>}
                    {p.host && <span className="tag">{t.host}</span>}
                    {!p.connected && <span className="tag">{t.offline}</span>}
                  </span>
                  {view.phase === 'lobby' ? (
                    <span className={`ready ${p.ready || p.host ? 'yes' : ''}`}>
                      {p.ready || p.host ? `✓ ${t.ready}` : t.notReady}
                    </span>
                  ) : (
                    <span className="score">
                      <meter
                        min={0}
                        max={goal}
                        value={p.right}
                        aria-label={`${p.name} ${p.right}/${goal}`}
                      />
                      {p.right}/{goal}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {view.rules && view.phase === 'lobby' && (
            <div className="race-rules">
              <h4>{t.rules}</h4>
              <ul>
                <li>{format(t.rule.goal, { n: view.rules.goal })}</li>
                <li>
                  {view.rules.timeLimitMinutes > 0
                    ? format(t.rule.time, { n: view.rules.timeLimitMinutes })
                    : t.rule.noTime}
                </li>
                <li>{format(t.rule.hand, { n: view.rules.handSize })}</li>
                <li>
                  {view.rules.cards.some(
                    (c) => c === 'darkness' || c === 'soul-drain' || c === 'heavy-feet',
                  )
                    ? t.rule.sabotages
                    : t.rule.boostsOnly}
                </li>
                <li>
                  {view.rules.defendEnabled
                    ? format(t.rule.defend, { n: view.rules.defendSeconds })
                    : t.rule.noDefend}
                </li>
                {view.rules.catchUp && <li>{t.rule.catchUp}</li>}
                {(view.rules.askEverySeconds ?? 45) > 0 && (
                  <li>{format(t.rule.every, { n: view.rules.askEverySeconds ?? 45 })}</li>
                )}
              </ul>
            </div>
          )}
          {view.phase === 'ended' && view.ended && <EndLists ended={view.ended} t={t} />}
          <LobbyButtons race={race} t={t} act={act} />
        </div>
      )}
    </section>
  );
}

function Share(props: {
  info: NonNullable<RaceHome['session']>['info'];
  t: (typeof LOCALES)['en']['race'];
  act: (action: HomeAction, value?: string) => void;
}) {
  const { info, t, act } = props;
  const [copied, setCopied] = useState('');
  const copy = (text: string) => {
    act('raceCopy', text);
    setCopied(text);
  };
  const copyButton = (text: string, label: string) => (
    <button
      type="button"
      className="copy"
      aria-label={`${t.copy}: ${label}`}
      onClick={() => copy(text)}
    >
      <Copy size="1em" aria-hidden className="icon" /> {copied === text ? t.copied : t.copy}
    </button>
  );
  return (
    <div className="race-share">
      <div className="code-row">
        <span>{t.shareCode}</span>
        <b className="code" dir="ltr">
          {info.code}
        </b>
        {copyButton(info.code, t.shareCode)}
      </div>
      {info.mode === 'lan' && (
        <>
          <div className="addresses">
            <span>{t.shareAddress}</span>
            {(info.addresses ?? []).length === 0 && <span className="note">{t.noAddress}</span>}
            <ul>
              {(info.addresses ?? []).map((a) => (
                <li key={a.address}>
                  <code dir="ltr">
                    {a.address}:{info.port}
                  </code>
                  {a.vpn && <span className="tag">{t.vpn}</span>}
                  {copyButton(`${a.address}:${info.port}`, a.address)}
                </li>
              ))}
            </ul>
          </div>
          {info.link && (
            <div className="code-row">
              <span>{t.shareLink}</span>
              <code dir="ltr">{info.link}</code>
              {copyButton(info.link, t.shareLink)}
            </div>
          )}
          <p className="note">{t.firewall}</p>
        </>
      )}
    </div>
  );
}

function EndLists(props: {
  ended: NonNullable<NonNullable<RaceHome['session']>['view']['ended']>;
  t: (typeof LOCALES)['en']['race'];
}) {
  const { ended, t } = props;
  return (
    <div className="race-end">
      <h4>{t.standings}</h4>
      <ol>
        {ended.standings.map((s) => (
          <li key={s.id}>
            <b dir="auto">{s.name}</b> · {s.right} {t.right} · {s.answered} {t.answered} ·{' '}
            {s.cardsPlayed} {t.cardsPlayed} · {s.defended} {t.defendedCount}
          </li>
        ))}
      </ol>
      <div className="facts">
        <div>
          <h4>{t.learned}</h4>
          {ended.learned.length === 0 ? (
            <p className="note">{t.nothing}</p>
          ) : (
            <ul>
              {ended.learned.map((p) => (
                <li key={p} dir="auto">
                  {p}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>{t.missed}</h4>
          {ended.missed.length === 0 ? (
            <p className="note">{t.nothing}</p>
          ) : (
            <ul>
              {ended.missed.map((m) => (
                <li key={m.prompt} dir="auto">
                  {m.prompt}
                  {m.explanation && <small> · {m.explanation}</small>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function LobbyButtons(props: {
  race: RaceHome;
  t: (typeof LOCALES)['en']['race'];
  act: (action: HomeAction, value?: string) => void;
}) {
  const { race, t, act } = props;
  const view = race.session?.view;
  if (!view) return null;
  const me = view.players.find((p) => p.id === view.me);
  const others = view.players.filter((p) => p.id !== view.me && p.connected);
  const everyoneReady = others.length > 0 && others.every((p) => p.ready);
  const waitingText =
    others.length === 0 ? t.needTwo : view.host ? (everyoneReady ? '' : t.waitReady) : t.waitHost;
  return (
    <div className="race-buttons">
      {view.phase !== 'racing' && !view.host && me && (
        <button
          type="button"
          className={me.ready ? '' : 'primary'}
          aria-pressed={me.ready}
          onClick={() => act('raceReady', me.ready ? '0' : '1')}
        >
          {me.ready ? t.notReadyButton : view.phase === 'ended' ? t.again : t.imReady}
        </button>
      )}
      {view.phase !== 'racing' && view.host && (
        <button
          type="button"
          className="primary"
          disabled={!everyoneReady}
          onClick={() => act('raceStart')}
        >
          <Play size="1em" aria-hidden className="icon" />{' '}
          {view.phase === 'ended' ? t.again : t.start}
        </button>
      )}
      {view.phase !== 'racing' && waitingText && (
        <span className="note" aria-live="polite">
          {waitingText}
        </span>
      )}
      <button type="button" className="leave" onClick={() => act('raceLeave')}>
        <LogOut size="1em" aria-hidden className="icon" /> {t.leave}
      </button>
    </div>
  );
}
