<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const emails = $derived(data.rsvps.map((r) => r.email).join(', '));
	let copied = $state(false);

	const copyEmails = async () => {
		await navigator.clipboard.writeText(emails);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	};

	const stats = $derived([
		{
			label: 'Going',
			value: data.event.capacity
				? `${data.summary.going} / ${data.event.capacity}`
				: data.summary.going
		},
		{ label: 'Opened their link', value: data.summary.confirmed },
		...(data.event.pizza
			? [
					{ label: 'Slices asked for', value: data.summary.slices },
					{ label: "Didn't say", value: data.summary.noAnswer },
					{ label: 'Pies, at 8 slices', value: data.pies }
				]
			: [])
	]);

	const card =
		'bg-white dark:bg-primary-dark border border-violet-200 dark:border-violet-950/50 shadow rounded-lg p-6';
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
	<meta name="referrer" content="same-origin" />
</svelte:head>

<div class="flex flex-col gap-6 flex-1 text-[#24072F] dark:text-violet-100">
	<header>
		<p class="text-sm text-gray-600 dark:text-violet-300">
			Organizer view · {data.event.groupName}
		</p>
		<h1 class="text-2xl md:text-3xl font-bold">{data.event.meetupName}</h1>
		<p class="text-gray-700 dark:text-violet-200 mt-1">{data.event.when} · {data.event.where}</p>
		<p class="text-xs text-gray-500 dark:text-violet-400 mt-2">
			Anyone with this page's link can see these emails. Share it only with co-organizers.
		</p>
	</header>

	<section class="grid grid-cols-2 md:grid-cols-5 gap-3">
		{#each stats as stat (stat.label)}
			<div class="{card} !p-4">
				<p class="text-2xl font-bold">{stat.value}</p>
				<p class="text-xs text-gray-600 dark:text-violet-300">{stat.label}</p>
			</div>
		{/each}
	</section>

	{#if data.event.pizza && data.summary.noAnswer}
		<p class="text-sm text-gray-700 dark:text-violet-200">
			The pie count only covers people who answered. {data.summary.noAnswer}
			{data.summary.noAnswer === 1 ? 'person' : 'people'} didn't say, so budget for them however hungry
			you think they'll be.
		</p>
	{/if}

	<section class="{card} flex flex-col gap-4">
		<div class="flex items-center justify-between gap-4">
			<h2 class="font-semibold text-lg">Registrations</h2>
			{#if data.rsvps.length}
				<button
					type="button"
					onclick={copyEmails}
					class="rounded-lg border border-violet-300 px-3 py-1.5 text-sm hover:bg-violet-50 dark:border-violet-800 dark:hover:bg-violet-950"
				>
					{copied ? 'Copied' : 'Copy all emails'}
				</button>
			{/if}
		</div>

		{#if !data.rsvps.length}
			<p class="text-sm text-gray-600 dark:text-violet-300">
				Nobody yet. Share <a class="text-violet-600 hover:underline" href="/event/{data.event.slug}"
					>the event page</a
				>.
			</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="w-full text-sm text-left">
					<thead class="text-xs uppercase text-gray-500 dark:text-violet-400">
						<tr>
							<th class="py-2 pr-4">Email</th>
							{#if data.event.pizza}<th class="py-2 pr-4">Slices</th>{/if}
							<th class="py-2 pr-4">Opened link</th>
							<th class="py-2">Registered</th>
						</tr>
					</thead>
					<tbody>
						{#each data.rsvps as r (r.email)}
							<tr class="border-t border-violet-100 dark:border-violet-950">
								<td class="py-2 pr-4 break-all">{r.email}</td>
								{#if data.event.pizza}
									<td class="py-2 pr-4">{r.slices ?? '–'}</td>
								{/if}
								<td class="py-2 pr-4">{r.confirmed ? '✓' : ''}</td>
								<td class="py-2 whitespace-nowrap">{r.registeredAt}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
</div>
