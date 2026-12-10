import connectDB from '$lib/db/connection';
import { checkOrigin, verifySlack } from '$lib/server/request-trust';
import type { Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';

const db: Handle = async ({ event, resolve }) => {
	await connectDB();
	return resolve(event);
};

// trust checks first, so a forged request never touches the database
export const handle = sequence(verifySlack, checkOrigin, db);
