import { randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import {
  normalizeRaceCode,
  RACE_CODE_ALPHABET,
  RACE_CODE_LENGTH,
  RaceCode,
} from '@game-learning/protocol/race';
import { isPrivate } from '../phone-gateway.ts';

/** The default port of a race room hosted on this network (setting raceLanPort). */
export const RACE_LAN_PORT = 47476;

/** 100.64.0.0/10: the shared address range VPNs like Tailscale use for their devices. */
export function isVpnRange(address: string | undefined): boolean {
  if (!address) return false;
  const m = /^100\.(\d+)\./.exec(address.replace(/^::ffff:/, ''));
  return m !== null && Number(m[1]) >= 64 && Number(m[1]) <= 127;
}

/** Who may join a race hosted here: home networks, this PC, and VPN addresses (100.64/10). */
export function raceAddressAllowed(address: string | undefined, allowAny = false): boolean {
  if (!address) return false;
  return allowAny || isPrivate(address) || isVpnRange(address);
}

/** Addresses of this PC that friends can use to join (home network first, then VPN). */
export function raceAddresses(): { address: string; vpn: boolean }[] {
  const found: { address: string; vpn: boolean }[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (isVpnRange(net.address)) found.push({ address: net.address, vpn: true });
      else if (isPrivate(net.address)) found.push({ address: net.address, vpn: false });
    }
  }
  return found.sort((a, b) => Number(a.vpn) - Number(b.vpn));
}

/** A new room code from a secure random source. */
export function secureRoomCode(): string {
  let code = '';
  for (let i = 0; i < RACE_CODE_LENGTH; i++)
    code += RACE_CODE_ALPHABET[randomInt(RACE_CODE_ALPHABET.length)];
  return code;
}

/** The join link for a room on this network: glrace://<host>:<port>/<CODE>. */
export function raceLink(host: string, port: number, code: string): string {
  return `glrace://${host}:${port}/${code}`;
}

/** The WebSocket address of a room. */
export function roomSocketUrl(base: string, code: string): string {
  return `${base.replace(/\/+$/, '')}/rooms/${code}`;
}

export type JoinTarget = { url: string; code: string; lan: boolean };

/**
 * What the player typed to join: a glrace:// link, a ws(s):// room address, or a code with the
 * host's address ("192.168.1.20", "192.168.1.20:47476"). A code alone uses the online relay.
 * Returns an error key when it cannot be used.
 */
export function joinTarget(
  input: { code?: string; address?: string; link?: string },
  relayUrl = '',
): JoinTarget | { error: 'bad-link' | 'bad-code' | 'no-relay' | 'bad-address' } {
  const link = (input.link ?? '').trim();
  if (link) {
    const m = /^glrace:\/\/([^/\s]+)\/([A-Za-z0-9-]+)\/?$/i.exec(link);
    const ws = /^(wss?:\/\/[^/\s]+(?:\/[^\s]*)?)\/rooms\/([A-Za-z0-9-]+)\/?$/i.exec(link);
    const hostPort = m?.[1];
    const code = normalizeRaceCode(m?.[2] ?? ws?.[2] ?? '');
    if (!RaceCode.safeParse(code).success) return { error: 'bad-link' };
    if (hostPort) {
      const withPort = /:\d+$/.test(hostPort) ? hostPort : `${hostPort}:${RACE_LAN_PORT}`;
      return { url: roomSocketUrl(`ws://${withPort}`, code), code, lan: true };
    }
    if (ws?.[1]) return { url: roomSocketUrl(ws[1], code), code, lan: !ws[1].startsWith('wss') };
    return { error: 'bad-link' };
  }
  const code = normalizeRaceCode(input.code ?? '');
  if (!RaceCode.safeParse(code).success) return { error: 'bad-code' };
  const address = (input.address ?? '').trim();
  if (!address) {
    const relay = relaySocketBase(relayUrl);
    return relay ? { url: roomSocketUrl(relay, code), code, lan: false } : { error: 'no-relay' };
  }
  if (!/^[A-Za-z0-9.:[\]-]+$/.test(address)) return { error: 'bad-address' };
  const hasPort = /^[^:]+:\d+$/.test(address) || /^\[.+\]:\d+$/.test(address);
  const withPort = hasPort ? address : `${address}:${RACE_LAN_PORT}`;
  return { url: roomSocketUrl(`ws://${withPort}`, code), code, lan: true };
}

/** https://relay.example → wss://relay.example; undefined when it is not an http(s) address. */
export function relaySocketBase(relayUrl: string): string | undefined {
  const url = relayUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/.test(url)) return undefined;
  return url.replace(/^http/, 'ws');
}
