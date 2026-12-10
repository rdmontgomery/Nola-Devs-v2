import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import type { Handle } from '@sveltejs/kit';
import { verifySlackSignature } from './slack-signature';

/**
 * Who we believe a request came from, decided before any route runs.
 *
 * SvelteKit's built-in CSRF check (`csrf.checkOrigin`) has to stay off: Slack
 * posts form-encoded bodies server-to-server with no `Origin` header, and the
 * built-in check rejects those with no way to exempt a route. So the two halves
 * live here instead:
 *
 * - `/api/slack/*` must carry a valid Slack signature
 * - every other form post must come from our own origin, same rule as SvelteKit's
 */

export const SLACK_PREFIX = '/api/slack/';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// the content types a plain HTML form can send cross-site without a preflight
const FORM_CONTENT_TYPES = [
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain'
];

const isFormContentType = (request: Request) => {
	const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? '';
	return FORM_CONTENT_TYPES.includes(type);
};

const forbidden = (message: string) => new Response(message, { status: 403 });

export const verifySlack: Handle = async ({ event, resolve }) => {
	if (!event.url.pathname.startsWith(SLACK_PREFIX)) return resolve(event);

	const secret = env.SLACK_SIGNING_SECRET;

	if (!secret) {
		// a contributor running the site without a slack app shouldn't be locked out
		// of it, but production with no secret is a misconfiguration, not a pass
		if (dev) {
			console.warn('SLACK_SIGNING_SECRET is unset; skipping slack signature check in dev');
			return resolve(event);
		}
		console.error('SLACK_SIGNING_SECRET is unset; refusing slack request');
		return forbidden('Slack verification is not configured');
	}

	// read a clone so the route can still call request.formData() on the original
	const body = await event.request.clone().text();

	const result = verifySlackSignature({
		secret,
		timestamp: event.request.headers.get('x-slack-request-timestamp'),
		signature: event.request.headers.get('x-slack-signature'),
		body
	});

	if (!result.ok) {
		console.warn(`Rejected slack request to ${event.url.pathname}: ${result.reason}`);
		return forbidden('Invalid Slack signature');
	}

	return resolve(event);
};

export const checkOrigin: Handle = async ({ event, resolve }) => {
	const { request, url } = event;

	// mirrors sveltekit, which also skips this in dev (tunnels make origins lie)
	if (
		!dev &&
		UNSAFE_METHODS.has(request.method) &&
		isFormContentType(request) &&
		!url.pathname.startsWith(SLACK_PREFIX) &&
		request.headers.get('origin') !== url.origin
	) {
		return forbidden(`Cross-site ${request.method} form submissions are forbidden`);
	}

	return resolve(event);
};
