import { env } from '$env/dynamic/private';
import { getMailer } from '$lib/server/email/mailer';
import { mongoRsvpStore } from './mongo-store';
import type { RsvpDeps } from './service';

export * from './service';
export { toRsvpEvent } from './mongo-store';

export const DEFAULT_SITE_URL = 'https://noladevs.org';

/**
 * Where links in emails and slack messages point. A page action should pass its
 * own `url.origin` instead, which is right in dev and on preview deploys too;
 * this is for the eventbot, which has no page to ask.
 */
export const siteUrl = () => (env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');

export const rsvpDeps = (origin = siteUrl()): RsvpDeps => ({
	store: mongoRsvpStore,
	mailer: getMailer(),
	siteUrl: origin
});
