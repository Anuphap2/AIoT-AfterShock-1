import { describe, expect, it } from 'vitest';
import { keyToBytes, sameKey } from '../lib/push';

describe('web push keys', () => {
  // 65 bytes starting with 4, encoded without padding and with the URL alphabet, as the server sends it.
  const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : (i * 37) % 256));
  const key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

  it('decodes the server key', () => {
    expect([...keyToBytes(key)]).toEqual([...bytes]);
  });

  it('spots a subscription made with another key', () => {
    expect(sameKey(bytes.buffer, key)).toBe(true);
    expect(sameKey(Uint8Array.from(bytes, (b, i) => (i === 64 ? b ^ 1 : b)).buffer, key)).toBe(false);
    expect(sameKey(null, key)).toBe(false);
  });
});
