import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Silence, then a sentence spoken by Windows, then silence: a 16 kHz mono WAV. */
export function speakAfter(seconds: number, sentence: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'gl-demo-live-'));
  const spoken = join(dir, 'spoken.wav');
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-Command',
    [
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
      `$s.SetOutputToWaveFile('${spoken}', $f)`,
      `$s.Speak('${sentence.replace(/'/g, "''")}')`,
      '$s.Dispose()',
    ].join('; '),
  ]);
  const wav = readFileSync(spoken);
  const speech = wav.subarray(wav.indexOf('data') + 8);
  const pcm = Buffer.concat([
    Buffer.alloc(16_000 * 2 * seconds),
    speech,
    Buffer.alloc(16_000 * 2 * 3),
  ]);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16_000, 24);
  header.writeUInt32LE(32_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  const file = join(dir, 'answer.wav');
  writeFileSync(file, Buffer.concat([header, pcm]));
  return file;
}

