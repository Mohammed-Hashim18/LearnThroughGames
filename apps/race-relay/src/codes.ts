import { RACE_CODE_ALPHABET, RACE_CODE_LENGTH } from '@game-learning/protocol/race';

/**
 * A fresh room code: 6 characters from the alphabet without look-alikes. Uses rejection sampling
 * so every character is equally likely.
 */
export function newRoomCode(
  random: (bytes: Uint8Array) => void = (b) => crypto.getRandomValues(b),
): string {
  const n = RACE_CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  let code = '';
  const bytes = new Uint8Array(16);
  while (code.length < RACE_CODE_LENGTH) {
    random(bytes);
    for (const byte of bytes) {
      if (byte >= limit) continue;
      code += RACE_CODE_ALPHABET[byte % n];
      if (code.length === RACE_CODE_LENGTH) break;
    }
  }
  return code;
}
