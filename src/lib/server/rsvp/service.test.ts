import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ dev: true }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

import type { EmailMessage, Mailer } from '$lib/server/email/mailer';
import { hashToken } from '$lib/server/tokens';
import {
	MAX_NEW_PER_HOUR,
	RESEND_COOLDOWN_MS,
	cancelRsvp,
	notifyCancelled,
	openManageLink,
	openOrganizerLink,
	publicSummary,
	register,
	updateSlices,
	type RsvpDeps
} from './service';
import { DuplicateRsvpError, type RsvpEvent, type RsvpRecord, type RsvpStore } from './types';

// ─── fakes ──────────────────────────────────────────────────────────────────

/** Behaves like the mongo indexes: unique (eventId, email), unique tokenHash. */
const memoryStore = (events: RsvpEvent[], organizerHashes: Record<string, string> = {}) => {
	const rsvps = new Map<string, RsvpRecord>();
	let nextId = 1;

	const store: RsvpStore = {
		findEventBySlug: async (slug) => events.find((e) => e.slug === slug) ?? null,
		findEventById: async (id) => events.find((e) => e.id === id) ?? null,
		findEventByOrganizerHash: async (hash) =>
			events.find((e) => organizerHashes[e.id] === hash) ?? null,
		findRsvp: async (eventId, email) =>
			[...rsvps.values()].find((r) => r.eventId === eventId && r.email === email) ?? null,
		findRsvpByTokenHash: async (hash) =>
			[...rsvps.values()].find((r) => r.tokenHash === hash) ?? null,
		async createRsvp(rsvp) {
			if (await store.findRsvp(rsvp.eventId, rsvp.email)) throw new DuplicateRsvpError();
			const record = { ...rsvp, id: String(nextId++) };
			rsvps.set(record.id, record);
			return record;
		},
		async updateRsvp(id, patch) {
			const r = rsvps.get(id);
			if (r) rsvps.set(id, { ...r, ...patch });
		},
		async deleteRsvp(id) {
			rsvps.delete(id);
		},
		countRsvps: async (eventId, since) =>
			[...rsvps.values()].filter((r) => r.eventId === eventId && (!since || r.createdAt >= since))
				.length,
		listRsvps: async (eventId) => [...rsvps.values()].filter((r) => r.eventId === eventId),
		async deleteRsvpsForEvent(eventId) {
			for (const [id, r] of rsvps) if (r.eventId === eventId) rsvps.delete(id);
		}
	};

	return { store, rsvps };
};

const fakeMailer = () => {
	const sent: EmailMessage[] = [];
	const mailer: Mailer & { sent: EmailMessage[]; failNext: boolean } = {
		sent,
		failNext: false,
		async send(m) {
			if (mailer.failNext) {
				mailer.failNext = false;
				throw new Error('smtp down');
			}
			sent.push(m);
		},
		async sendMany(ms) {
			sent.push(...ms);
			return { sent: ms.length, failed: [] };
		}
	};
	return mailer;
};

// ─── fixtures ───────────────────────────────────────────────────────────────

const SITE = 'https://noladevs.org';
// 6pm in new orleans on tuesday jan 13 is midnight utc on the 14th
const START = new Date('2026-01-14T00:00:00Z');
const END = new Date('2026-01-14T02:00:00Z');

const pizzaNight: RsvpEvent = {
	id: 'e1',
	slug: 'pizza-night-01132026',
	meetupName: 'Pizza Night',
	groupName: 'LacanAin Haze',
	start: START,
	end: END,
	expireAt: new Date('2026-01-15T00:00:00Z'),
	location: {
		name: 'Scale',
		street: '612 Andrew Higgins Dr',
		city: 'New Orleans',
		state: 'LA',
		slug: 'scale'
	},
	rsvp: { enabled: true, pizza: true },
	replyTo: 'lacanain.haze@proton.me'
};

const tokenFrom = (m: EmailMessage) => m.text.match(/\/rsvp\/([A-Za-z0-9_-]{43})/)![1];

let now: Date;
let deps: RsvpDeps & { mailer: ReturnType<typeof fakeMailer> };
let rsvps: Map<string, RsvpRecord>;

const setup = (events: RsvpEvent[] = [pizzaNight], organizerHashes = {}) => {
	const mem = memoryStore(events, organizerHashes);
	rsvps = mem.rsvps;
	deps = { store: mem.store, mailer: fakeMailer(), siteUrl: SITE, now: () => now };
};

const form = (
	email: string | null,
	slices: string | null = null,
	honeypot: string | null = null
) => ({
	email,
	slices,
	honeypot
});

const advance = (ms: number) => (now = new Date(now.getTime() + ms));

beforeEach(() => {
	now = new Date('2026-01-10T15:00:00Z');
	setup();
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

// ─── registering ────────────────────────────────────────────────────────────

describe('register', () => {
	it('saves a new registration and emails a working manage link', async () => {
		const result = await register(deps, pizzaNight.slug, form('  Rick@Example.COM ', '3'));

		expect(result).toEqual({ status: 'sent', email: 'rick@example.com' });
		expect(rsvps.size).toBe(1);

		const [mail] = deps.mailer.sent;
		expect(mail.to).toBe('rick@example.com');
		expect(mail.subject).toBe("You're in: Pizza Night");
		expect(mail.replyTo).toBe('lacanain.haze@proton.me');
		expect(mail.attachments?.[0].filename).toBe('event.ics');

		const [saved] = rsvps.values();
		expect(saved.slices).toBe(3);
		expect(saved.tokenHash).toBe(hashToken(tokenFrom(mail)));
		expect(saved.lastEmailedAt).toEqual(now);
		expect(saved.confirmedAt).toBeUndefined();
		expect(saved.expireAt).toEqual(pizzaNight.expireAt);
	});

	it('treats a blank slice count as no answer, not zero', async () => {
		await register(deps, pizzaNight.slug, form('a@b.co', ''));
		expect([...rsvps.values()][0].slices).toBeNull();
	});

	it('ignores slices when the event has no pizza', async () => {
		setup([{ ...pizzaNight, rsvp: { enabled: true, pizza: false } }]);
		await register(deps, pizzaNight.slug, form('a@b.co', '5'));
		expect([...rsvps.values()][0].slices).toBeNull();
		expect(deps.mailer.sent[0].text).not.toContain('slice');
	});

	it.each([['nope'], ['a@b'], [''], [null], ['x'.repeat(250) + '@b.co']])(
		'rejects the address %j',
		async (email) => {
			expect(await register(deps, pizzaNight.slug, form(email))).toMatchObject({
				status: 'invalid'
			});
			expect(rsvps.size).toBe(0);
		}
	);

	it.each([['9'], ['-1'], ['2.5'], ['lots']])('rejects %j slices', async (slices) => {
		expect(await register(deps, pizzaNight.slug, form('a@b.co', slices))).toMatchObject({
			status: 'invalid'
		});
	});

	it('pretends to succeed for bots, and saves and sends nothing', async () => {
		const result = await register(deps, pizzaNight.slug, form('victim@b.co', '2', 'https://spam'));
		expect(result.status).toBe('sent');
		expect(rsvps.size).toBe(0);
		expect(deps.mailer.sent).toHaveLength(0);
	});

	it('is closed when the event takes no rsvps, is over, or does not exist', async () => {
		setup([{ ...pizzaNight, rsvp: undefined }]);
		expect(await register(deps, pizzaNight.slug, form('a@b.co'))).toEqual({ status: 'closed' });

		setup();
		now = END;
		expect(await register(deps, pizzaNight.slug, form('a@b.co'))).toEqual({ status: 'closed' });
		expect(await register(deps, 'no-such-event', form('a@b.co'))).toEqual({ status: 'closed' });
	});

	it('stays open after the start, for latecomers', async () => {
		now = new Date(START.getTime() + 30 * 60 * 1000);
		expect((await register(deps, pizzaNight.slug, form('late@b.co'))).status).toBe('sent');
	});

	it('stops at capacity', async () => {
		setup([{ ...pizzaNight, rsvp: { enabled: true, pizza: true, capacity: 2 } }]);
		await register(deps, pizzaNight.slug, form('a@b.co'));
		await register(deps, pizzaNight.slug, form('b@b.co'));
		expect(await register(deps, pizzaNight.slug, form('c@b.co'))).toEqual({ status: 'full' });
		// already registered still gets their link when full
		advance(RESEND_COOLDOWN_MS);
		expect((await register(deps, pizzaNight.slug, form('a@b.co'))).status).toBe('sent');
	});

	it('slows down a flood of new addresses', async () => {
		for (let i = 0; i < MAX_NEW_PER_HOUR; i++) {
			await register(deps, pizzaNight.slug, form(`bot${i}@b.co`));
		}
		expect(await register(deps, pizzaNight.slug, form('real@b.co'))).toEqual({ status: 'busy' });
		advance(60 * 60 * 1000 + 1);
		expect((await register(deps, pizzaNight.slug, form('real@b.co'))).status).toBe('sent');
	});
});

describe('registering again with the same address', () => {
	it('sends nothing inside the cooldown, and says the same thing', async () => {
		await register(deps, pizzaNight.slug, form('a@b.co', '2'));
		advance(RESEND_COOLDOWN_MS - 1);

		expect(await register(deps, pizzaNight.slug, form('a@b.co', '7'))).toEqual({
			status: 'sent',
			email: 'a@b.co'
		});
		expect(deps.mailer.sent).toHaveLength(1);
	});

	it('after the cooldown, sends a new link that replaces the old one', async () => {
		await register(deps, pizzaNight.slug, form('a@b.co', '2'));
		const oldToken = tokenFrom(deps.mailer.sent[0]);

		advance(RESEND_COOLDOWN_MS);
		await register(deps, pizzaNight.slug, form('a@b.co', '7'));

		const resent = deps.mailer.sent[1];
		expect(resent.subject).toBe('Your link for Pizza Night');
		expect(await openManageLink(deps, oldToken)).toBeNull();
		expect(await openManageLink(deps, tokenFrom(resent))).not.toBeNull();
		// re-registering is not how you change your slices
		expect([...rsvps.values()][0].slices).toBe(2);
		expect(rsvps.size).toBe(1);
	});

	it('resolves two simultaneous first submissions into one registration', async () => {
		const { store } = deps;
		// both requests check before either writes
		const findRsvp = vi.spyOn(store, 'findRsvp').mockResolvedValueOnce(null);
		await store.createRsvp({
			eventId: pizzaNight.id,
			email: 'a@b.co',
			slices: null,
			tokenHash: 'x',
			createdAt: now,
			expireAt: now
		});

		expect((await register(deps, pizzaNight.slug, form('a@b.co'))).status).toBe('sent');
		expect(rsvps.size).toBe(1);
		findRsvp.mockRestore();
	});
});

describe('when the email does not go out', () => {
	it('keeps the registration, says so, and lets them retry right away', async () => {
		deps.mailer.failNext = true;
		expect(await register(deps, pizzaNight.slug, form('a@b.co'))).toEqual({
			status: 'email_failed',
			email: 'a@b.co'
		});
		expect(rsvps.size).toBe(1);
		expect([...rsvps.values()][0].lastEmailedAt).toBeUndefined();

		expect((await register(deps, pizzaNight.slug, form('a@b.co'))).status).toBe('sent');
		expect(deps.mailer.sent).toHaveLength(1);
	});
});

// ─── the manage link ────────────────────────────────────────────────────────

describe('the manage link', () => {
	const registerAndGetToken = async (slices = '2') => {
		await register(deps, pizzaNight.slug, form('a@b.co', slices));
		return tokenFrom(deps.mailer.sent.at(-1)!);
	};

	it('confirms the address the first time it is opened, and only then', async () => {
		const token = await registerAndGetToken();
		const firstOpen = new Date(now);

		const view = await openManageLink(deps, token);
		expect(view?.rsvp.confirmedAt).toEqual(firstOpen);
		expect(view?.editable).toBe(true);

		advance(1000);
		expect((await openManageLink(deps, token))?.rsvp.confirmedAt).toEqual(firstOpen);
	});

	it('rejects malformed tokens without asking the store', async () => {
		const spy = vi.spyOn(deps.store, 'findRsvpByTokenHash');
		expect(await openManageLink(deps, 'short')).toBeNull();
		expect(await openManageLink(deps, '../../etc/passwd' + 'x'.repeat(27))).toBeNull();
		expect(spy).not.toHaveBeenCalled();
	});

	it('changes slices, including back to no answer', async () => {
		const token = await registerAndGetToken();
		expect(await updateSlices(deps, token, '5')).toEqual({ status: 'updated', slices: 5 });
		expect(await updateSlices(deps, token, '')).toEqual({ status: 'updated', slices: null });
		expect(await updateSlices(deps, token, '99')).toMatchObject({ status: 'invalid' });
		expect([...rsvps.values()][0].slices).toBeNull();
	});

	it('cancels, after which the link is dead and the address can register fresh', async () => {
		const token = await registerAndGetToken();
		expect(await cancelRsvp(deps, token)).toEqual({
			status: 'cancelled',
			event: { slug: pizzaNight.slug, meetupName: 'Pizza Night' }
		});
		expect(rsvps.size).toBe(0);
		expect(await openManageLink(deps, token)).toBeNull();
		expect(await cancelRsvp(deps, token)).toEqual({ status: 'not_found' });

		expect((await register(deps, pizzaNight.slug, form('a@b.co'))).status).toBe('sent');
	});

	it('goes read-only once the event is over', async () => {
		const token = await registerAndGetToken();
		now = END;
		expect((await openManageLink(deps, token))?.editable).toBe(false);
		expect(await updateSlices(deps, token, '1')).toEqual({ status: 'closed' });
		expect(await cancelRsvp(deps, token)).toEqual({ status: 'closed' });
	});
});

// ─── organizers ─────────────────────────────────────────────────────────────

describe('organizer and public views', () => {
	const ORGANIZER_TOKEN = 'o'.repeat(43);

	beforeEach(async () => {
		setup([pizzaNight], { [pizzaNight.id]: hashToken(ORGANIZER_TOKEN) });
		await register(deps, pizzaNight.slug, form('a@b.co', '3'));
		await register(deps, pizzaNight.slug, form('b@b.co', '6'));
		await register(deps, pizzaNight.slug, form('c@b.co', ''));
		await register(deps, pizzaNight.slug, form('d@b.co', '0'));
		await openManageLink(deps, tokenFrom(deps.mailer.sent[0]));
	});

	it('gives organizers the list, the totals, and a pie count', async () => {
		const view = await openOrganizerLink(deps, ORGANIZER_TOKEN);
		expect(view?.rsvps.map((r) => r.email)).toEqual(['a@b.co', 'b@b.co', 'c@b.co', 'd@b.co']);
		expect(view?.summary).toEqual({ going: 4, confirmed: 1, slices: 9, noAnswer: 1 });
		expect(view?.pies).toBe(2);
	});

	it('refuses a wrong organizer token', async () => {
		expect(await openOrganizerLink(deps, 'x'.repeat(43))).toBeNull();
	});

	it('shows the public only counts', async () => {
		expect(await publicSummary(deps.store, pizzaNight.id)).toEqual({ going: 4, slices: 9 });
	});
});

// ─── cancelling an event ────────────────────────────────────────────────────

describe('notifyCancelled', () => {
	it('emails everyone registered, with the reason, then forgets them', async () => {
		await register(deps, pizzaNight.slug, form('a@b.co'));
		await register(deps, pizzaNight.slug, form('b@b.co'));
		deps.mailer.sent.length = 0;

		expect(await notifyCancelled(deps, pizzaNight, 'The oven is haunted.')).toEqual({
			notified: 2,
			failed: []
		});
		expect(deps.mailer.sent.map((m) => m.to)).toEqual(['a@b.co', 'b@b.co']);
		expect(deps.mailer.sent[0].subject).toBe('Cancelled: Pizza Night');
		expect(deps.mailer.sent[0].text).toContain('The oven is haunted.');
		expect(rsvps.size).toBe(0);
	});

	it('does nothing when nobody registered', async () => {
		expect(await notifyCancelled(deps, pizzaNight, null)).toEqual({ notified: 0, failed: [] });
	});
});

// ─── the emails themselves ──────────────────────────────────────────────────

describe('emails', () => {
	it('shows new orleans time, not the server’s', async () => {
		await register(deps, pizzaNight.slug, form('a@b.co'));
		expect(deps.mailer.sent[0].text).toContain('Tuesday, January 13, 6:00 PM – 8:00 PM');
	});

	it('escapes event text in the html body', async () => {
		setup([{ ...pizzaNight, meetupName: '<img src=x onerror=alert(1)>' }]);
		await register(deps, pizzaNight.slug, form('a@b.co'));
		const { html } = deps.mailer.sent[0];
		expect(html).not.toContain('<img');
		expect(html).toContain('&lt;img');
	});

	it('attaches a calendar invite in utc', async () => {
		await register(deps, pizzaNight.slug, form('a@b.co'));
		const ics = deps.mailer.sent[0].attachments![0].content;
		expect(ics).toContain('DTSTART:20260114T000000Z');
		expect(ics).toContain('UID:pizza-night-01132026@noladevs.org');
	});
});
