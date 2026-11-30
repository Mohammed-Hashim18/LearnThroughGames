/**
 * A live conversation with a voice model. Two kinds exist: Gemini Live (one audio stream both
 * ways, see gemini-live.ts) and a chain (speech-to-text, a text model, local voices, see
 * chain.ts). The conductor talks to either through this interface.
 */

/** The model asks the app to do something (answer, hint, lesson done…). */
export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  id: string;
  name: string;
  response: Record<string, unknown>;
  /** For tools that run in the background: when the model should use the result. */
  scheduling?: 'INTERRUPT' | 'WHEN_IDLE' | 'SILENT';
}

export interface LinkEvents {
  /** The session is set up; text and audio can be sent. */
  onReady?(): void;
  /** Reply audio: 16-bit little-endian mono PCM, base64. */
  onAudio?(pcm16Base64: string, sampleRate: number): void;
  /** A chain link has no voice of its own: it asks the app to speak this text. */
  onSpeak?(text: string): void;
  /** Words the player said (pieces arrive while they talk). */
  onInputText?(text: string): void;
  /** Words the companion says (pieces). */
  onOutputText?(text: string): void;
  onToolCall?(call: ToolCall): void;
  /** The player talked over the companion: stop playing its audio now. */
  onInterrupted?(): void;
  /** The companion finished its turn. */
  onTurnComplete?(): void;
  /** A handle to go on with this conversation in a later session (Gemini Live). */
  onResumable?(handle: string): void;
  /** The session ended. `error` when it ended by a failure (shown to the player). */
  onClose?(reason: string, error: boolean): void;
}

export interface LiveLink {
  /** Microphone audio: 16 kHz 16-bit mono PCM, base64. */
  sendAudio(pcm16Base64: string): void;
  /** What happens in the game, as a short note; the model reacts to it. */
  sendText(text: string): void;
  sendToolResults(results: ToolResult[]): void;
  close(): void;
}

/** The smallest WebSocket the links need (the browser one, or `ws` in Node). */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
}
