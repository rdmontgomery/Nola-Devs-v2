import mongoose, { model, Schema } from 'mongoose';

/**
 * One person's registration for one event. There are no accounts: the secret
 * in the manage link emailed to them is the only credential, and only its hash
 * is stored here. Re-sending the link mints a new secret, so an old link dies.
 */
const rsvpSchema = new Schema({
	eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
	email: { type: String, required: true, lowercase: true, trim: true },
	// null means they didn't say, which is different from 0
	slices: { type: Number, required: false, default: null, min: 0 },
	tokenHash: { type: String, required: true, unique: true },
	// first time the manage link was opened. advisory: a mail scanner that
	// prefetches links can set it too
	confirmedAt: { type: Date, required: false },
	// when the last link went out, so the form can't be used to flood an inbox
	lastEmailedAt: { type: Date, required: false },
	createdAt: { type: Date, required: true },
	// copied from the event, so an rsvp leaves with the event it belongs to
	expireAt: { type: Date, required: true }
});

// one registration per address per event, which also makes "register again"
// the same thing as "send me my link again"
rsvpSchema.index({ eventId: 1, email: 1 }, { unique: true });
rsvpSchema.index({ eventId: 1, createdAt: 1 });
rsvpSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const RsvpModel = mongoose.models.Rsvp || model('Rsvp', rsvpSchema);

export default RsvpModel;
