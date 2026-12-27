<script lang="ts">
	import { onDestroy, onMount } from 'svelte';

	interface Props {
		onCapture: (blob: Blob) => void;
		onClose: () => void;
	}

	let { onCapture, onClose }: Props = $props();

	let videoEl: HTMLVideoElement | undefined = $state();
	let stream: MediaStream | null = null;
	let facingMode = $state<'user' | 'environment'>('user');
	let errorMessage = $state<string | null>(null);
	let ready = $state(false);

	function stopStream() {
		if (stream) {
			for (const track of stream.getTracks()) track.stop();
			stream = null;
		}
		ready = false;
	}

	async function startCamera() {
		stopStream();
		errorMessage = null;

		if (!navigator.mediaDevices?.getUserMedia) {
			errorMessage = 'Camera API is not supported in this browser or context (requires HTTPS).';
			return;
		}

		try {
			stream = await navigator.mediaDevices.getUserMedia({
				video: {
					facingMode,
					width: { ideal: 1920 },
					height: { ideal: 1080 }
				},
				audio: false
			});
			if (videoEl) {
				videoEl.srcObject = stream;
				await videoEl.play();
				ready = true;
			}
		} catch (err) {
			errorMessage =
				err instanceof Error
					? `Unable to access camera: ${err.message}`
					: 'Camera permission denied.';
		}
	}

	function switchCamera() {
		facingMode = facingMode === 'user' ? 'environment' : 'user';
		void startCamera();
	}

	function handleSnap() {
		if (!videoEl || !ready || videoEl.videoWidth === 0) return;
		const canvas = document.createElement('canvas');
		canvas.width = videoEl.videoWidth;
		canvas.height = videoEl.videoHeight;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		if (facingMode === 'user') {
			ctx.translate(canvas.width, 0);
			ctx.scale(-1, 1);
		}
		ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

		canvas.toBlob((blob) => {
			if (!blob) return;
			stopStream();
			onCapture(blob);
		}, 'image/png');
	}

	function handleClose() {
		stopStream();
		onClose();
	}

	onMount(() => {
		void startCamera();
	});

	onDestroy(() => {
		stopStream();
	});
</script>

<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
	<button
		type="button"
		tabindex="-1"
		aria-label="Close camera modal"
		onclick={handleClose}
		class="fixed inset-0 cursor-default bg-slate-900/60 backdrop-blur-sm"
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="camera-modal-title"
		class="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
	>
		<div class="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
			<div>
				<h2 id="camera-modal-title" class="text-sm font-bold text-slate-900">Capture ID Portrait</h2>
				<p class="text-[11px] text-slate-500">Align face inside the oval against a plain wall.</p>
			</div>
			<button
				type="button"
				onclick={handleClose}
				aria-label="Close"
				class="cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
			>
				✕
			</button>
		</div>

		<div class="relative bg-slate-950 p-3">
			{#if errorMessage}
				<div class="rounded-xl bg-slate-900 px-4 py-16 text-center text-xs text-red-300">
					{errorMessage}
				</div>
			{:else}
				<div class="relative mx-auto flex max-h-[60vh] items-center justify-center overflow-hidden rounded-lg">
					<video
						bind:this={videoEl}
						playsinline
						muted
						class="max-h-[60vh] w-full object-contain {facingMode === 'user' ? '-scale-x-100' : ''}"
					></video>

					{#if ready}
						<svg
							viewBox="0 0 100 100"
							preserveAspectRatio="xMidYMid meet"
							class="pointer-events-none absolute inset-0 h-full w-full"
							aria-hidden="true"
						>
							<ellipse
								cx="50"
								cy="44"
								rx="18"
								ry="26"
								fill="none"
								stroke="rgba(255,255,255,0.85)"
								stroke-width="0.6"
								stroke-dasharray="2.5 1.8"
							/>
							<line
								x1="28"
								y1="42"
								x2="72"
								y2="42"
								stroke="rgba(129,140,248,0.7)"
								stroke-width="0.35"
								stroke-dasharray="1.5 1.5"
							/>
						</svg>
					{/if}
				</div>
			{/if}
		</div>

		<div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-5 py-3.5">
			<button
				type="button"
				onclick={switchCamera}
				class="cursor-pointer rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
			>
				Switch Camera ({facingMode === 'user' ? 'Front' : 'Back'})
			</button>
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={handleClose}
					class="cursor-pointer rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={!ready}
					onclick={handleSnap}
					class="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
				>
					Take Photo
				</button>
			</div>
		</div>
	</div>
</div>
