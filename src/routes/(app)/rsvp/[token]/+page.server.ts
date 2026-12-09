import { fail } from '@sveltejs/kit';
import { formatWhen, formatWhere } from '$lib/server/rsvp/emails';
import { cancelRsvp, openManageLink, rsvpDeps, updateSlices } from '$lib/server/rsvp';
import type { Actions, PageServerLoad } from './$types';

/**
 * The page behind the link in an rsvp email. The token in the URL is the whole
 * credential, so it must not leak: no referrer to other sites, nothing cached,
 * nothing indexed.
 *
 * `same-origin`, not `no-referrer`: under no-referrer browsers send
 * `Origin: null` on a plain form post, and the origin check in hooks would
 * refuse every save and cancel made before the page's js loads.
 *
 * Opening it changes nothing but `confirmedAt`. Every real change is a POST,
 * so a mail scanner that follows the link can't cancel anyone.
 */

const PRIVATE_HEADERS = {
	'referrer-policy': 'same-origin',
	'cache-control': 'private, no-store',
	'x-robots-tag': 'noindex'
};

export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
	setHeaders(PRIVATE_HEADERS);

	const view = await openManageLink(rsvpDeps(url.origin), params.token);
	if (!view) return { found: false as const };

	const { event, rsvp, editable } = view;
	return {
		found: true as const,
		editable,
		event: {
			slug: event.slug,
			meetupName: event.meetupName,
			groupName: event.groupName,
			when: formatWhen(event),
			where: formatWhere(event),
			pizza: Boolean(event.rsvp?.pizza)
		},
		rsvp: { email: rsvp.email, slices: rsvp.slices }
	};
};

const field = (data: FormData, name: string) => {
	const value = data.get(name);
	return typeof value === 'string' ? value : null;
};

export const actions: Actions = {
	update: async ({ params, request, url, setHeaders }) => {
		setHeaders(PRIVATE_HEADERS);
		const result = await updateSlices(
			rsvpDeps(url.origin),
			params.token,
			field(await request.formData(), 'slices')
		);
		return result.status === 'updated' ? { result } : fail(400, { result });
	},

	cancel: async ({ params, url, setHeaders }) => {
		setHeaders(PRIVATE_HEADERS);
		const result = await cancelRsvp(rsvpDeps(url.origin), params.token);
		return result.status === 'cancelled' ? { result } : fail(400, { result });
	}
};
