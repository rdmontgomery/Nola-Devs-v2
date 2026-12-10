<script lang="ts">
	import { enhance } from '$app/forms';
	import { MAX_SLICES } from '$lib/rsvp';

	type CardState = {
		open: boolean;
		pizza: boolean;
		going: number;
		slices: number;
		full: boolean;
	};

	type ActionResult = {
		rsvp?: { status: string; email?: string; message?: string };
		email?: string | null;
		slices?: string | null;
	} | null;

	let { rsvp, form }: { rsvp: CardState; form: ActionResult } = $props();

	let submitting = $state(false);

	const result = $derived(form?.rsvp);
	const sliceOptions = Array.from({ length: MAX_SLICES + 1 }, (_, n) => n);
</script>

<section
	id="rsvp"
	class="bg-white dark:bg-primary-dark border border-violet-200 dark:border-violet-950/50 shadow rounded-lg p-6 flex flex-col gap-4"
>
	<h3
		class="font-semibold text-lg border-b border-violet-200 text-[#24072F] dark:text-violet-100 pb-4"
	>
		RSVP
	</h3>

	<p class="text-sm text-gray-800 dark:text-violet-200">
		<span class="font-semibold">{rsvp.going}</span>
		{rsvp.going === 1 ? 'person' : 'people'} going
		{#if rsvp.pizza}
			<br />🍕 <span class="font-semibold">{rsvp.slices}</span>
			{rsvp.slices === 1 ? 'slice' : 'slices'} claimed
		{/if}
	</p>

	{#if result?.status === 'sent'}
		<div
			role="status"
			class="rounded-lg border border-green-300 bg-green-50 p-3 text-sm text-green-800 dark:border-green-700 dark:bg-green-900/30 dark:text-green-200"
		>
			Check your inbox at <span class="font-medium break-all">{result.email}</span>. The link in it
			lets you change your slices or cancel.
		</div>
	{:else if !rsvp.open}
		<p class="text-sm text-gray-600 dark:text-violet-300">Registration is closed.</p>
	{:else}
		{#if rsvp.full}
			<p class="text-sm text-amber-700 dark:text-amber-300">
				This event is full. Already registered? Enter your email and we'll resend your link.
			</p>
		{/if}

		{#if result && result.status !== 'sent'}
			<div
				role="alert"
				class="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-700 dark:bg-red-900/30 dark:text-red-200"
			>
				{#if result.status === 'invalid'}
					{result.message}
				{:else if result.status === 'full'}
					Sorry, this event just filled up.
				{:else if result.status === 'busy'}
					Lots of people registering right now. Give it a minute and try again.
				{:else if result.status === 'email_failed'}
					We couldn't send the email to {result.email}. Try again in a minute.
				{:else}
					Registration is closed.
				{/if}
			</div>
		{/if}

		<form
			method="POST"
			action="?/rsvp"
			class="flex flex-col gap-3"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
				};
			}}
		>
			<label class="flex flex-col gap-1 text-sm text-gray-800 dark:text-violet-200">
				Email
				<input
					type="email"
					name="email"
					required
					autocomplete="email"
					value={form?.email ?? ''}
					placeholder="you@example.com"
					class="rounded-lg border border-violet-200 bg-gray-50 p-2 text-sm text-gray-900 placeholder:text-gray-400 dark:border-violet-900 dark:bg-gray-800 dark:text-white dark:placeholder:text-gray-500"
				/>
			</label>

			{#if rsvp.pizza}
				<label class="flex flex-col gap-1 text-sm text-gray-800 dark:text-violet-200">
					Slices of pizza <span class="text-xs text-gray-500 dark:text-violet-400">optional</span>
					<select
						name="slices"
						value={form?.slices ?? ''}
						class="rounded-lg border border-violet-200 bg-gray-50 p-2 text-sm text-gray-900 dark:border-violet-900 dark:bg-gray-800 dark:text-white"
					>
						<option value="">Not sure</option>
						{#each sliceOptions as n (n)}
							<option value={String(n)}>{n === 0 ? 'None for me' : n}</option>
						{/each}
					</select>
				</label>
			{/if}

			<!-- people never see this; form-filling bots fill it in -->
			<div aria-hidden="true" class="absolute -left-[9999px] h-px w-px overflow-hidden">
				<label>
					Website
					<input type="text" name="website" tabindex="-1" autocomplete="off" />
				</label>
			</div>

			<button
				type="submit"
				disabled={submitting}
				class="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-60 transition-colors"
			>
				{submitting ? 'Sending…' : rsvp.full ? 'Resend my link' : "I'm in"}
			</button>

			<p class="text-xs text-gray-500 dark:text-violet-400">
				No account needed. We'll email you a link to change or cancel. Registered already? Do it
				again and we'll resend your link.
			</p>
		</form>
	{/if}
</section>
