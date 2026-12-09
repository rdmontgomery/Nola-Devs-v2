import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Slack signs every request it sends us. Without checking that signature,
 * anyone who finds `/api/slack/*` can create or cancel events by posting a
 * payload shaped like Slack's.
 *
 * https://api.slack.com/authentication/verifying-requests-from-slack
 */

/** Slack's own recommendation: reject anything older than five minutes, to stop replays. */
export const MAX_SKEW_SECONDS = 60 * 5;

type VerifyInput = {
	secret: string;
	/** `X-Slack-Request-Timestamp`, unix seconds */
	timestamp: string | null;
	/** `X-Slack-Signature`, `v0=<hex>` */
	signature: string | null;
	/** the raw request body, exactly as received */
	body: string;
	/** unix seconds, injectable for tests */
	now?: number;
};

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export const signSlackRequest = (secret: string, timestamp: string, body: string) =>
	'v0=' + createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex');

export const verifySlackSignature = ({
	secret,
	timestamp,
	signature,
	body,
	now = Math.floor(Date.now() / 1000)
}: VerifyInput): VerifyResult => {
	if (!timestamp || !signature) return { ok: false, reason: 'missing signature headers' };

	const ts = Number(timestamp);
	if (!Number.isInteger(ts)) return { ok: false, reason: 'malformed timestamp' };
	if (Math.abs(now - ts) > MAX_SKEW_SECONDS) return { ok: false, reason: 'stale timestamp' };

	const expected = Buffer.from(signSlackRequest(secret, timestamp, body));
	const received = Buffer.from(signature);

	// timingSafeEqual throws on unequal lengths, and a length mismatch leaks nothing
	if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
		return { ok: false, reason: 'signature mismatch' };
	}

	return { ok: true };
};
