// Copied from apps/desktop/src/renderer/src/Companion.tsx (keep the two in step).
/**
 * The companion (docs/COMPANION.md, issue #90): a small round friend who studies with the
 * player. PLACEHOLDER ART drawn in code: the final art (issue #89) replaces the drawing below;
 * the moods, costumes and animations stay. Purely decorative: it never takes clicks.
 */
export type Mood = 'idle' | 'happy' | 'sad' | 'talking' | 'thinking' | 'cheering';
export type Costume = 'general' | 'hollow-knight';
/** The entrance when a save loads: drop in, fall into darkness, come back in costume. */
export type Entrance = 'none' | 'drop' | 'dark' | 'reveal';

export function Companion(props: {
  mood: Mood;
  costume: Costume;
  entrance: Entrance;
  line?: string | undefined;
  /** A short title above the line ("Did you know?" when it tells a fact). */
  intro?: string | undefined;
  rtl: boolean;
}) {
  const { mood, costume, entrance } = props;
  return (
    <div
      className={`companion mood-${mood} entrance-${entrance}`}
      data-costume={costume}
      aria-hidden
    >
      {props.line && (
        <div
          className={`companion-bubble${props.intro ? ' with-intro' : ''}`}
          dir={props.rtl ? 'rtl' : 'ltr'}
        >
          {props.intro && <strong className="companion-intro">{props.intro}</strong>}
          {props.line}
        </div>
      )}
      <svg className="companion-body" viewBox="0 0 200 200" width="140" height="140">
        <title>companion</title>
        <ellipse className="companion-shadow" cx="100" cy="188" rx="46" ry="7" />
        {costume === 'hollow-knight' ? (
          <HollowKnightCostume mood={mood} />
        ) : (
          <General mood={mood} />
        )}
        {mood === 'cheering' && <Sparkles />}
        {entrance === 'reveal' && <InkSplash />}
      </svg>
    </div>
  );
}

/** The general look: a warm golden bean with a glowing idea light. */
function General({ mood }: { mood: Mood }) {
  return (
    <g className="companion-figure">
      {/* idea light on a little stalk */}
      <path
        d="M100 42 Q98 30 104 22"
        stroke="#3b2a1a"
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
      <circle
        className="companion-light"
        cx="106"
        cy="18"
        r="9"
        fill="#fff4c2"
        stroke="#3b2a1a"
        strokeWidth="4"
      />
      {/* body */}
      <path
        d="M100 40 C150 40 172 84 170 122 C168 160 138 176 100 176 C62 176 32 160 30 122 C28 84 50 40 100 40 Z"
        fill="#f4b942"
        stroke="#3b2a1a"
        strokeWidth="6"
      />
      <ellipse cx="100" cy="140" rx="44" ry="28" fill="#ffe3a1" />
      <ellipse cx="62" cy="124" rx="10" ry="6" fill="#f28c8c" opacity="0.7" />
      <ellipse cx="138" cy="124" rx="10" ry="6" fill="#f28c8c" opacity="0.7" />
      <Face mood={mood} eye="#1e2a4a" />
    </g>
  );
}

/** The Hollow Knight costume: ink body, a white horned mask, a pale soul light. Our own drawing. */
function HollowKnightCostume({ mood }: { mood: Mood }) {
  return (
    <g className="companion-figure">
      <circle className="companion-light soul" cx="100" cy="20" r="8" fill="#cfe3ff" />
      {/* ink body with a ragged cloak edge */}
      <path
        d="M100 44 C148 44 170 86 168 124 C167 150 160 166 150 176 L138 166 L126 178 L112 166 L100 180 L88 166 L74 178 L62 166 L50 176 C40 166 33 150 32 124 C30 86 52 44 100 44 Z"
        fill="#17181f"
        stroke="#0a0a0e"
        strokeWidth="5"
      />
      {/* white mask with two horns */}
      <path
        d="M58 96 C58 64 76 50 100 50 C124 50 142 64 142 96 C142 122 124 136 100 136 C76 136 58 122 58 96 Z"
        fill="#f2f2ee"
        stroke="#0a0a0e"
        strokeWidth="4"
      />
      <path
        d="M70 66 C62 46 60 30 66 14 C74 30 80 46 84 58 Z"
        fill="#f2f2ee"
        stroke="#0a0a0e"
        strokeWidth="4"
      />
      <path
        d="M130 66 C138 46 140 30 134 14 C126 30 120 46 116 58 Z"
        fill="#f2f2ee"
        stroke="#0a0a0e"
        strokeWidth="4"
      />
      <Face mood={mood} eye="#0a0a0e" hollow />
    </g>
  );
}

/** Eyes and mouth for each mood. `hollow`: big black eye holes (the mask), no mouth line. */
function Face({ mood, eye, hollow = false }: { mood: Mood; eye: string; hollow?: boolean }) {
  const y = hollow ? 96 : 100;
  const look = mood === 'thinking' ? 'translate(4 -6)' : undefined;
  const eyes =
    mood === 'happy' || mood === 'cheering' ? (
      <>
        <path
          d={`M66 ${y} Q78 ${y - 14} 90 ${y}`}
          stroke={eye}
          strokeWidth="7"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d={`M110 ${y} Q122 ${y - 14} 134 ${y}`}
          stroke={eye}
          strokeWidth="7"
          fill="none"
          strokeLinecap="round"
        />
      </>
    ) : (
      <g className="companion-eyes" transform={look}>
        <ellipse cx="78" cy={y} rx={hollow ? 13 : 11} ry={hollow ? 17 : 14} fill={eye} />
        <ellipse cx="122" cy={y} rx={hollow ? 13 : 11} ry={hollow ? 17 : 14} fill={eye} />
        {!hollow && (
          <>
            <circle cx="82" cy={y - 5} r="4" fill="#fff" />
            <circle cx="126" cy={y - 5} r="4" fill="#fff" />
          </>
        )}
        {mood === 'sad' && (
          <>
            <path
              d={`M64 ${y - 8} L92 ${y - 16}`}
              stroke={hollow ? '#f2f2ee' : '#f4b942'}
              strokeWidth="9"
            />
            <path
              d={`M136 ${y - 8} L108 ${y - 16}`}
              stroke={hollow ? '#f2f2ee' : '#f4b942'}
              strokeWidth="9"
            />
          </>
        )}
      </g>
    );
  const mouthY = hollow ? 122 : 126;
  const stroke = hollow ? '#0a0a0e' : '#3b2a1a';
  const mouth =
    mood === 'sad' ? (
      <path
        d={`M88 ${mouthY + 6} Q100 ${mouthY - 4} 112 ${mouthY + 6}`}
        stroke={stroke}
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
    ) : mood === 'thinking' ? (
      <circle cx="104" cy={mouthY + 2} r="4" fill={stroke} />
    ) : mood === 'talking' ? (
      <ellipse className="companion-talk" cx="100" cy={mouthY + 2} rx="9" ry="7" fill={stroke} />
    ) : mood === 'happy' || mood === 'cheering' ? (
      <path d={`M84 ${mouthY - 2} Q100 ${mouthY + 18} 116 ${mouthY - 2} Z`} fill={stroke} />
    ) : (
      <path
        d={`M90 ${mouthY} Q100 ${mouthY + 8} 110 ${mouthY}`}
        stroke={stroke}
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
    );
  return (
    <g>
      {eyes}
      {mouth}
    </g>
  );
}

function Sparkles() {
  return (
    <g className="companion-sparkles" fill="#fff4c2">
      <path d="M30 40 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4 Z" />
      <path d="M168 54 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3 Z" />
      <path d="M160 150 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 Z" />
    </g>
  );
}

function InkSplash() {
  return (
    <g className="companion-ink" fill="#0a0a0e">
      <circle cx="40" cy="150" r="10" />
      <circle cx="166" cy="140" r="8" />
      <circle cx="30" cy="100" r="6" />
      <circle cx="176" cy="92" r="6" />
      <circle cx="58" cy="182" r="7" />
      <circle cx="146" cy="184" r="7" />
    </g>
  );
}
