import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { signSlackRequest } from './slack-signature';

const flags = vi.hoisted(() => ({ dev: false }));
const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);

vi.mock('$app/environment', () => ({
	get dev() {
		return flags.dev;
	}
}));
vi.mock('$env/dynamic/private', () => ({ env }));

const { verifySlack, checkOrigin } = await import('./request-trust');

const SECRET = 'test-signing-secret';
const ORIGIN = 'https://noladevs.org';

const ok = new Response('ok');
const resolve = vi.fn(async () => ok);

const eventFor = (request: Request) =>
	({ request, url: new URL(request.url) }) as unknown as RequestEvent;

const slackRequest = (body: string, { secret = SECRET, age = 0 } = {}) => {
	const ts = String(Math.floor(Date.now() / 1000) - age);
	return new Request(`${ORIGIN}/api/slack/eventbot/submit`, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			'x-slack-request-timestamp': ts,
			'x-slack-signature': signSlackRequest(secret, ts, body)
		},
		body
	});
};

const formPost = (
	path: string,
	origin?: string,
	contentType = 'application/x-www-form-urlencoded'
) =>
	new Request(`${ORIGIN}${path}`, {
		method: 'POST',
		headers: { 'content-type': contentType, ...(origin ? { origin } : {}) },
		body: 'a=1'
	});

beforeEach(() => {
	flags.dev = false;
	env.SLACK_SIGNING_SECRET = SECRET;
	resolve.mockClear();
});

describe('verifySlack', () => {
	const body = 'payload=' + encodeURIComponent(JSON.stringify({ type: 'view_submission' }));

	it('passes a correctly signed request, and the route can still read the body', async () => {
		const res = await verifySlack({ event: eventFor(slackRequest(body)), resolve });
		expect(res).toBe(ok);
		const [{ request }] = resolve.mock.calls[0] as unknown as [RequestEvent];
		expect((await request.formData()).get('payload')).toContain('view_submission');
	});

	it('rejects a forged request', async () => {
		const res = await verifySlack({
			event: eventFor(slackRequest(body, { secret: 'guess' })),
			resolve
		});
		expect(res.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('rejects an unsigned request', async () => {
		const res = await verifySlack({
			event: eventFor(formPost('/api/slack/eventbot/init')),
			resolve
		});
		expect(res.status).toBe(403);
	});

	it('rejects a replayed request', async () => {
		const res = await verifySlack({ event: eventFor(slackRequest(body, { age: 600 })), resolve });
		expect(res.status).toBe(403);
	});

	it('fails closed in production when the secret is missing', async () => {
		env.SLACK_SIGNING_SECRET = undefined;
		const res = await verifySlack({ event: eventFor(slackRequest(body)), resolve });
		expect(res.status).toBe(403);
	});

	it('lets dev run without a secret', async () => {
		flags.dev = true;
		env.SLACK_SIGNING_SECRET = undefined;
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const res = await verifySlack({
			event: eventFor(formPost('/api/slack/eventbot/init')),
			resolve
		});
		expect(res).toBe(ok);
	});

	it('ignores everything outside /api/slack/', async () => {
		const res = await verifySlack({ event: eventFor(formPost('/letmein')), resolve });
		expect(res).toBe(ok);
	});
});

describe('checkOrigin', () => {
	it('allows same-origin form posts', async () => {
		expect(await checkOrigin({ event: eventFor(formPost('/letmein', ORIGIN)), resolve })).toBe(ok);
	});

	it('blocks cross-site form posts', async () => {
		const res = await checkOrigin({
			event: eventFor(formPost('/letmein', 'https://evil.example')),
			resolve
		});
		expect(res.status).toBe(403);
	});

	it('blocks form posts with no origin at all', async () => {
		const res = await checkOrigin({ event: eventFor(formPost('/letmein')), resolve });
		expect(res.status).toBe(403);
	});

	it('covers every content type a bare html form can send', async () => {
		for (const type of ['multipart/form-data; boundary=x', 'text/plain;charset=UTF-8']) {
			const res = await checkOrigin({
				event: eventFor(formPost('/letmein', 'https://evil.example', type)),
				resolve
			});
			expect(res.status).toBe(403);
		}
	});

	it('leaves json alone, since browsers preflight it cross-site', async () => {
		const res = await checkOrigin({
			event: eventFor(formPost('/letmein', 'https://evil.example', 'application/json')),
			resolve
		});
		expect(res).toBe(ok);
	});

	it('leaves slack routes to the signature check', async () => {
		const res = await checkOrigin({
			event: eventFor(formPost('/api/slack/eventbot/submit')),
			resolve
		});
		expect(res).toBe(ok);
	});

	it('is off in dev, like sveltekit', async () => {
		flags.dev = true;
		const res = await checkOrigin({
			event: eventFor(formPost('/letmein', 'https://evil.example')),
			resolve
		});
		expect(res).toBe(ok);
	});
});
