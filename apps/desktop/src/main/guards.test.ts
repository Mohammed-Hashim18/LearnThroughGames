import { describe, expect, it } from 'vitest';
import { gameMayChange, navigationAllowed } from './guards.ts';

describe('gameMayChange', () => {
  it('lets the game menus change study settings', () => {
    for (const key of [
      'askOnDeath',
      'hints',
      'preset',
      'dailyGoal',
      'companionPlace',
      'liveVoiceDuck',
    ]) {
      expect(gameMayChange(key), key).toBe(true);
    }
  });

  it('never what needs consent or opens the PC: live voice, streamer, races, hotkeys, the pack', () => {
    for (const key of [
      'liveVoice',
      'liveVoiceAgreed',
      'liveVoiceListen',
      'liveVoiceServer',
      'streamerMode',
      'raceLanAllowAny',
      'raceRelayUrl',
      'joinRacesAllowed',
      'voiceAnswers',
      'voiceHotkey',
      'packDir',
      'games',
    ]) {
      expect(gameMayChange(key), key).toBe(false);
    }
  });
});

describe('navigationAllowed', () => {
  it('only the same page (another #view), never elsewhere', () => {
    const page = 'file:///C:/app/out/renderer/make-pack.html#';
    expect(navigationAllowed(page, 'file:///C:/app/out/renderer/make-pack.html#translate')).toBe(
      true,
    );
    expect(navigationAllowed(page, 'https://example.com/')).toBe(false);
    expect(navigationAllowed(page, 'file:///C:/Windows/system32/')).toBe(false);
    expect(
      navigationAllowed('http://localhost:5173/home.html', 'http://localhost:5173/home.html'),
    ).toBe(true);
    expect(navigationAllowed(page, 'not a url')).toBe(false);
  });
});
