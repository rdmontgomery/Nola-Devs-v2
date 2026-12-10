import { describe, expect, it } from 'vitest';
import { signSlackRequest, verifySlackSignature, MAX_SKEW_SECONDS } from './slack-signature';

// the worked example from slack's docs, so we know we match their algorithm and
// not just our own reimplementation of it
// https://api.slack.com/authentication/verifying-requests-from-slack
const DOCS = {
	secret: '8f742231b10e8888abcd99yyyzzz85a5',
	timestamp: '1531420618',
	body: 'token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V&channel_name=foobar&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect&text=&response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c',
	signature: 'v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503'
};

const valid = (overrides = {}) => ({
	secret: DOCS.secret,
	timestamp: DOCS.timestamp,
	signature: DOCS.signature,
	body: DOCS.body,
	now: Number(DOCS.timestamp),
	...overrides
});

describe('verifySlackSignature', () => {
	it("matches slack's documented example", () => {
		expect(signSlackRequest(DOCS.secret, DOCS.timestamp, DOCS.body)).toBe(DOCS.signature);
		expect(verifySlackSignature(valid())).toEqual({ ok: true });
	});

	it('rejects a tampered body', () => {
		const body = DOCS.body.replace('roadrunner', 'coyote');
		expect(verifySlackSignature(valid({ body }))).toMatchObject({ ok: false });
	});

	it('rejects the wrong secret', () => {
		expect(verifySlackSignature(valid({ secret: 'nope' }))).toMatchObject({ ok: false });
	});

	it('rejects missing headers', () => {
		expect(verifySlackSignature(valid({ signature: null }))).toMatchObject({ ok: false });
		expect(verifySlackSignature(valid({ timestamp: null }))).toMatchObject({ ok: false });
	});

	it('rejects a signature of the wrong length without throwing', () => {
		expect(verifySlackSignature(valid({ signature: 'v0=abc' }))).toMatchObject({ ok: false });
	});

	it('rejects replays outside the skew window, either direction', () => {
		const ts = Number(DOCS.timestamp);
		expect(verifySlackSignature(valid({ now: ts + MAX_SKEW_SECONDS }))).toEqual({ ok: true });
		expect(verifySlackSignature(valid({ now: ts + MAX_SKEW_SECONDS + 1 }))).toMatchObject({
			ok: false,
			reason: 'stale timestamp'
		});
		expect(verifySlackSignature(valid({ now: ts - MAX_SKEW_SECONDS - 1 }))).toMatchObject({
			ok: false
		});
	});

	it('rejects a non-numeric timestamp', () => {
		expect(verifySlackSignature(valid({ timestamp: '15314e6' }))).toMatchObject({ ok: false });
	});
});
