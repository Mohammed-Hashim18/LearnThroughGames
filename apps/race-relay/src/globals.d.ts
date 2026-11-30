// The shared room module (packages/core) reaches Web Crypto as `globalThis.crypto`, which the
// Workers runtime has; @cloudflare/workers-types only declares it as a global const.
declare var crypto: Crypto;
