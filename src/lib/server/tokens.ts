import { createHash, randomBytes } from 'node:crypto';

/**
 * Capability links: the secret in the URL is the whole credential, so it is
 * long and random, and only its hash is ever stored. Someone who reads the
 * database still can't act on a link.
 */

/** 32 random bytes, url-safe. */
export const newToken = () => randomBytes(32).toString('base64url');

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Shape check before touching the database: base64url of 32 bytes is 43 chars. */
export const looksLikeToken = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);
