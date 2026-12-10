import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ dev: false }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { resendMailer } = await import('./mailer');

const message = (to: string) => ({
	to,
	subject: 'Hi',
	text: 'hello',
	html: '<p>hello</p>'
});

const fakeFetch = (fail: (call: number) => boolean = () => false) => {
	const calls: { url: string; init: RequestInit; body: unknown }[] = [];
	const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
		calls.push({ url, init, body: JSON.parse(init.body as string) });
		return fail(calls.length)
			? new Response('{"message":"nope"}', { status: 422 })
			: new Response('{"id":"x"}', { status: 200 });
	});
	return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
};

describe('resendMailer', () => {
	it('sends one email in the shape resend’s own sdk sends (resend@6)', async () => {
		const { calls, fetchImpl } = fakeFetch();
		await resendMailer('re_key', 'NOLA Devs <rsvp@noladevs.org>', fetchImpl).send({
			...message('a@b.co'),
			replyTo: 'lacanain.haze@proton.me',
			attachments: [
				{ filename: 'event.ics', content: 'BEGIN:VCALENDAR', contentType: 'text/calendar' }
			]
		});

		expect(calls[0].url).toBe('https://api.resend.com/emails');
		expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer re_key');
		expect(calls[0].body).toEqual({
			from: 'NOLA Devs <rsvp@noladevs.org>',
			to: ['a@b.co'],
			subject: 'Hi',
			text: 'hello',
			html: '<p>hello</p>',
			reply_to: 'lacanain.haze@proton.me',
			attachments: [
				{
					filename: 'event.ics',
					content: Buffer.from('BEGIN:VCALENDAR').toString('base64'),
					content_type: 'text/calendar'
				}
			]
		});
	});

	it('throws on a non-2xx, so the caller can say the email failed', async () => {
		const { fetchImpl } = fakeFetch(() => true);
		await expect(resendMailer('k', 'f', fetchImpl).send(message('a@b.co'))).rejects.toThrow('422');
	});

	it('batches 100 at a time and reports who a failed batch left out', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { calls, fetchImpl } = fakeFetch((n) => n === 2);
		const messages = Array.from({ length: 250 }, (_, i) => message(`p${i}@b.co`));

		const result = await resendMailer('k', 'f', fetchImpl).sendMany(messages);

		expect(calls.map((c) => c.url)).toEqual(Array(3).fill('https://api.resend.com/emails/batch'));
		expect(calls.map((c) => (c.body as unknown[]).length)).toEqual([100, 100, 50]);
		expect(result.sent).toBe(150);
		expect(result.failed).toHaveLength(100);
		expect(result.failed[0]).toBe('p100@b.co');
	});
});
