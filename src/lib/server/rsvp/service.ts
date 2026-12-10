import { MAX_SLICES, SLICES_PER_PIE } from '$lib/rsvp';
import type { Mailer } from '$lib/server/email/mailer';
import { hashToken, looksLikeToken, newToken } from '$lib/server/tokens';
import { cancellationEmail, linkEmail } from './emails';
import {
	DuplicateRsvpError,
	type RsvpEvent,
	type RsvpRecord,
	type RsvpStore,
	type RsvpSummary
} from './types';

/**
 * Registration without accounts.
 *
 * One form takes an email and, if there's pizza, a slice count. A new address
 * gets registered and emailed a manage link; an address that's already
 * registered just gets a fresh link. Both answer "check your inbox", so the
 * form can't be used to ask who's coming. Losing the link means filling in the
 * form again.
 *
 * Every email this sends goes to an address a stranger typed, so the limits
 * below are what keep a form-filling bot from getting our sending domain
 * suspended.
 */

export { MAX_SLICES, SLICES_PER_PIE };
/** how soon the same address can be sent another link */
export const RESEND_COOLDOWN_MS = 10 * 60 * 1000;
/** new registrations per event per hour, past which the form asks people to wait */
export const MAX_NEW_PER_HOUR = 100;

const MAX_EMAIL_LENGTH = 254;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type RsvpDeps = {
	store: RsvpStore;
	mailer: Mailer;
	/** origin links in emails point at, e.g. https://noladevs.org */
	siteUrl: string;
	now?: () => Date;
};

export type RegisterInput = {
	email: string | null;
	slices: string | null;
	/** a field people can't see. anything in it came from a bot */
	honeypot: string | null;
};

export type RegisterResult =
	| { status: 'sent'; email: string }
	| { status: 'email_failed'; email: string }
	| { status: 'invalid'; message: string }
	| { status: 'closed' }
	| { status: 'full' }
	| { status: 'busy' };

const clock = (deps: RsvpDeps) => (deps.now ?? (() => new Date()))();

export const manageUrl = (siteUrl: string, token: string) => `${siteUrl}/rsvp/${token}`;
export const eventUrl = (siteUrl: string, slug: string) => `${siteUrl}/event/${slug}`;
export const organizerUrl = (siteUrl: string, token: string) => `${siteUrl}/organize/${token}`;

export const isOpen = (event: RsvpEvent, now: Date) =>
	Boolean(event.rsvp?.enabled) && now < new Date(event.end);

export const normalizeEmail = (raw: string | null) => {
	const email = raw?.trim().toLowerCase() ?? '';
	return email.length <= MAX_EMAIL_LENGTH && EMAIL_SHAPE.test(email) ? email : null;
};

/**
 * '' or missing is "didn't say" (null), which is not the same as 0. Returns
 * undefined for anything that isn't a whole number in range.
 */
export const parseSlices = (raw: string | null): number | null | undefined => {
	if (raw === null || raw.trim() === '') return null;
	const n = Number(raw);
	return Number.isInteger(n) && n >= 0 && n <= MAX_SLICES ? n : undefined;
};

export const summarize = (rsvps: RsvpRecord[]): RsvpSummary => ({
	going: rsvps.length,
	confirmed: rsvps.filter((r) => r.confirmedAt).length,
	slices: rsvps.reduce((sum, r) => sum + (r.slices ?? 0), 0),
	noAnswer: rsvps.filter((r) => r.slices === null).length
});

export const piesFor = (slices: number) => Math.ceil(slices / SLICES_PER_PIE);

/**
 * Mints a new link for an existing registration and mails it. The old link
 * stops working the moment the new hash is written.
 */
const sendLink = async (
	deps: RsvpDeps,
	event: RsvpEvent,
	rsvp: RsvpRecord,
	isNew: boolean
): Promise<RegisterResult> => {
	const token = newToken();
	await deps.store.updateRsvp(rsvp.id, { tokenHash: hashToken(token) });

	try {
		await deps.mailer.send(
			linkEmail({
				to: rsvp.email,
				event,
				slices: rsvp.slices,
				manageUrl: manageUrl(deps.siteUrl, token),
				eventUrl: eventUrl(deps.siteUrl, event.slug),
				isNew
			})
		);
	} catch (err) {
		// lastEmailedAt stays put, so they can try again straight away
		console.error('Could not send rsvp link:', err);
		return { status: 'email_failed', email: rsvp.email };
	}

	await deps.store.updateRsvp(rsvp.id, { lastEmailedAt: clock(deps) });
	return { status: 'sent', email: rsvp.email };
};

const resend = async (deps: RsvpDeps, event: RsvpEvent, rsvp: RsvpRecord) => {
	const now = clock(deps);
	const recent =
		rsvp.lastEmailedAt && now.getTime() - rsvp.lastEmailedAt.getTime() < RESEND_COOLDOWN_MS;

	// the same answer as a real send, so the cooldown says nothing about who's registered
	if (recent) return { status: 'sent', email: rsvp.email } as const;

	return sendLink(deps, event, rsvp, false);
};

export const register = async (
	deps: RsvpDeps,
	slug: string,
	input: RegisterInput
): Promise<RegisterResult> => {
	const { store } = deps;
	const now = clock(deps);

	const event = await store.findEventBySlug(slug);
	if (!event || !isOpen(event, now)) return { status: 'closed' };

	const email = normalizeEmail(input.email);

	// a bot gets the same thanks a person would, and nothing is saved or sent
	if (input.honeypot) return { status: 'sent', email: email ?? '' };

	if (!email) return { status: 'invalid', message: 'That email address doesn’t look right.' };

	const slices = event.rsvp?.pizza ? parseSlices(input.slices) : null;
	if (slices === undefined) {
		return { status: 'invalid', message: `Slices should be a number from 0 to ${MAX_SLICES}.` };
	}

	const existing = await store.findRsvp(event.id, email);
	if (existing) return resend(deps, event, existing);

	const capacity = event.rsvp?.capacity;
	if (capacity && (await store.countRsvps(event.id)) >= capacity) return { status: 'full' };

	const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
	if ((await store.countRsvps(event.id, hourAgo)) >= MAX_NEW_PER_HOUR) return { status: 'busy' };

	let rsvp: RsvpRecord;
	try {
		rsvp = await store.createRsvp({
			eventId: event.id,
			email,
			slices,
			// replaced by sendLink straight away. never null, so the unique index holds
			tokenHash: hashToken(newToken()),
			createdAt: now,
			expireAt: event.expireAt ?? new Date(new Date(event.end).getTime() + 24 * 60 * 60 * 1000)
		});
	} catch (err) {
		// two submits of the same address racing: the other one won, so this is a resend
		if (err instanceof DuplicateRsvpError) {
			const winner = await store.findRsvp(event.id, email);
			if (winner) return resend(deps, event, winner);
		}
		throw err;
	}

	return sendLink(deps, event, rsvp, true);
};

export type ManageView = {
	event: RsvpEvent;
	rsvp: RsvpRecord;
	/** false once the event is over or registration has been switched off */
	editable: boolean;
};

const byToken = async (deps: RsvpDeps, token: string) => {
	if (!looksLikeToken(token)) return null;

	const rsvp = await deps.store.findRsvpByTokenHash(hashToken(token));
	if (!rsvp) return null;

	const event = await deps.store.findEventById(rsvp.eventId);
	if (!event) return null;

	return { event, rsvp, editable: isOpen(event, clock(deps)) };
};

/** Opening the link is what counts as confirming the address. */
export const openManageLink = async (deps: RsvpDeps, token: string): Promise<ManageView | null> => {
	const view = await byToken(deps, token);
	if (!view) return null;

	if (!view.rsvp.confirmedAt) {
		const confirmedAt = clock(deps);
		await deps.store.updateRsvp(view.rsvp.id, { confirmedAt });
		view.rsvp = { ...view.rsvp, confirmedAt };
	}

	return view;
};

export type ChangeResult =
	| { status: 'updated'; slices: number | null }
	| { status: 'cancelled'; event: { slug: string; meetupName: string } }
	| { status: 'invalid'; message: string }
	| { status: 'closed' }
	| { status: 'not_found' };

export const updateSlices = async (
	deps: RsvpDeps,
	token: string,
	raw: string | null
): Promise<ChangeResult> => {
	const view = await byToken(deps, token);
	if (!view) return { status: 'not_found' };
	if (!view.editable) return { status: 'closed' };

	const slices = view.event.rsvp?.pizza ? parseSlices(raw) : null;
	if (slices === undefined) {
		return { status: 'invalid', message: `Slices should be a number from 0 to ${MAX_SLICES}.` };
	}

	await deps.store.updateRsvp(view.rsvp.id, { slices });
	return { status: 'updated', slices };
};

export const cancelRsvp = async (deps: RsvpDeps, token: string): Promise<ChangeResult> => {
	const view = await byToken(deps, token);
	if (!view) return { status: 'not_found' };
	if (!view.editable) return { status: 'closed' };

	await deps.store.deleteRsvp(view.rsvp.id);
	// the page reloads into a registration that no longer exists, so say what was left
	return {
		status: 'cancelled',
		event: { slug: view.event.slug, meetupName: view.event.meetupName }
	};
};

export type OrganizerView = {
	event: RsvpEvent;
	rsvps: RsvpRecord[];
	summary: RsvpSummary;
	pies: number;
};

export const openOrganizerLink = async (
	deps: Pick<RsvpDeps, 'store'>,
	token: string
): Promise<OrganizerView | null> => {
	if (!looksLikeToken(token)) return null;

	const event = await deps.store.findEventByOrganizerHash(hashToken(token));
	if (!event) return null;

	const rsvps = await deps.store.listRsvps(event.id);
	const summary = summarize(rsvps);

	return { event, rsvps, summary, pies: piesFor(summary.slices) };
};

/**
 * For the public event page: how many are going, and the pizza count if
 * there's pizza. Nothing about who.
 */
export const publicSummary = async (store: RsvpStore, eventId: string) => {
	const summary = summarize(await store.listRsvps(eventId));
	return { going: summary.going, slices: summary.slices };
};

/**
 * The event is already gone from the site: tell everyone who registered, then
 * drop their registrations rather than leave them to expire. Whoever couldn't
 * be emailed is returned by address, since with the event gone the organizer
 * page can no longer list them.
 */
export const notifyCancelled = async (
	deps: RsvpDeps,
	event: RsvpEvent,
	reason: string | null
): Promise<{ notified: number; failed: string[] }> => {
	const rsvps = await deps.store.listRsvps(event.id);
	if (!rsvps.length) return { notified: 0, failed: [] };

	const { sent, failed } = await deps.mailer.sendMany(
		rsvps.map((r) => cancellationEmail(r.email, event, reason))
	);

	await deps.store.deleteRsvpsForEvent(event.id);
	return { notified: sent, failed };
};
