import type { EventRsvpSettings } from '$lib/types/event.d.ts';
import type { EventLocation } from '$lib/types/event-location.d.ts';

/** The slice of an event the rsvp flow needs, with its id and its group's contact address. */
export type RsvpEvent = {
	id: string;
	slug: string;
	meetupName: string;
	groupName: string;
	start: Date;
	end: Date;
	expireAt?: Date;
	location: EventLocation;
	rsvp?: EventRsvpSettings;
	/** the group's email link, so a reply reaches its organizers rather than a no-reply */
	replyTo?: string;
};

export type RsvpRecord = {
	id: string;
	eventId: string;
	email: string;
	slices: number | null;
	tokenHash: string;
	confirmedAt?: Date;
	lastEmailedAt?: Date;
	createdAt: Date;
	expireAt: Date;
};

export type RsvpSummary = {
	/** registrations */
	going: number;
	/** of those, how many opened their link */
	confirmed: number;
	/** slices asked for, across everyone who answered */
	slices: number;
	/** registrations that didn't say how many slices */
	noAnswer: number;
};

/** Thrown by `createRsvp` when this address already has a registration for this event. */
export class DuplicateRsvpError extends Error {
	constructor() {
		super('duplicate rsvp');
		this.name = 'DuplicateRsvpError';
	}
}

export interface RsvpStore {
	findEventBySlug(slug: string): Promise<RsvpEvent | null>;
	findEventByOrganizerHash(hash: string): Promise<RsvpEvent | null>;
	findEventById(id: string): Promise<RsvpEvent | null>;
	findRsvp(eventId: string, email: string): Promise<RsvpRecord | null>;
	findRsvpByTokenHash(hash: string): Promise<RsvpRecord | null>;
	createRsvp(rsvp: Omit<RsvpRecord, 'id'>): Promise<RsvpRecord>;
	updateRsvp(
		id: string,
		patch: Partial<Pick<RsvpRecord, 'slices' | 'tokenHash' | 'confirmedAt' | 'lastEmailedAt'>>
	): Promise<void>;
	deleteRsvp(id: string): Promise<void>;
	countRsvps(eventId: string, since?: Date): Promise<number>;
	listRsvps(eventId: string): Promise<RsvpRecord[]>;
	deleteRsvpsForEvent(eventId: string): Promise<void>;
}
