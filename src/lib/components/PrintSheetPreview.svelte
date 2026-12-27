<script lang="ts">
	import type { CutGuideStyle, PhotoItem, PlacedPrintItem } from '../types/photo';
	import { renderPrintSheetCanvas } from '../utils/sheetLayout';

	interface Props {
		photos: PhotoItem[];
		placed: PlacedPrintItem[];
		paperWmm: number;
		paperHmm: number;
		paperName: string;
		cutGuides: CutGuideStyle;
		showFooterLabel: boolean;
	}

	let {
		photos,
		placed,
		paperWmm,
		paperHmm,
		paperName,
		cutGuides,
		showFooterLabel
	}: Props = $props();

	let canvasEl: HTMLCanvasElement | undefined = $state();
	let isRendering = $state(false);
    let renderError = $state<string | null>(null);
	let renderToken = 0;

	$effect(() => {
		const previewDpi = Math.max(60, Math.min(110, Math.round(900 / Math.max(1, Math.max(paperWmm, paperHmm) / 25.4))));
		const currentToken = ++renderToken;

		// Read reactive dependencies explicitly before async call
		const snapPhotos = photos.map((p) => ({
			...p,
			transform: { ...p.transform },
			bg: { ...p.bg },
			color: { ...p.color }
		}));
		const snapPlaced = placed.map((item) => ({ ...item }));
		const snapW = paperWmm;
		const snapH = paperHmm;
		const snapName = paperName;
		const snapGuides = cutGuides;
		const snapFooter = showFooterLabel;

		isRendering = true;
		renderError = null;
		renderPrintSheetCanvas({
			photos: snapPhotos,
			placed: snapPlaced,
			paperWmm: snapW,
			paperHmm: snapH,
			dpi: previewDpi,
			cutGuides: snapGuides,
			showFooterLabel: snapFooter,
			paperName: snapName
		})
        .then(({ canvas }) => {
            if (currentToken !== renderToken || !canvasEl) {
                canvas.width = 0;
                canvas.height = 0;
                return;
            }
            canvasEl.width = canvas.width;
            canvasEl.height = canvas.height;
            const ctx = canvasEl.getContext('2d');
            if (ctx) {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(canvas, 0, 0);
            }
            canvas.width = 0;
            canvas.height = 0;
        })
        .catch((err: unknown) => {
            if (currentToken === renderToken) {
                renderError = err instanceof Error ? err.message : 'Preview failed.';
            }
        })
        .finally(() => {
            if (currentToken === renderToken) isRendering = false;
        });
	});
</script>

<div class="relative flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-200/70 p-4 sm:p-6">
	<div class="relative max-w-full overflow-hidden rounded-sm bg-white shadow-lg ring-1 ring-slate-900/10">
		<canvas
			bind:this={canvasEl}
			class="block max-h-[60vh] w-auto max-w-full"
		></canvas>

		{#if isRendering}
			<div class="pointer-events-none absolute top-2 right-2 rounded-full bg-slate-900/75 px-2.5 py-0.5 text-[10px] font-semibold text-white">
				Updating...
			</div>
		{:else if renderError}
			<div class="pointer-events-none absolute top-2 right-2 rounded-full bg-red-600/90 px-2.5 py-0.5 text-[10px] font-semibold text-white">
				{renderError}
			</div>
		{/if}

	</div>

	<p class="mt-3 text-center text-[11px] font-medium text-slate-600 tabular-nums">
		{paperName} · {paperWmm} × {paperHmm} mm · {placed.length} photo{placed.length === 1 ? '' : 's'} placed
	</p>
</div>
