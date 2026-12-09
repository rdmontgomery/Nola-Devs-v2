import mongoose from 'mongoose';
import EventModel from '$lib/db/models/events.model';
import GroupModel from '$lib/db/models/groups.model';
import RsvpModel from '$lib/db/models/rsvps.model';
import { normalizeEmail } from './service';
import { DuplicateRsvpError, type RsvpEvent, type RsvpRecord, type RsvpStore } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

const EVENT_FIELDS = 'meetupName groupName groupSlug start end expireAt location rsvp eventSlug';

const groupReplyTo = async (groupSlug?: string) => {
	if (!groupSlug) return undefined;
	const group = await GroupModel.findOne({ slug: groupSlug }, 'links').lean<any>();
	// links is a mongoose Map, which lean hands back as a plain object. resend
	// refuses the whole email over a bad reply-to, so anything odd is dropped
	const raw = String(group?.links?.email ?? '').replace(/^mailto:/i, '');
	return normalizeEmail(raw) ?? undefined;
};

/**
 * An event document (lean or not) as the rsvp flow sees it. Exported for the
 * eventbot, which holds the document it just deleted and nothing else.
 */
export const toRsvpEvent = async (doc: any): Promise<RsvpEvent> => {
	const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
	return {
		id: String(plain._id),
		slug: plain.eventSlug,
		meetupName: plain.meetupName,
		groupName: plain.groupName,
		start: plain.start,
		end: plain.end,
		expireAt: plain.expireAt,
		location: plain.location,
		rsvp: plain.rsvp,
		replyTo: await groupReplyTo(plain.groupSlug)
	};
};

const toRecord = (doc: any): RsvpRecord => ({
	id: String(doc._id),
	eventId: String(doc.eventId),
	email: doc.email,
	slices: doc.slices ?? null,
	tokenHash: doc.tokenHash,
	confirmedAt: doc.confirmedAt ?? undefined,
	lastEmailedAt: doc.lastEmailedAt ?? undefined,
	createdAt: doc.createdAt,
	expireAt: doc.expireAt
});

const eventOrNull = async (query: Promise<any>) => {
	const doc = await query;
	return doc ? toRsvpEvent(doc) : null;
};

const isObjectId = (id: string) => mongoose.isValidObjectId(id);

export const mongoRsvpStore: RsvpStore = {
	findEventBySlug: (slug) =>
		eventOrNull(EventModel.findOne({ eventSlug: slug }, EVENT_FIELDS).lean().exec()),

	findEventByOrganizerHash: (hash) =>
		eventOrNull(EventModel.findOne({ organizerTokenHash: hash }, EVENT_FIELDS).lean().exec()),

	findEventById: async (id) =>
		isObjectId(id) ? eventOrNull(EventModel.findById(id, EVENT_FIELDS).lean().exec()) : null,

	async findRsvp(eventId, email) {
		const doc = await RsvpModel.findOne({ eventId, email }).lean();
		return doc ? toRecord(doc) : null;
	},

	async findRsvpByTokenHash(hash) {
		const doc = await RsvpModel.findOne({ tokenHash: hash }).lean();
		return doc ? toRecord(doc) : null;
	},

	async createRsvp(rsvp) {
		try {
			return toRecord(await RsvpModel.create(rsvp));
		} catch (err: any) {
			// the (eventId, email) index. a tokenHash collision would need a 256-bit coincidence
			if (err?.code === 11000) throw new DuplicateRsvpError();
			throw err;
		}
	},

	async updateRsvp(id, patch) {
		await RsvpModel.updateOne({ _id: id }, { $set: patch });
	},

	async deleteRsvp(id) {
		await RsvpModel.deleteOne({ _id: id });
	},

	countRsvps: (eventId, since) =>
		RsvpModel.countDocuments(since ? { eventId, createdAt: { $gte: since } } : { eventId }),

	async listRsvps(eventId) {
		const docs = await RsvpModel.find({ eventId }).sort({ createdAt: 1 }).lean();
		return docs.map(toRecord);
	},

	async deleteRsvpsForEvent(eventId) {
		await RsvpModel.deleteMany({ eventId });
	}
};
