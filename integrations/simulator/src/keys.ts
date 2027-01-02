/**
 * The simulator's keys and the game events they send (standard names, see StandardEvents in
 * packages/protocol). The hello announces exactly these events.
 */
export const KEY_EVENTS: Record<string, { name: string; data?: Record<string, unknown> }> = {
  d: { name: 'player.died' },
  b: { name: 'player.rested' },
  s: { name: 'boss.started', data: { enemy: 'Simulated Boss' } },
  e: { name: 'boss.ended', data: { enemy: 'Simulated Boss' } },
};

/** The event names to announce in the hello. */
export const SIM_EVENTS = [...new Set(Object.values(KEY_EVENTS).map((e) => e.name))];

/** The help line printed at the start. */
export const SIM_HELP = 'simulator: d = die, b = bench, s = boss starts, e = boss ends, q = quit';
