/**
 * Small safety rules for the main process, kept apart so they can be unit-tested.
 */

/**
 * Settings a game's own menu may change (Hollow Knight's Options → Mods, Terraria's Mod
 * Configuration): the study settings. Not what needs the player's consent or opens the PC to
 * others (live voice and its agreement, streamer mode, races, hotkeys, voice answers on this
 * PC), and not the pack or the app's language. Any program on this PC can read the hub's token,
 * so a "game" must not be able to switch the microphone on.
 */
export function gameMayChange(key: string): boolean {
  if (key === 'liveVoiceDuck') return true; // the game's own sound while the companion talks
  if (/^(liveVoice|streamer|race|joinRaces)/.test(key)) return false;
  return ![
    'packDir',
    'games',
    'uiLanguage',
    'askHotkey',
    'askOwnAi',
    'voiceHotkey',
    'voiceAnswers',
    'voiceModel',
    'dailyReminder',
  ].includes(key);
}

/**
 * Pages may never navigate away by themselves (a link, a script): only to the same page (another
 * #view of it). The app itself still loads what it wants (loadURL/loadFile do not ask).
 */
export function navigationAllowed(from: string, to: string): boolean {
  try {
    const a = new URL(from);
    const b = new URL(to);
    return a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname;
  } catch {
    return false;
  }
}
