<script lang="ts">
	import { enhance } from '$app/forms';
	import { MAX_SLICES } from '$lib/rsvp';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const result = $derived(form?.result);
	const cancelledFrom = $derived(result?.status === 'cancelled' ? result.event : null);
	const sliceOptions = Array.from({ length: MAX_SLICES + 1 }, (_, n) => n);

	let confirmingCancel = $state(false);

	const card =
		'bg-white dark:bg-primary-dark border border-violet-200 dark:border-violet-950/50 shadow rounded-lg p-6 flex flex-col gap-4 max-w-xl';
	const button = 'rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-60';
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
	<meta name="referrer" content="same-origin" />
</svelte:head>

<div class="flex flex-col gap-6 flex-1 text-[#24072F] dark:text-violet-100">
	{#if cancelledFrom}
		<section class={card}>
			<h1 class="text-2xl font-bold">You're off the list</h1>
			<p class="text-gray-700 dark:text-violet-200">
				Your registration for {cancelledFrom.meetupName} is cancelled. Changed your mind again? You can
				register from the event page any time before it ends.
			</p>
			<a href="/event/{cancelledFrom.slug}" class="text-violet-600 hover:underline font-medium"
				>Back to the event →</a
			>
		</section>
	{:else if !data.found}
		<section class={card}>
			<h1 class="text-2xl font-bold">This link doesn't work anymore</h1>
			<p class="text-gray-700 dark:text-violet-200">
				It may have been replaced by a newer one, or the registration was cancelled, or the event is
				over. To get a fresh link, go back to the event page and register again with the same email.
			</p>
			<a href="/" class="text-violet-600 hover:underline font-medium">Find the event →</a>
		</section>
	{:else}
		<section class={card}>
			<div>
				<p class="text-sm text-gray-600 dark:text-violet-300">{data.event.groupName}</p>
				<h1 class="text-2xl font-bold">{data.event.meetupName}</h1>
				<p class="text-gray-700 dark:text-violet-200 mt-2">{data.event.when}</p>
				<p class="text-gray-700 dark:text-violet-200">{data.event.where}</p>
			</div>

			<p class="text-sm">
				You're registered as <span class="font-medium break-all">{data.rsvp.email}</span>.
			</p>

			{#if result?.status === 'updated'}
				<p role="status" class="text-sm text-green-700 dark:text-green-300">Saved.</p>
			{:else if result?.status === 'invalid'}
				<p role="alert" class="text-sm text-red-700 dark:text-red-300">{result.message}</p>
			{:else if result?.status === 'closed'}
				<p role="alert" class="text-sm text-red-700 dark:text-red-300">
					This event is over, so the registration can't change.
				</p>
			{/if}

			{#if !data.editable}
				<p class="text-sm text-gray-600 dark:text-violet-300">
					This event is over or no longer taking registrations, so there's nothing to change.
				</p>
			{:else}
				{#if data.event.pizza}
					<form method="POST" action="?/update" use:enhance class="flex items-end gap-3">
						<label class="flex flex-col gap-1 text-sm">
							Slices of pizza
							<select
								name="slices"
								value={data.rsvp.slices === null ? '' : String(data.rsvp.slices)}
								class="rounded-lg border border-violet-200 bg-gray-50 p-2 text-sm text-gray-900 dark:border-violet-900 dark:bg-gray-800 dark:text-white"
							>
								<option value="">Not sure</option>
								{#each sliceOptions as n (n)}
									<option value={String(n)}>{n === 0 ? 'None for me' : n}</option>
								{/each}
							</select>
						</label>
						<button type="submit" class="{button} bg-violet-600 text-white hover:bg-violet-700"
							>Save</button
						>
					</form>
				{/if}

				<div class="border-t border-violet-200 dark:border-violet-900 pt-4">
					{#if !confirmingCancel}
						<button
							type="button"
							onclick={() => (confirmingCancel = true)}
							class="{button} border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
						>
							I can't make it
						</button>
					{:else}
						<form
							method="POST"
							action="?/cancel"
							use:enhance
							class="flex flex-wrap items-center gap-3"
						>
							<span class="text-sm">Cancel your registration?</span>
							<button type="submit" class="{button} bg-red-600 text-white hover:bg-red-700"
								>Yes, cancel it</button
							>
							<button
								type="button"
								onclick={() => (confirmingCancel = false)}
								class="{button} text-gray-700 hover:underline dark:text-violet-200"
								>Never mind</button
							>
						</form>
					{/if}
				</div>
			{/if}

			<a href="/event/{data.event.slug}" class="text-sm text-violet-600 hover:underline"
				>Event details →</a
			>
		</section>
	{/if}
</div>
