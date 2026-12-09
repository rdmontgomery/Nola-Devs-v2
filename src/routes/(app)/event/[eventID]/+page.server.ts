import type { Actions, PageServerLoad } from './$types';
import { eventController } from '$lib/db/controllers/event.controller';
import { groupController } from '$lib/db/controllers/group.controller';
import { error, fail } from '@sveltejs/kit';
import { userController } from '$lib/db/controllers/user.controller';
import { mongoRsvpStore } from '$lib/server/rsvp/mongo-store';
import { formatWhen } from '$lib/server/rsvp/emails';
import { isOpen, publicSummary, register, rsvpDeps, type RegisterResult } from '$lib/server/rsvp';
import type { Event } from '$lib/types/event.d.ts';

const plainText = (html: string) =>
	html
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

/** What a link preview shows: LinkedIn, Slack, iMessage and the rest. */
const linkPreview = (event: Event) => {
	const lead = `${formatWhen(event)} at ${event.location.name}. `;
	const description = lead + plainText(event.description);
	return {
		title: `${event.meetupName} · ${event.groupName}`,
		description: description.length > 200 ? description.slice(0, 199).trimEnd() + '…' : description
	};
};

/** The registration card's state. Null when this event takes its rsvps elsewhere, or not at all. */
const rsvpCard = async (slug: string) => {
	try {
		const event = await mongoRsvpStore.findEventBySlug(slug);
		if (!event?.rsvp?.enabled) return null;

		const { going, slices } = await publicSummary(mongoRsvpStore, event.id);
		const capacity = event.rsvp.capacity ?? null;

		return {
			open: isOpen(event, new Date()),
			pizza: event.rsvp.pizza,
			going,
			slices,
			full: capacity !== null && going >= capacity
		};
	} catch (err) {
		// the event page is still worth showing without its rsvp card
		console.error('Could not load rsvp state:', err);
		return null;
	}
};

export const load: PageServerLoad = async ({ params }) => {
	try {
		const { eventID } = params;
		const event = await eventController.getEventsByEventSlug(eventID);
		const group = await groupController.getGroupByName(event.group);
		const users = await userController.getAllUsersByGroup(group?.group);

		return {
			event,
			group,
			users,
			preview: linkPreview(event),
			rsvp: await rsvpCard(eventID)
		};
	} catch {
		throw error(404, 'Event Not Found');
	}
};

const STATUS_CODES: Record<Exclude<RegisterResult['status'], 'sent'>, number> = {
	invalid: 400,
	closed: 410,
	full: 409,
	busy: 429,
	email_failed: 502
};

export const actions: Actions = {
	rsvp: async ({ request, params, url }) => {
		const data = await request.formData();
		const field = (name: string) => {
			const value = data.get(name);
			return typeof value === 'string' ? value : null;
		};

		const result = await register(rsvpDeps(url.origin), params.eventID, {
			email: field('email'),
			slices: field('slices'),
			honeypot: field('website')
		});

		if (result.status === 'sent') return { rsvp: result };

		// hand the typed values back so a typo doesn't mean starting over
		return fail(STATUS_CODES[result.status], {
			rsvp: result,
			email: field('email'),
			slices: field('slices')
		});
	}
};
