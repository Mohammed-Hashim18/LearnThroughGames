import { describe, expect, it } from 'vitest';
import { relaunchArgs } from './relaunch.ts';

describe('relaunchArgs', () => {
  it('never restarts with the pack file the app was opened with', () => {
    const argv = ['app.exe', '--flag', 'C:UsersmeDesktopAnimals.GLPACK'];
    expect(relaunchArgs(argv, false)).toEqual(['--flag']);
  });

  it('adds --background only when asked, once', () => {
    expect(relaunchArgs(['app.exe', '--background'], false)).toEqual([]);
    expect(relaunchArgs(['app.exe', '--background'], true)).toEqual(['--background']);
  });
});
