/**
 * Makes an upcoming event that takes RSVPs, without going through Slack, and
 * prints its page and organizer links. For trying the RSVP flow locally.
 *
 *   npm run rsvp-demo            make one (a week out, with pizza, capacity 40)
 *   npm run rsvp-demo -- --clean delete every demo event and its registrations
 *
 * Set SITE_URL in .env.local if the dev server isn't on http://localhost:5173.
 */

import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';

const { MONGODB_URI, DB_NAME, SITE_URL } = process.env;
const site = (SITE_URL || 'http://localhost:5173').replace(/\/+$/, '');
const SLUG_PREFIX = 'rsvp-demo-';

await mongoose.connect(`${MONGODB_URI}${DB_NAME}`);
const db = mongoose.connection.db;

try {
	if (process.argv.includes('--clean')) {
		const demos = await db
			.collection('events')
			.find({ eventSlug: { $regex: `^${SLUG_PREFIX}` } }, { projection: { _id: 1 } })
			.toArray();
		const ids = demos.map((e) => e._id);
		const { deletedCount: rsvps } = await db
			.collection('rsvps')
			.deleteMany({ eventId: { $in: ids } });
		const { deletedCount: events } = await db
			.collection('events')
			.deleteMany({ _id: { $in: ids } });
		console.log(`Deleted ${events} demo events and ${rsvps} registrations.`);
	} else {
		// 6pm new orleans time a week from now, give or take daylight saving: close enough for a demo
		const start = new Date();
		start.setUTCDate(start.getUTCDate() + 7);
		start.setUTCHours(24, 0, 0, 0);
		const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

		// the same scheme as src/lib/server/tokens.ts
		const organizerToken = randomBytes(32).toString('base64url');
		const slug = `${SLUG_PREFIX}${Date.now()}`;

		await db.collection('events').insertOne({
			groupName: 'LacanAin Haze',
			groupSlug: 'lacanain-haze',
			meetupName: 'Does the LLM Feel Seen? OTel and the Big Other',
			description:
				'An agent reads its own traces. Is that self-knowledge, or just the Other’s ledger? Bring a laptop and an appetite.',
			start,
			end,
			expireAt: new Date(end.getTime() + 24 * 60 * 60 * 1000),
			location: {
				name: 'Scale',
				street: '612 Andrew Higgins Dr',
				city: 'New Orleans',
				state: 'LA',
				zip: '70130',
				slug: 'scale'
			},
			eventSlug: slug,
			createdAt: new Date(),
			rsvp: { enabled: true, pizza: true, capacity: 40 },
			organizerTokenHash: createHash('sha256').update(organizerToken).digest('hex')
		});

		console.log(`Event page:     ${site}/event/${slug}`);
		console.log(`Organizer page: ${site}/organize/${organizerToken}`);
		console.log(
			'Registration emails print in the dev server terminal unless RESEND_API_KEY is set.'
		);
	}
} finally {
	await mongoose.disconnect();
}
