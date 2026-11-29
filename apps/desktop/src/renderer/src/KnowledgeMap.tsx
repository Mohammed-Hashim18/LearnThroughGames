import type { MapArea, MapRoom, RoomState } from '@game-learning/core';
import { format, LOCALES } from '@game-learning/locales';
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { MapBridge, MapStatus } from '../../shared/map-bridge.ts';

declare global {
  interface Window {
    gameLearningMap: MapBridge;
  }
}

const api = window.gameLearningMap;

/** Player-facing text, from @game-learning/locales. */
const TEXT = { ar: LOCALES.ar.map, en: LOCALES.en.map };

/** Area colours, like the regions of a game map (moss, lake, sand, dusk, ember, sea). */
const TINTS = ['#5f8f6c', '#5d7fa3', '#a9824e', '#8a6c9e', '#a5635c', '#4f8f8c'];

/** Space around the map inside the drawing, in map units. */
const MARGIN = 24;

/**
 * The knowledge map: the pack drawn like a Hollow Knight map on parchment. The layout and the
 * room states come from core (buildKnowledgeMap); this only draws them.
 */
export function KnowledgeMapApp() {
  const [status, setStatus] = useState<MapStatus>();
  const [roomId, setRoomId] = useState<string>();
  const [areaId, setAreaId] = useState<string>();
  const practiseButton = useRef<HTMLButtonElement>(null);
  const rooms = useRef(new Map<string, SVGGElement>());
  const focusPractise = useRef(false);

  useEffect(() => {
    const load = () => void api.status().then(setStatus);
    load();
    // Progress changes while playing: the main process sends a fresh map after each answer, and
    // it is read again when the window comes back.
    window.addEventListener('focus', load);
    const off = api.onChanged(setStatus);
    return () => {
      window.removeEventListener('focus', load);
      off();
    };
  }, []);

  useEffect(() => {
    if (status?.practising && !areaId) setAreaId(status.practising.areaId);
  }, [status, areaId]);

  useEffect(() => {
    if (focusPractise.current && areaId) {
      focusPractise.current = false;
      practiseButton.current?.focus();
    }
  }, [areaId]);

  const allRooms = status?.map.areas.flatMap((a) => a.rooms) ?? [];

  /** Arrow keys move to the nearest room in that direction (on screen). */
  const move = useCallback(
    (from: MapRoom, key: string) => {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
        key
      ];
      if (!dir) return false;
      const [dx, dy] = dir as [number, number];
      const cx = (r: MapRoom) => r.x + r.w / 2;
      const cy = (r: MapRoom) => r.y + r.h / 2;
      let best: MapRoom | undefined;
      let bestScore = Number.POSITIVE_INFINITY;
      for (const r of allRooms) {
        if (r.id === from.id) continue;
        const ax = cx(r) - cx(from);
        const ay = cy(r) - cy(from);
        const along = ax * dx + ay * dy;
        if (along <= 1) continue;
        const across = Math.abs(ax * dy) + Math.abs(ay * dx);
        const score = along + 2.5 * across;
        if (score < bestScore) {
          bestScore = score;
          best = r;
        }
      }
      if (best) rooms.current.get(best.id)?.focus();
      return true;
    },
    [allRooms],
  );

  if (!status) return null;
  const lang = status.language.startsWith('ar') ? 'ar' : 'en';
  const t = TEXT[lang];
  const { map } = status;
  const room = allRooms.find((r) => r.id === roomId);
  const area = map.areas.find((a) => a.id === areaId);
  const practising = status.practising;
  const dates = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const when = (iso: string | undefined, future = false) => {
    if (!iso) return t.never;
    if (future && iso <= status.now) return t.dueNow;
    return dates.format(new Date(iso));
  };
  const areaLabel = (a: MapArea) =>
    format(t.areaLabel, { area: a.title, percent: a.percent, count: a.rooms.length });
  const roomLabel = (r: MapRoom) =>
    r.state === 'fog' ? `${t.state.fog}.` : `${r.statement} ${t.state[r.state]}.`;
  const choose = (id: string, fromKeyboard: boolean) => {
    focusPractise.current = fromKeyboard;
    setAreaId(id);
  };
  const onRoomKey = (r: MapRoom) => (e: KeyboardEvent) => {
    if (move(r, e.key)) e.preventDefault();
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(r.areaId, true);
    }
  };

  const classes = [
    'knowledge-map',
    status.highContrast ? 'high-contrast' : '',
    status.reduceMotion ? '' : 'motion',
  ].join(' ');
  const width = map.width + 2 * MARGIN;
  // Room under the map for the compass rose.
  const height = map.height + 2 * MARGIN + 34;
  const rough = status.highContrast ? undefined : 'url(#ink)';

  return (
    <main dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className={classes}>
      <header>
        <div>
          <h1>{t.title}</h1>
          <p className="pack" dir="auto">
            {status.title}
          </p>
        </div>
        <div className="overall">
          <span>
            {format(t.overall, { mastered: map.totals.mastered, rooms: map.totals.rooms })}
          </span>
          <span className="meter" aria-hidden>
            <span style={{ inlineSize: `${map.totals.percent}%` }} />
          </span>
        </div>
      </header>

      {practising && (
        <div className="practising" role="status">
          <span>{format(t.practising, { area: practising.title })}</span>
          <button type="button" onClick={() => void api.stop().then(setStatus)}>
            {t.stop}
          </button>
        </div>
      )}

      <div className="layout">
        <section className="parchment" aria-label={t.title}>
          {map.areas.length === 0 ? (
            <p className="empty">{t.empty}</p>
          ) : (
            <svg viewBox={`0 0 ${width} ${height}`}>
              <title>{t.title}</title>
              <defs>
                <filter id="ink" x="-5%" y="-5%" width="110%" height="110%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" />
                  <feDisplacementMap in="SourceGraphic" scale="3.2" />
                </filter>
                <filter id="smoke" x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="5" />
                </filter>
                <filter id="paper" x="0" y="0" width="100%" height="100%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="3" />
                  <feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.25  0 0 0 0 0.12  0 0 0 0.11 0" />
                </filter>
                <pattern
                  id="hatch"
                  width="5"
                  height="5"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(40)"
                >
                  <line x1="0" y1="0" x2="0" y2="5" className="hatch-line" />
                </pattern>
                {allRooms.map((r) => (
                  <clipPath key={r.id} id={`fill-${r.id}`}>
                    <rect x={r.x} y={r.y + r.h * (1 - r.fill)} width={r.w} height={r.h * r.fill} />
                  </clipPath>
                ))}
              </defs>
              {!status.highContrast && (
                <rect className="grain" width={width} height={height} filter="url(#paper)" />
              )}

              <g transform={`translate(${MARGIN} ${MARGIN})`}>
                {/* Area shapes */}
                {map.areas.map((a, i) => (
                  // Clicking an area is a mouse shortcut; its banner is the keyboard way.
                  <rect
                    key={a.id}
                    aria-hidden
                    className={`area-shape ${a.explored ? '' : 'unexplored'} ${a.id === areaId ? 'selected' : ''}`}
                    style={{ '--tint': TINTS[i % TINTS.length] } as React.CSSProperties}
                    x={a.x}
                    y={a.y}
                    width={a.w}
                    height={a.h}
                    rx={10}
                    filter={rough}
                    onClick={() => choose(a.id, false)}
                  />
                ))}

                {/* Corridors */}
                <g aria-hidden filter={rough}>
                  {map.corridors.map((c) => {
                    const points = c.points.map((p) => p.join(',')).join(' ');
                    const [mx, my] = midpoint(c.points);
                    return (
                      <g
                        key={`${c.from}-${c.to}`}
                        className={`corridor ${c.open ? 'open' : 'closed'} ${c.gate ? 'gate' : ''}`}
                      >
                        <polyline className="wall" points={points} />
                        <polyline className="floor" points={points} />
                        {c.gate && c.open && (
                          <rect
                            className="gate-mark"
                            x={mx - 5}
                            y={my - 5}
                            width={10}
                            height={10}
                          />
                        )}
                      </g>
                    );
                  })}
                </g>

                {/* Rooms, area by area (this is also the Tab order) */}
                {map.areas.map((a, i) => (
                  // biome-ignore lint/a11y/useSemanticElements: SVG has no <fieldset>
                  // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: a group of rooms
                  <g
                    key={a.id}
                    role="group"
                    aria-label={areaLabel(a)}
                    style={{ '--tint': TINTS[i % TINTS.length] } as React.CSSProperties}
                  >
                    <Banner
                      area={a}
                      label={areaLabel(a)}
                      unexplored={t.unexplored}
                      selected={a.id === areaId}
                      rtl={lang === 'ar'}
                      onChoose={(keyboard) => choose(a.id, keyboard)}
                    />
                    {a.rooms.map((r) => (
                      // biome-ignore lint/a11y/useSemanticElements: an SVG room cannot be a <button>
                      <g
                        key={r.id}
                        ref={(el) => {
                          if (el) rooms.current.set(r.id, el);
                          else rooms.current.delete(r.id);
                        }}
                        className={`room ${r.state} ${r.id === roomId ? 'current' : ''}`}
                        role="button"
                        tabIndex={0}
                        aria-label={roomLabel(r)}
                        onFocus={() => setRoomId(r.id)}
                        onMouseEnter={() => setRoomId(r.id)}
                        onClick={() => choose(r.areaId, false)}
                        onKeyDown={onRoomKey(r)}
                      >
                        <RoomShape room={r} rough={rough} />
                      </g>
                    ))}
                  </g>
                ))}
              </g>
              <Compass x={width - 34} y={height - 26} />
            </svg>
          )}
        </section>

        <aside className="panel">
          <div className="detail" aria-live="polite">
            {room ? (
              <RoomDetail
                room={room}
                areaTitle={map.areas.find((a) => a.id === room.areaId)?.title ?? ''}
                t={t}
                when={when}
              />
            ) : (
              <p className="intro">{t.intro}</p>
            )}
          </div>

          {area && (
            <div className="area-detail">
              <h2 dir="auto">{area.title}</h2>
              <p>
                {format(t.percent, { percent: area.percent })} ·{' '}
                {format(t.rooms, { count: area.rooms.length })}
              </p>
              <span className="meter" aria-hidden>
                <span style={{ inlineSize: `${area.percent}%` }} />
              </span>
              {practising?.areaId === area.id ? (
                <button
                  type="button"
                  ref={practiseButton}
                  onClick={() => void api.stop().then(setStatus)}
                >
                  {t.stop}
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  ref={practiseButton}
                  onClick={() => void api.practise(area.id).then(setStatus)}
                >
                  {t.practise}
                </button>
              )}
            </div>
          )}

          <ul className="legend">
            {(['fog', 'weak', 'learning', 'mastered'] as RoomState[]).map((state) => (
              <li key={state}>
                <svg viewBox="0 0 44 30" aria-hidden>
                  <g className={`room ${state}`}>
                    <RoomShape
                      room={{
                        id: `legend-${state}`,
                        areaId: '',
                        statement: '',
                        state,
                        fill: { fog: 0, weak: 0.15, learning: 0.5, mastered: 1 }[state],
                        asked: 0,
                        right: 0,
                        wrong: 0,
                        x: 4,
                        y: 4,
                        w: 36,
                        h: 22,
                      }}
                      rough={undefined}
                      legend
                    />
                  </g>
                </svg>
                {t.state[state]}
              </li>
            ))}
          </ul>
          <p className="keys">{t.keys}</p>
        </aside>
      </div>
    </main>
  );
}

type MapText = (typeof TEXT)['en'];

function RoomDetail({
  room,
  areaTitle,
  t,
  when,
}: {
  room: MapRoom;
  areaTitle: string;
  t: MapText;
  when: (iso: string | undefined, future?: boolean) => string;
}) {
  return (
    <>
      <p className={`chip ${room.state}`}>{t.state[room.state]}</p>
      <p className="fact" dir="auto">
        {room.state === 'fog' ? t.fogRoom : room.statement}
      </p>
      <p className="where" dir="auto">
        {areaTitle}
      </p>
      {room.state !== 'fog' && (
        <dl>
          <dt>{t.lastSeen}</dt>
          <dd>{when(room.lastSeen)}</dd>
          <dt>{t.nextReview}</dt>
          <dd>{when(room.nextReview, true)}</dd>
          <dt>{t.right}</dt>
          <dd className="right">{room.right}</dd>
          <dt>{t.wrong}</dt>
          <dd className="wrong">{room.wrong}</dd>
        </dl>
      )}
    </>
  );
}

/** One room: fog, a dim outline, partly filled, or full with a bench. */
function RoomShape({
  room: r,
  rough,
  legend = false,
}: {
  room: MapRoom;
  rough: string | undefined;
  legend?: boolean;
}) {
  if (r.state === 'fog') {
    return (
      <>
        <rect className="hit" x={r.x} y={r.y} width={r.w} height={r.h} />
        <ellipse
          className="fog-cloud"
          cx={r.x + r.w / 2}
          cy={r.y + r.h / 2}
          rx={r.w * 0.54}
          ry={r.h * 0.6}
          filter={legend ? undefined : 'url(#smoke)'}
        />
        <rect
          className="focus-ring"
          x={r.x - 4}
          y={r.y - 4}
          width={r.w + 8}
          height={r.h + 8}
          rx={6}
        />
      </>
    );
  }
  const bench = r.state === 'mastered';
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  return (
    <>
      <rect className="body" x={r.x} y={r.y} width={r.w} height={r.h} rx={3} />
      {r.state === 'learning' && (
        <rect
          className="fill"
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          clipPath={legend ? undefined : `url(#fill-${r.id})`}
          {...(legend ? { y: r.y + r.h / 2, height: r.h / 2 } : {})}
        />
      )}
      <rect className="outline" x={r.x} y={r.y} width={r.w} height={r.h} rx={3} filter={rough} />
      {bench && (
        <path
          className="bench"
          d={`M${cx - 7} ${cy + 1}h14 M${cx - 6} ${cy + 1}v5 M${cx + 6} ${cy + 1}v5 M${cx - 6} ${cy - 5}v6 M${cx + 6} ${cy - 5}v6 M${cx - 7} ${cy - 3}h14`}
        />
      )}
      <rect
        className="focus-ring"
        x={r.x - 4}
        y={r.y - 4}
        width={r.w + 8}
        height={r.h + 8}
        rx={6}
      />
    </>
  );
}

/** The area's name on a small scroll, with how much of it is mastered. */
function Banner({
  area,
  label,
  unexplored,
  selected,
  rtl,
  onChoose,
}: {
  area: MapArea;
  label: string;
  unexplored: string;
  selected: boolean;
  rtl: boolean;
  onChoose: (keyboard: boolean) => void;
}) {
  const maxChars = Math.max(8, Math.floor((area.w - 60) / 8.6));
  const title = area.title.length > maxChars ? `${area.title.slice(0, maxChars - 1)}…` : area.title;
  const sub = area.explored ? `${area.percent}%` : unexplored;
  const cx = area.x + area.w / 2;
  const width = Math.min(area.w - 16, Math.max(130, title.length * 8.6 + 64));
  return (
    // biome-ignore lint/a11y/useSemanticElements: an SVG banner cannot be a <button>
    <g
      className={`banner ${selected ? 'selected' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      onClick={() => onChoose(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onChoose(true);
        }
      }}
    >
      <title>{area.title}</title>
      <rect className="scroll" x={cx - width / 2} y={area.y + 4} width={width} height={27} rx={4} />
      <text
        x={cx}
        y={area.y + 22.5}
        textAnchor="middle"
        direction={rtl ? 'rtl' : 'ltr'}
        className="banner-title"
      >
        <tspan>{title}</tspan>
        <tspan className="banner-sub" dx={rtl ? -8 : 8}>
          {sub}
        </tspan>
      </text>
      <rect
        className="focus-ring"
        x={cx - width / 2 - 4}
        y={area.y + 2}
        width={width + 8}
        height={35}
        rx={6}
      />
    </g>
  );
}

/** A small compass rose in the corner, for the look. */
function Compass({ x, y }: { x: number; y: number }) {
  return (
    <g className="compass" transform={`translate(${x} ${y})`} aria-hidden>
      <circle r="18" />
      <path d="M0 -24 L5 0 L0 24 L-5 0 Z" />
      <path d="M-24 0 L0 -4 L24 0 L0 4 Z" className="minor" />
    </g>
  );
}

function midpoint(points: [number, number][]): [number, number] {
  const a = points[1] ?? points[0] ?? [0, 0];
  const b = points[2] ?? a;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
