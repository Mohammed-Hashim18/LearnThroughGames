import { describe, expect, it } from 'vitest';
import {
  isVpnRange,
  joinTarget,
  raceAddressAllowed,
  raceLink,
  relaySocketBase,
  secureRoomCode,
} from './net.ts';

describe('race network rules', () => {
  it('accepts home networks, this PC and the VPN range 100.64/10', () => {
    for (const ip of ['192.168.1.5', '10.0.0.2', '172.20.1.1', '169.254.3.3', '127.0.0.1', '::1'])
      expect(raceAddressAllowed(ip), ip).toBe(true);
    for (const ip of ['100.64.0.1', '100.101.102.103', '100.127.255.254', '::ffff:100.80.1.1'])
      expect(raceAddressAllowed(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '100.63.0.1', '100.128.0.1', '172.32.0.1', undefined])
      expect(raceAddressAllowed(ip), String(ip)).toBe(false);
    expect(raceAddressAllowed('8.8.8.8', true)).toBe(true);
    expect(isVpnRange('100.100.1.1')).toBe(true);
  });

  it('makes secure codes without look-alikes', () => {
    for (let i = 0; i < 30; i++)
      expect(secureRoomCode()).toMatch(/^[ACDEFGHJKMNPQRTUVWXY34679]{6}$/);
  });
});

describe('joinTarget', () => {
  it('reads glrace:// links', () => {
    expect(joinTarget({ link: 'glrace://192.168.1.20:47476/ACDEFG' })).toEqual({
      url: 'ws://192.168.1.20:47476/rooms/ACDEFG',
      code: 'ACDEFG',
      lan: true,
    });
    expect(joinTarget({ link: 'glrace://192.168.1.20/acdefg' })).toMatchObject({
      url: 'ws://192.168.1.20:47476/rooms/ACDEFG',
    });
    expect(joinTarget({ link: 'glrace://x/BAD' })).toEqual({ error: 'bad-link' });
    expect(raceLink('10.0.0.3', 47476, 'ACDEFG')).toBe('glrace://10.0.0.3:47476/ACDEFG');
  });

  it('reads a code with an address, and a code alone uses the relay', () => {
    expect(joinTarget({ code: 'acd-efg', address: '10.0.0.3' })).toMatchObject({
      url: 'ws://10.0.0.3:47476/rooms/ACDEFG',
      lan: true,
    });
    expect(joinTarget({ code: 'ACDEFG', address: '10.0.0.3:5000' })).toMatchObject({
      url: 'ws://10.0.0.3:5000/rooms/ACDEFG',
    });
    expect(joinTarget({ code: 'ACDEFG' })).toEqual({ error: 'no-relay' });
    expect(joinTarget({ code: 'ACDEFG' }, 'https://relay.example/')).toEqual({
      url: 'wss://relay.example/rooms/ACDEFG',
      code: 'ACDEFG',
      lan: false,
    });
    expect(joinTarget({ code: 'OOOOOO', address: '1.2.3.4' })).toEqual({ error: 'bad-code' });
    expect(joinTarget({ code: 'ACDEFG', address: 'a b' })).toEqual({ error: 'bad-address' });
  });

  it('turns a relay address into its WebSocket base', () => {
    expect(relaySocketBase('http://localhost:8787')).toBe('ws://localhost:8787');
    expect(relaySocketBase('')).toBeUndefined();
    expect(relaySocketBase('ftp://x')).toBeUndefined();
  });
});
