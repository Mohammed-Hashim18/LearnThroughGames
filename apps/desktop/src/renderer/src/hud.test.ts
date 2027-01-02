import { describe, expect, it } from 'vitest';
import { connectedGames } from './hud.ts';

describe('connectedGames (overlay badge)', () => {
  it('names the connected game', () => {
    expect(connectedGames([{ gameName: 'Hollow Knight' }])).toBe('Hollow Knight');
  });
  it('lists several games once each', () => {
    expect(
      connectedGames([
        { gameName: 'Simulator' },
        { gameName: 'Terraria' },
        { gameName: 'Simulator' },
      ]),
    ).toBe('Simulator, Terraria');
  });
  it('is undefined when no game is connected (the badge shows a dash)', () => {
    expect(connectedGames([])).toBeUndefined();
    expect(connectedGames([{ gameName: '  ' }])).toBeUndefined();
  });
});
