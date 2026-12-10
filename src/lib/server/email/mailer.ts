import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';

/**
 * Outbound email. Resend in production, the console in dev, and a loud failure
 * when production has no key — an RSVP that silently never sends its link is
 * worse than one that says it couldn't.
 */

export type EmailAttachment = {
	filename: string;
	content: string;
	contentType: string;
};

export type EmailMessage = {
	to: string;
	subject: string;
	text: string;
	html: string;
	replyTo?: string;
	attachments?: EmailAttachment[];
};

export interface Mailer {
	send(message: EmailMessage): Promise<void>;
	/** Best effort: one bad batch shouldn't stop the rest. Reports who didn't get one. */
	sendMany(messages: EmailMessage[]): Promise<{ sent: number; failed: string[] }>;
}

export const DEFAULT_FROM = 'NOLA Devs <rsvp@noladevs.org>';

const RESEND_URL = 'https://api.resend.com';
// resend's limit for one batch call
const BATCH_SIZE = 100;

const toResend = (from: string, message: EmailMessage) => ({
	from,
	to: [message.to],
	subject: message.subject,
	text: message.text,
	html: message.html,
	...(message.replyTo ? { reply_to: message.replyTo } : {}),
	...(message.attachments?.length
		? {
				attachments: message.attachments.map((a) => ({
					filename: a.filename,
					content: Buffer.from(a.content).toString('base64'),
					content_type: a.contentType
				}))
			}
		: {})
});

export const resendMailer = (apiKey: string, from: string, fetchImpl = fetch): Mailer => {
	const post = async (path: string, body: unknown) => {
		const res = await fetchImpl(`${RESEND_URL}${path}`, {
			method: 'POST',
			headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});

		if (!res.ok) {
			throw new Error(`Resend ${path} failed: ${res.status} ${await res.text()}`);
		}
	};

	return {
		send: (message) => post('/emails', toResend(from, message)),

		async sendMany(messages) {
			let sent = 0;
			const failed: string[] = [];

			for (let i = 0; i < messages.length; i += BATCH_SIZE) {
				const chunk = messages.slice(i, i + BATCH_SIZE);
				try {
					// the batch endpoint takes no attachments, which none of these need
					await post(
						'/emails/batch',
						chunk.map((m) => toResend(from, { ...m, attachments: undefined }))
					);
					sent += chunk.length;
				} catch (err) {
					console.error('Email batch failed:', err);
					failed.push(...chunk.map((m) => m.to));
				}
			}

			return { sent, failed };
		}
	};
};

export const consoleMailer = (from: string): Mailer => {
	const log = (m: EmailMessage) =>
		console.info(
			[
				'─── email (not sent: no RESEND_API_KEY) ───',
				`From: ${from}`,
				`To: ${m.to}`,
				m.replyTo ? `Reply-To: ${m.replyTo}` : '',
				`Subject: ${m.subject}`,
				m.attachments?.length ? `Attachments: ${m.attachments.map((a) => a.filename)}` : '',
				'',
				m.text,
				'───────────────────────────────────────────'
			]
				.filter((line) => line !== '')
				.join('\n')
		);

	return {
		async send(message) {
			log(message);
		},
		async sendMany(messages) {
			messages.forEach(log);
			return { sent: messages.length, failed: [] };
		}
	};
};

const unconfiguredMailer: Mailer = {
	async send() {
		throw new Error('Email is not configured: set RESEND_API_KEY');
	},
	async sendMany(messages) {
		console.error('Email is not configured: set RESEND_API_KEY');
		return { sent: 0, failed: messages.map((m) => m.to) };
	}
};

export const getMailer = (): Mailer => {
	const from = env.EMAIL_FROM || DEFAULT_FROM;

	if (env.RESEND_API_KEY) return resendMailer(env.RESEND_API_KEY, from);
	if (dev) return consoleMailer(from);
	return unconfiguredMailer;
};
