import { error } from '@sveltejs/kit';
import { EVENT_TIME_ZONE } from '$lib/utils/event-dates';
import { formatWhen, formatWhere } from '$lib/server/rsvp/emails';
import { mongoRsvpStore } from '$lib/server/rsvp/mongo-store';
import { openOrganizerLink } from '$lib/server/rsvp';
import type { PageServerLoad } from './$types';

/**
 * Who's coming and how much pizza. The link was handed to whoever created the
 * event in Slack and to nobody else; it holds attendee emails, so it gets the
 * same no-leak headers as an attendee's own link.
 */

const registeredAt = (d: Date) =>
	new Date(d).toLocaleString('en-US', {
		timeZone: EVENT_TIME_ZONE,
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	setHeaders({
		'referrer-policy': 'same-origin',
		'cache-control': 'private, no-store',
		'x-robots-tag': 'noindex'
	});

	const view = await openOrganizerLink({ store: mongoRsvpStore }, params.token);
	if (!view) throw error(404, 'Not found');

	const { event, rsvps, summary, pies } = view;

	return {
		event: {
			slug: event.slug,
			meetupName: event.meetupName,
			groupName: event.groupName,
			when: formatWhen(event),
			where: formatWhere(event),
			pizza: Boolean(event.rsvp?.pizza),
			capacity: event.rsvp?.capacity ?? null,
			open: Boolean(event.rsvp?.enabled)
		},
		summary,
		pies,
		rsvps: rsvps.map((r) => ({
			email: r.email,
			slices: r.slices,
			confirmed: Boolean(r.confirmedAt),
			registeredAt: registeredAt(r.createdAt)
		}))
	};
};
