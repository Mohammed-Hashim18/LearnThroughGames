/**
 * What the overlay's badge says about the connected game (issue #13): during a play-test you see
 * at a glance whether the mod is connected. Several games at once are listed in order.
 */
export function connectedGames(games: readonly { gameName: string }[]): string | undefined {
  const names = [...new Set(games.map((g) => g.gameName.trim()).filter(Boolean))];
  return names.length ? names.join(', ') : undefined;
}
