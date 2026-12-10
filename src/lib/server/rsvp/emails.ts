import { createEvent } from 'ics';
import { EVENT_TIME_ZONE } from '$lib/utils/event-dates';
import type { EmailAttachment, EmailMessage } from '$lib/server/email/mailer';
import type { RsvpEvent } from './types';

/**
 * Every email the rsvp flow sends. Plain text is the real content; the html is
 * the same words with links made clickable. Times are always New Orleans time:
 * the server runs in UTC, and a 6pm meetup is midnight there.
 */

const escapeHtml = (s: string) =>
	s
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');

const day = (d: Date) =>
	d.toLocaleDateString('en-US', {
		timeZone: EVENT_TIME_ZONE,
		weekday: 'long',
		month: 'long',
		day: 'numeric'
	});

const time = (d: Date) =>
	d.toLocaleTimeString('en-US', { timeZone: EVENT_TIME_ZONE, hour: 'numeric', minute: '2-digit' });

export const formatWhen = (event: Pick<RsvpEvent, 'start' | 'end'>) => {
	const start = new Date(event.start);
	const end = new Date(event.end);
	return day(start) === day(end)
		? `${day(start)}, ${time(start)} – ${time(end)}`
		: `${day(start)}, ${time(start)} – ${day(end)}, ${time(end)}`;
};

export const formatWhere = (event: Pick<RsvpEvent, 'location'>) => {
	const { name, street, city, state, zip } = event.location;
	return [name, [street, city, state, zip].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
};

const slicesLine = (slices: number | null) =>
	slices === null
		? "You didn't say how many slices you want."
		: `You asked for ${slices} ${slices === 1 ? 'slice' : 'slices'} of pizza.`;

/** Paragraphs in, both bodies out. A paragraph may hold one {link}. */
type Paragraph = string | { text: string; href: string };

const render = (paragraphs: Paragraph[]) => ({
	text: paragraphs.map((p) => (typeof p === 'string' ? p : `${p.text}\n${p.href}`)).join('\n\n'),
	html: [
		'<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#24072F;max-width:560px">',
		...paragraphs.map((p) =>
			typeof p === 'string'
				? `<p>${escapeHtml(p).replaceAll('\n', '<br>')}</p>`
				: `<p><a href="${escapeHtml(p.href)}" style="color:#7c3aed;font-weight:600">${escapeHtml(p.text)}</a></p>`
		),
		'</div>'
	].join('\n')
});

export const calendarAttachment = (event: RsvpEvent, eventUrl: string): EmailAttachment | null => {
	const { error, value } = createEvent({
		uid: `${event.slug}@noladevs.org`,
		start: new Date(event.start).getTime(),
		end: new Date(event.end).getTime(),
		startInputType: 'utc',
		endInputType: 'utc',
		title: event.meetupName,
		description: `Hosted by ${event.groupName}\n\n${eventUrl}`,
		location: formatWhere(event),
		url: eventUrl
	});

	if (error || !value) {
		console.error('Could not build calendar invite:', error);
		return null;
	}

	return { filename: 'event.ics', content: value, contentType: 'text/calendar' };
};

type LinkEmailInput = {
	to: string;
	event: RsvpEvent;
	slices: number | null;
	manageUrl: string;
	eventUrl: string;
	/** a fresh registration, rather than someone asking for their link again */
	isNew: boolean;
};

export const linkEmail = ({
	to,
	event,
	slices,
	manageUrl,
	eventUrl,
	isNew
}: LinkEmailInput): EmailMessage => {
	const attachment = calendarAttachment(event, eventUrl);

	const body = render([
		isNew
			? `You're registered for ${event.meetupName}, hosted by ${event.groupName}.`
			: `Here's your link for ${event.meetupName}, hosted by ${event.groupName}. It replaces any link we sent before.`,
		`${formatWhen(event)}\n${formatWhere(event)}`,
		...(event.rsvp?.pizza ? [slicesLine(slices)] : []),
		{ text: 'Change your RSVP or cancel', href: manageUrl },
		'That link is the only key to your registration, so keep it to yourself. Lost it? Register again with the same email and we will send a new one.',
		{ text: 'Event details', href: eventUrl }
	]);

	return {
		to,
		subject: isNew ? `You're in: ${event.meetupName}` : `Your link for ${event.meetupName}`,
		...body,
		replyTo: event.replyTo,
		attachments: attachment ? [attachment] : undefined
	};
};

export const cancellationEmail = (
	to: string,
	event: RsvpEvent,
	reason: string | null
): EmailMessage => ({
	to,
	subject: `Cancelled: ${event.meetupName}`,
	...render([
		`${event.meetupName}, hosted by ${event.groupName}, has been cancelled.`,
		`It was planned for ${formatWhen(event)} at ${formatWhere(event)}.`,
		...(reason ? [`From the organizers: ${reason}`] : []),
		"You registered on noladevs.org, so we're letting you know. There's nothing you need to do."
	]),
	replyTo: event.replyTo
});
