<script lang="ts">
	import { resolve } from '$app/paths';
	import avatar from '#lib/assets/125743117.webp';

	interface DependencyCredit {
		name: string;
		role: string;
		description: string;
		license: string;
		url: string;
	}

	const developer = {
		description:
			'Most of the code in the project you see here was written by AI, my role was limited to auditing the generated code, spotting mistakes, fixing errors, debugging and ensuring that the code functions as intended according to the initial requirements.',
		ctaText: 'See me more here ↓',
		avatarUrl: avatar,
		websiteUrl: 'https://bagassatriapambudi.github.io/'
	};

	const dependencies: DependencyCredit[] = [
		{
			name: 'HTML5 Canvas & PDF 1.4 Writer',
			role: 'Client-Side Rendering & PDF Engine',
			description:
				'All cropping, edge flood-fill background replacement, two-sided hair edge matting, halo removal (defringe), edge shifting, manual touch-up brush masking, color grading, 300 DPI sheet packing, and exact millimeter-scale PDF export run natively in browser memory with zero external image libraries.',
			license: 'Built-in Web API / MIT',
			url: 'https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API'
		},
		{
			name: 'SvelteKit & Svelte 5',
			role: 'Application Framework',
			description:
				'Provides fine-grained reactivity so framing, background sliders, and print sheet previews update smoothly without lag.',
			license: 'MIT',
			url: 'https://svelte.dev'
		},
		{
			name: 'Tailwind CSS',
			role: 'UI Styling',
			description:
				'Utility-first CSS framework powering the clean, responsive workspace and print-sheet controls.',
			license: 'MIT',
			url: 'https://tailwindcss.com'
		}
	];
</script>

<div class="mx-auto max-w-4xl px-4 py-10">
	<header class="mb-8">
		<h1 class="text-3xl font-bold tracking-tight text-slate-900">About IDPhotoSheet</h1>
		<p class="mt-2 text-base text-slate-600">
			A fast, privacy-first ID &amp; passport photo maker and print sheet generator that runs
			entirely in your browser.
		</p>
	</header>

	<section class="mb-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
		<h2 class="text-lg font-semibold text-slate-900">How It Works &amp; Key Features</h2>
		<p class="mt-2 text-sm leading-relaxed text-slate-600">
			Personal portraits and ID photos are sensitive documents. Unlike online photo booths that
			require uploading your face to a remote server, <strong>IDPhotoSheet</strong> performs every
			step locally in browser memory — zero uploads, zero watermarks, zero storage.
		</p>

		<div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
			<div class="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">Global &amp; Indonesian Sizes</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Ready-made presets for 2×3, 3×4, 4×6 cm, EU/UK/Schengen 35×45 mm, US 2×2 in, China,
					Canada, digital avatars, and custom millimeter dimensions.
				</p>
			</div>

			<div class="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">
					Biometric Guides, Matting &amp; Touch-Up Brush
				</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Align eyes and head height using overlay guides, then swap plain backgrounds to Red, Blue,
					Navy, White, Gray, Custom, or Transparent PNG with eyedropper sampling, two-sided hair
					edge matting, halo removal, edge shift, and non-destructive Restore/Erase touch-up brushes
					that stay aligned across crops, rotations, and 300 DPI exports.
				</p>
			</div>

			<div class="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">Mix-and-Match Print Sheets</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Pack multiple sizes and multiple people onto one 4R, 5R, A6, A5, A4, or US Letter sheet
					with customizable margins, gaps, and cut guides.
				</p>
			</div>

			<div class="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
				<h3 class="text-sm font-semibold text-slate-900">True-Scale PDF &amp; 300 DPI Export</h3>
				<p class="mt-1 text-xs leading-relaxed text-slate-600">
					Download single photos as JPG/PNG or ready-to-print sheets as PDF, JPG, or PNG with exact
					physical dimensions for printing at 100% scale.
				</p>
			</div>
		</div>
	</section>

	<section class="mb-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
		<h2 class="text-lg font-semibold text-slate-900">Open-Source Credits &amp; Tech</h2>
		<p class="mt-1 text-sm text-slate-600">
			Built with lightweight, zero-bloat web standards and open-source frameworks:
		</p>

		<div class="mt-5 divide-y divide-slate-100">
			{#each dependencies as dep (dep.name)}
				<div class="py-4 first:pt-0 last:pb-0">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<a
								href={dep.url}
								target="_blank"
								rel="noopener noreferrer"
								class="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
							>
								{dep.name}
							</a>
							<span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
								{dep.role}
							</span>
						</div>
						<span class="text-xs text-slate-400">License: {dep.license}</span>
					</div>
					<p class="mt-1.5 text-sm leading-relaxed text-slate-600">
						{dep.description}
					</p>
				</div>
			{/each}
		</div>
	</section>

	<section class="mb-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
		<h2 class="text-lg font-semibold text-slate-900">About Me</h2>

		<div class="mt-4 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
			<div
				class="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-xs"
			>
				<img src={developer.avatarUrl} alt="developer" class="h-full w-full object-cover" />
			</div>

			<div class="flex-1 text-center sm:text-left">
				<p class="text-sm leading-relaxed text-slate-600">
					{developer.description}
				</p>

				<p class="mt-3 text-xs font-medium text-slate-500">
					{developer.ctaText}
				</p>

				<div class="mt-2.5 flex flex-wrap justify-center gap-2.5 sm:justify-start">
					<a
						href={developer.websiteUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-slate-800"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-4 w-4"
							aria-hidden="true"
						>
							<circle cx="12" cy="12" r="10" />
							<path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
							<path d="M2 12h20" />
						</svg>
						<span>Visit My Links</span>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-3.5 w-3.5 opacity-75"
							aria-hidden="true"
						>
							<path d="M15 3h6v6" />
							<path d="M10 14 21 3" />
							<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
						</svg>
					</a>
				</div>
			</div>
		</div>
	</section>

	<div>
		<a
			href={resolve('/')}
			class="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
		>
			<span>← Back to Studio</span>
		</a>
	</div>
</div>
