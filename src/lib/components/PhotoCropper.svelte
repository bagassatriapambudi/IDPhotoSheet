<script lang="ts">
	import {
		makeId,
		type BrushPoint,
		type BrushStroke,
		type BrushToolMode,
		type CropTransform,
		type PhotoItem
	} from '../types/photo';
	import {
		canvasPointToImageNorm,
		computeTransformMetrics,
		loadImageElement,
		renderProcessedPhotoCanvas,
		samplePixelHexFromPhoto
	} from '../utils/photoRender';

	interface Props {
		photo: PhotoItem;
		widthMm: number;
		heightMm: number;
		showGuides: boolean;
		showOriginal: boolean;
		pickMode: boolean;
		brushMode: BrushToolMode;
		brushSizePx: number;
		onTransformChange: (patch: Partial<CropTransform>) => void;
		onSampleColor: (hex: string) => void;
		onStrokeAdd: (stroke: BrushStroke) => void;
	}

	let {
		photo,
		widthMm,
		heightMm,
		showGuides,
		showOriginal,
		pickMode,
		brushMode,
		brushSizePx,
		onTransformChange,
		onSampleColor,
		onStrokeAdd
	}: Props = $props();

	let canvasEl: HTMLCanvasElement | undefined = $state();
	let overlayCanvasEl: HTMLCanvasElement | undefined = $state();
	let loadedImg = $state<HTMLImageElement | null>(null);
	let loadError = $state<string | null>(null);

	// Pan state
	let isDragging = false;
	let dragOriginX = 0;
	let dragOriginY = 0;
	let startPanX = 0;
	let startPanY = 0;

	// Live brush stroke state
	let isDrawingStroke = false;
	let activeNormPoints: BrushPoint[] = [];
	let activeScreenPoints: BrushPoint[] = [];
	let activeNormRadius = 0.02;
	let activeBrushTool: 'restore' | 'erase' = 'restore';

	// Cursor ring state (mouse only)
	let cursorVisible = $state(false);
	let cursorX = $state(0);
	let cursorY = $state(0);

	let aspect = $derived(widthMm / Math.max(1, heightMm));
	let canBrush = $derived(
		brushMode !== 'none' && !pickMode && !showOriginal && photo.bg.preset !== 'original'
	);

	$effect(() => {
		const url = photo.originalUrl;
		let cancelled = false;
		loadError = null;

		loadImageElement(url)
			.then((img) => {
				if (!cancelled) loadedImg = img;
			})
			.catch((err) => {
				if (!cancelled) {
					loadedImg = null;
					loadError = err instanceof Error ? err.message : 'Failed to load photo.';
				}
			});

		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (!loadedImg || !canvasEl) return;

		const previewW = 460;
		const previewH = Math.max(140, Math.round(previewW / Math.max(0.25, aspect)));
		const rendered = renderProcessedPhotoCanvas(loadedImg, photo, previewW, previewH, {
			skipEffects: showOriginal
		});

		canvasEl.width = previewW;
		canvasEl.height = previewH;
		const ctx = canvasEl.getContext('2d');
		if (ctx) {
			ctx.clearRect(0, 0, previewW, previewH);
			ctx.drawImage(rendered, 0, 0);
		}
		rendered.width = 0;
		rendered.height = 0;
	});

	function clearLiveOverlay() {
		if (!overlayCanvasEl) return;
		const ctx = overlayCanvasEl.getContext('2d');
		if (ctx) ctx.clearRect(0, 0, overlayCanvasEl.width, overlayCanvasEl.height);
	}

	function drawLiveOverlay(points: BrushPoint[], diameterPx: number, mode: 'restore' | 'erase') {
		if (!overlayCanvasEl || points.length === 0) return;
		const ctx = overlayCanvasEl.getContext('2d');
		if (!ctx) return;

		ctx.clearRect(0, 0, overlayCanvasEl.width, overlayCanvasEl.height);
		ctx.save();
		const color = mode === 'restore' ? 'rgba(16, 185, 129, 0.55)' : 'rgba(239, 68, 68, 0.55)';
		ctx.strokeStyle = color;
		ctx.fillStyle = color;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.lineWidth = diameterPx;

		if (points.length === 1) {
			ctx.beginPath();
			ctx.arc(points[0].x, points[0].y, diameterPx / 2, 0, Math.PI * 2);
			ctx.fill();
		} else {
			ctx.beginPath();
			ctx.moveTo(points[0].x, points[0].y);
			for (let i = 1; i < points.length; i++) {
				ctx.lineTo(points[i].x, points[i].y);
			}
			ctx.stroke();
		}
		ctx.restore();
	}

	function handlePointerDown(e: PointerEvent) {
		if (!canvasEl) return;
		const rect = canvasEl.getBoundingClientRect();

		if (pickMode) {
			if (!loadedImg) return;
			const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
			const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
			const sampled = samplePixelHexFromPhoto(loadedImg, photo.transform, nx, ny, aspect);
			onSampleColor(sampled);
			return;
		}

		if (canBrush && loadedImg && overlayCanvasEl) {
			e.preventDefault();
			(e.currentTarget as Element).setPointerCapture(e.pointerId);

			const px = e.clientX - rect.left;
			const py = e.clientY - rect.top;
			const outW = Math.max(1, rect.width);
			const outH = Math.max(1, rect.height);

			overlayCanvasEl.width = Math.max(1, Math.round(outW));
			overlayCanvasEl.height = Math.max(1, Math.round(outH));

			const { drawW } = computeTransformMetrics(loadedImg, photo.transform, outW, outH);
			activeNormRadius = Math.max(0.002, Math.min(0.25, brushSizePx / 2 / Math.max(1, drawW)));
			activeBrushTool = brushMode === 'erase' ? 'erase' : 'restore';

			const normPt = canvasPointToImageNorm(loadedImg, photo.transform, px, py, outW, outH);
			activeNormPoints = [normPt];
			activeScreenPoints = [{ x: px, y: py }];
			isDrawingStroke = true;

			drawLiveOverlay(activeScreenPoints, brushSizePx, activeBrushTool);
			return;
		}

		e.preventDefault();
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
		isDragging = true;
		dragOriginX = e.clientX;
		dragOriginY = e.clientY;
		startPanX = photo.transform.panX;
		startPanY = photo.transform.panY;
	}

	function handlePointerMove(e: PointerEvent) {
		if (!canvasEl) return;
		const rect = canvasEl.getBoundingClientRect();

		if (e.pointerType === 'mouse') {
			cursorX = e.clientX - rect.left;
			cursorY = e.clientY - rect.top;
			cursorVisible = true;
		}

		if (isDrawingStroke && loadedImg) {
			const px = e.clientX - rect.left;
			const py = e.clientY - rect.top;
			const last = activeScreenPoints[activeScreenPoints.length - 1];
			if (last && Math.hypot(px - last.x, py - last.y) < 1.5) return;

			const normPt = canvasPointToImageNorm(
				loadedImg,
				photo.transform,
				px,
				py,
				Math.max(1, rect.width),
				Math.max(1, rect.height)
			);
			activeNormPoints.push(normPt);
			activeScreenPoints.push({ x: px, y: py });
			drawLiveOverlay(activeScreenPoints, brushSizePx, activeBrushTool);
			return;
		}

		if (!isDragging) return;
		const dx = (e.clientX - dragOriginX) / Math.max(1, rect.width);
		const dy = (e.clientY - dragOriginY) / Math.max(1, rect.height);
		onTransformChange({
			panX: Math.max(-1.2, Math.min(1.2, startPanX + dx)),
			panY: Math.max(-1.2, Math.min(1.2, startPanY + dy))
		});
	}

	function handlePointerUp(e: PointerEvent) {
		if (isDrawingStroke) {
			isDrawingStroke = false;
			const points = activeNormPoints;
			activeNormPoints = [];
			activeScreenPoints = [];
			clearLiveOverlay();

			if (points.length > 0) {
				onStrokeAdd({
					id: makeId('stroke'),
					mode: activeBrushTool,
					radius: activeNormRadius,
					points
				});
			}

			try {
				(e.currentTarget as Element).releasePointerCapture(e.pointerId);
			} catch {
				// Ignore if pointer capture was already released
			}
			return;
		}

		if (!isDragging) return;
		isDragging = false;
		try {
			(e.currentTarget as Element).releasePointerCapture(e.pointerId);
		} catch {
			// Ignore if pointer capture was already released
		}
	}

	function handlePointerLeave() {
		cursorVisible = false;
	}

	function handleWheel(e: WheelEvent) {
		if (pickMode) return;
		e.preventDefault();
		const step = e.deltaY < 0 ? 0.08 : -0.08;
		const nextZoom = Math.max(0.5, Math.min(4, Number((photo.transform.zoom + step).toFixed(2))));
		onTransformChange({ zoom: nextZoom });
	}

	function handleKeydown(e: KeyboardEvent) {
		if (canBrush) return;
		const step = e.shiftKey ? 0.05 : 0.015;
		if (e.key === 'ArrowLeft') {
			e.preventDefault();
			onTransformChange({ panX: Math.max(-1.2, photo.transform.panX - step) });
		} else if (e.key === 'ArrowRight') {
			e.preventDefault();
			onTransformChange({ panX: Math.min(1.2, photo.transform.panX + step) });
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			onTransformChange({ panY: Math.max(-1.2, photo.transform.panY - step) });
		} else if (e.key === 'ArrowDown') {
			e.preventDefault();
			onTransformChange({ panY: Math.min(1.2, photo.transform.panY + step) });
		}
	}

	let isTransparentPreview = $derived(
		!showOriginal && (photo.bg.preset === 'transparent' || photo.bg.targetColor === 'transparent')
	);
</script>

<div class="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-100/90 p-4">
	{#if loadError}
		<div class="flex h-72 items-center justify-center text-xs text-red-600">{loadError}</div>
	{:else}
		<button
			type="button"
			class="relative block max-w-full overflow-hidden rounded-lg border-0 p-0 shadow-md ring-1 ring-slate-900/10 {isTransparentPreview
				? 'checkerboard'
				: 'bg-white'} {pickMode
				? 'cursor-crosshair'
				: canBrush
					? 'cursor-none'
					: 'cursor-grab active:cursor-grabbing'} touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
			style="width: min(100%, {Math.round(Math.min(340, 360 * aspect))}px);"
			aria-label={pickMode
				? 'Click background area to sample color'
				: canBrush
					? `Brush tool active (${brushMode})`
					: 'Drag or use arrow keys to position photo, scroll to zoom'}
			onpointerdown={handlePointerDown}
			onpointermove={handlePointerMove}
			onpointerup={handlePointerUp}
			onpointercancel={handlePointerUp}
			onpointerleave={handlePointerLeave}
			onwheel={handleWheel}
			onkeydown={handleKeydown}
		>
			<canvas bind:this={canvasEl} class="block h-auto w-full select-none"></canvas>
			<canvas
				bind:this={overlayCanvasEl}
				class="pointer-events-none absolute inset-0 h-full w-full select-none"
			></canvas>

			<!-- Live Brush Cursor Ring -->
			{#if canBrush && cursorVisible}
				<div
					aria-hidden="true"
					class="pointer-events-none absolute rounded-full border-2 shadow-xs {brushMode === 'restore'
						? 'border-emerald-500 bg-emerald-400/20'
						: 'border-red-500 bg-red-400/20'}"
					style="left: {cursorX}px; top: {cursorY}px; width: {brushSizePx}px; height: {brushSizePx}px; transform: translate(-50%, -50%);"
				></div>
			{/if}

			<!-- Biometric Framing Guides -->
			{#if showGuides && !pickMode && !canBrush}
				<svg
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
					class="pointer-events-none absolute inset-0 h-full w-full"
					aria-hidden="true"
				>
					<line
						x1="0"
						y1="10"
						x2="100"
						y2="10"
						stroke="rgba(79,70,229,0.7)"
						stroke-width="0.45"
						stroke-dasharray="2 1.5"
					/>
					<line
						x1="0"
						y1="42"
						x2="100"
						y2="42"
						stroke="rgba(16,185,129,0.8)"
						stroke-width="0.45"
						stroke-dasharray="2 1.5"
					/>
					<line
						x1="0"
						y1="72"
						x2="100"
						y2="72"
						stroke="rgba(79,70,229,0.65)"
						stroke-width="0.45"
						stroke-dasharray="2 1.5"
					/>
					<line
						x1="50"
						y1="0"
						x2="50"
						y2="100"
						stroke="rgba(255,255,255,0.65)"
						stroke-width="0.4"
					/>
					<ellipse
						cx="50"
						cy="44"
						rx="27"
						ry="29"
						fill="none"
						stroke="rgba(255,255,255,0.88)"
						stroke-width="0.55"
						stroke-dasharray="3 2"
					/>
				</svg>
			{/if}
		</button>

		<p class="mt-3 text-center text-[11px] font-medium text-slate-500">
			{#if pickMode}
				<span class="text-indigo-700">Click the wall/background area in the photo to sample its color.</span>
			{:else if canBrush}
				<span class={brushMode === 'restore' ? 'text-emerald-700' : 'text-red-700'}>
					{brushMode === 'restore'
						? 'Paint over leaked areas to restore the original subject · Scroll to zoom'
						: 'Paint over leftover wall pixels to erase them · Scroll to zoom'}
				</span>
			{:else if showOriginal}
				Comparing original photo (crop &amp; rotation still applied)
			{:else}
				Drag or use arrow keys to align · Scroll to zoom · {widthMm}×{heightMm} mm
			{/if}
		</p>
	{/if}
</div>

<style>
	.checkerboard {
		background-color: #ffffff;
		background-image:
			linear-gradient(45deg, #e2e8f0 25%, transparent 25%),
			linear-gradient(-45deg, #e2e8f0 25%, transparent 25%),
			linear-gradient(45deg, transparent 75%, #e2e8f0 75%),
			linear-gradient(-45deg, transparent 75%, #e2e8f0 75%);
		background-size: 16px 16px;
		background-position:
			0 0,
			0 8px,
			8px -8px,
			-8px 0;
	}
</style>
