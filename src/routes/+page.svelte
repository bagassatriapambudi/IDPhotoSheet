<script lang="ts">
	import { onDestroy } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import CameraModal from '../lib/components/CameraModal.svelte';
	import PhotoCropper from '../lib/components/PhotoCropper.svelte';
	import PrintSheetPreview from '../lib/components/PrintSheetPreview.svelte';
	import {
		BG_PRESETS,
		DEFAULT_BG,
		DEFAULT_COLOR,
		DEFAULT_TRANSFORM,
		makeId,
		mmToPx,
		PAPER_PRESETS,
		PHOTO_PRESETS,
		type BgPresetKey,
		type BrushStroke,
		type BrushToolMode,
		type ColorAdjustments,
		type CropTransform,
		type CutGuideStyle,
		type PaperOrientation,
		type PhotoItem,
		type SheetDpi,
		type SheetEntry,
		type SourceType
	} from '../lib/types/photo';
	import { buildSinglePagePdfFromJpeg } from '../lib/utils/pdfSheet';
	import {
		estimateSourceDpi,
		generateSamplePortraitBlob,
		loadImageElement,
		renderProcessedPhotoCanvas
	} from '../lib/utils/photoRender';
	import {
		canvasToBlob,
		computeMaxFillCount,
		computeSheetLayout,
		downloadBlob,
		renderPrintSheetCanvas
	} from '../lib/utils/sheetLayout';

	type WorkspaceMode = 'edit' | 'sheet';
	type EditTab = 'size' | 'bg' | 'color';
	type RotationDeg = 0 | 90 | 180 | 270;

	const CUT_GUIDE_OPTIONS: { key: CutGuideStyle; label: string }[] = [
		{ key: 'none', label: 'None' },
		{ key: 'border', label: 'Thin Border' },
		{ key: 'corners', label: 'Corner Marks' },
		{ key: 'dashed', label: 'Dashed Grid' }
	];
	const DPI_OPTIONS: { value: SheetDpi; label: string }[] = [
		{ value: 150, label: '150 DPI (Draft)' },
		{ value: 300, label: '300 DPI (Standard)' },
		{ value: 450, label: '450 DPI (High Detail)' }
	];
	const FORMAT_CHIPS = ['JPG', 'PNG', 'WebP', 'PDF Print Sheet', '300 DPI'];

	let fileInputEl: HTMLInputElement | undefined = $state();

	// Core workspace state
	let photos = $state<PhotoItem[]>([]);
	let activePhotoId = $state<string | null>(null);
	let mode = $state<WorkspaceMode>('edit');
	let editTab = $state<EditTab>('size');

	// Active photo size selection
	let selectedPresetId = $state('id-3x4');
	let customWidthMm = $state(35);
	let customHeightMm = $state(45);

	// Print sheet queue & settings
	let sheetEntries = $state<SheetEntry[]>([]);
	let addQuantity = $state(4);
	let paperId = $state('4r');
	let customPaperW = $state(102);
	let customPaperH = $state(152);
	let orientation = $state<PaperOrientation>('portrait');
	let marginMm = $state(5);
	let gapMm = $state(3);
	let cutGuides = $state<CutGuideStyle>('corners');
	let showFooterLabel = $state(true);
	let sheetDpi = $state<SheetDpi>(300);
	let jpgQuality = $state(95);

	// Viewer / UI toggles (advanced drawers & guides default to hidden)
	let showGuides = $state(false);
	let showOriginal = $state(false);
	let pickMode = $state(false);
	let brushMode = $state<BrushToolMode>('none');
	let brushSizePx = $state(24);
	let showAdvancedBg = $state(false);
	let showAdvancedSheet = $state(false);
	let showExportOptions = $state(false);
	let isDragging = $state(false);
	let dragDepth = 0;
	let isExporting = $state(false);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	// Modals
	let showCameraModal = $state(false);
	let showLeaveModal = $state(false);
	let pendingTarget = $state<URL | null>(null);
	let bypassLeaveGuard = false;
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	// Derived values
	let activePhotoIndex = $derived(photos.findIndex((p) => p.id === activePhotoId));
	let activePhoto = $derived(activePhotoIndex >= 0 ? photos[activePhotoIndex] : null);

	let activeSize = $derived.by(() => {
		if (selectedPresetId === 'custom') {
			return {
				id: 'custom',
				name: `${customWidthMm} × ${customHeightMm} mm`,
				widthMm: Math.max(10, Math.min(200, Number(customWidthMm) || 35)),
				heightMm: Math.max(10, Math.min(200, Number(customHeightMm) || 45))
			};
		}
		const found = PHOTO_PRESETS.find((p) => p.id === selectedPresetId) ?? PHOTO_PRESETS[1];
		return {
			id: found.id,
			name: found.name,
			widthMm: found.widthMm,
			heightMm: found.heightMm
		};
	});

	let activePaperBase = $derived.by(() => {
		if (paperId === 'custom') {
			return {
				id: 'custom',
				name: 'Custom Paper',
				widthMm: Math.max(40, Math.min(450, Number(customPaperW) || 102)),
				heightMm: Math.max(40, Math.min(600, Number(customPaperH) || 152))
			};
		}
		const found = PAPER_PRESETS.find((p) => p.id === paperId) ?? PAPER_PRESETS[0];
		return { id: found.id, name: found.name, widthMm: found.widthMm, heightMm: found.heightMm };
	});

	let paperDims = $derived.by(() => {
		const swap = orientation === 'landscape';
		return {
			widthMm: swap ? activePaperBase.heightMm : activePaperBase.widthMm,
			heightMm: swap ? activePaperBase.widthMm : activePaperBase.heightMm
		};
	});

	let effectiveDpiEstimate = $derived(
		activePhoto
			? estimateSourceDpi(
					activePhoto.naturalWidth,
					activePhoto.naturalHeight,
					activePhoto.transform,
					activeSize.widthMm,
					activeSize.heightMm
				)
			: 0
	);

	let bgSlidersModified = $derived(
		activePhoto
			? activePhoto.bg.tolerance !== DEFAULT_BG.tolerance ||
					activePhoto.bg.feather !== DEFAULT_BG.feather ||
					activePhoto.bg.hairRefine !== DEFAULT_BG.hairRefine ||
					activePhoto.bg.decontaminate !== DEFAULT_BG.decontaminate ||
					activePhoto.bg.edgeShift !== DEFAULT_BG.edgeShift ||
					activePhoto.bg.globalMode !== DEFAULT_BG.globalMode
			: false
	);

	let bgEdgesModified = $derived(
		activePhoto
			? activePhoto.bg.feather !== DEFAULT_BG.feather ||
					activePhoto.bg.hairRefine !== DEFAULT_BG.hairRefine ||
					activePhoto.bg.decontaminate !== DEFAULT_BG.decontaminate ||
					activePhoto.bg.edgeShift !== DEFAULT_BG.edgeShift ||
					activePhoto.bg.globalMode !== DEFAULT_BG.globalMode
			: false
	);

	let colorModified = $derived(
		activePhoto
			? activePhoto.color.brightness !== DEFAULT_COLOR.brightness ||
					activePhoto.color.contrast !== DEFAULT_COLOR.contrast ||
					activePhoto.color.saturation !== DEFAULT_COLOR.saturation ||
					activePhoto.color.warmth !== DEFAULT_COLOR.warmth ||
					activePhoto.color.grayscale !== DEFAULT_COLOR.grayscale
			: false
	);

	let cutGuideLabel = $derived(
		CUT_GUIDE_OPTIONS.find((opt) => opt.key === cutGuides)?.label ?? 'Corners'
	);

	let reserveFooterMm = $derived(showFooterLabel ? 7 : 0);

	let maxFillInfo = $derived(
		computeMaxFillCount(
			paperDims.widthMm,
			paperDims.heightMm - reserveFooterMm,
			marginMm,
			gapMm,
			activeSize.widthMm,
			activeSize.heightMm
		)
	);

	let sheetLayout = $derived(
		computeSheetLayout(
			sheetEntries,
			paperDims.widthMm,
			paperDims.heightMm,
			marginMm,
			gapMm,
			reserveFooterMm
		)
	);

	let entryListView = $derived(
		sheetEntries.map((entry) => ({
			entry,
			photo: photos.find((p) => p.id === entry.photoId) ?? null
		}))
	);

	let totalQueuedCopies = $derived(sheetEntries.reduce((sum, e) => sum + e.quantity, 0));

	let hasUnsaved = $derived(photos.length > 0);

	function showToast(msg: string) {
		statusMessage = msg;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			statusMessage = null;
			toastTimer = null;
		}, 3500);
	}

	function dismissToast() {
		statusMessage = null;
		if (toastTimer) {
			clearTimeout(toastTimer);
			toastTimer = null;
		}
	}

	function stripExt(name: string): string {
		return name.replace(/\.[^.]+$/, '') || 'id-photo';
	}

	function sourceLabel(source: SourceType): string {
		switch (source) {
			case 'camera':
				return 'Camera';
			case 'paste':
				return 'Pasted';
			case 'sample':
				return 'Sample';
			default:
				return 'Upload';
		}
	}

	function dpiQualityLabel(dpi: number): string {
		if (dpi >= 300) return 'Good';
		if (dpi >= 180) return 'Fair';
		return 'Low';
	}

	function resetInteractiveTools() {
		pickMode = false;
		brushMode = 'none';
	}

	function selectPhoto(id: string) {
		activePhotoId = id;
		resetInteractiveTools();
	}

	function stepPhoto(delta: -1 | 1) {
		if (photos.length < 2 || activePhotoIndex === -1) return;
		const nextIndex = activePhotoIndex + delta;
		if (nextIndex >= 0 && nextIndex < photos.length) {
			selectPhoto(photos[nextIndex].id);
		}
	}

	function switchMode(next: WorkspaceMode) {
		mode = next;
		if (next === 'sheet') {
			resetInteractiveTools();
		}
	}

	function selectEditTab(tab: EditTab) {
		editTab = tab;
		if (tab !== 'bg') {
			resetInteractiveTools();
		}
	}

	function setAddQuantity(next: number) {
		addQuantity = Math.max(1, Math.min(100, Math.floor(next) || 1));
	}

	function togglePickMode() {
		const next = !pickMode;
		pickMode = next;
		if (next) {
			brushMode = 'none';
			showOriginal = false;
		}
	}

	onDestroy(() => {
		if (toastTimer) clearTimeout(toastTimer);
		for (const p of photos) URL.revokeObjectURL(p.originalUrl);
	});

	beforeNavigate(({ to, willUnload, cancel }) => {
		if (bypassLeaveGuard || !hasUnsaved) return;
		if (willUnload) {
			cancel();
			return;
		}
		if (to && to.url.pathname !== page.url.pathname) {
			cancel();
			pendingTarget = to.url;
			showLeaveModal = true;
		}
	});

	async function addPhotoBlob(blob: Blob, name: string, sourceType: SourceType) {
		const url = URL.createObjectURL(blob);
		try {
			const img = await loadImageElement(url);
			const item: PhotoItem = {
				id: makeId('photo'),
				name,
				sourceType,
				originalUrl: url,
				naturalWidth: img.naturalWidth,
				naturalHeight: img.naturalHeight,
				transform: { ...DEFAULT_TRANSFORM },
				bg: { ...DEFAULT_BG },
				bgStrokes: [],
				color: { ...DEFAULT_COLOR }
			};
			photos = [...photos, item];
			selectPhoto(item.id);
			errorMessage = null;
			return item;
		} catch {
			URL.revokeObjectURL(url);
			errorMessage = `Could not decode image: ${name}`;
			return null;
		}
	}

	async function handleFiles(fileList: FileList | null) {
		if (!fileList || fileList.length === 0) return;
		errorMessage = null;
		let count = 0;

		for (const file of Array.from(fileList)) {
			if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name)) {
				const added = await addPhotoBlob(file, file.name, 'upload');
				if (added) count++;
			} else {
				errorMessage = `Unsupported file format: ${file.name}`;
			}
		}

		if (count > 0) {
			showToast(`Added ${count} photo${count === 1 ? '' : 's'}.`);
		}
	}

	async function handleLoadSample() {
		try {
			const blob = await generateSamplePortraitBlob();
			const added = await addPhotoBlob(blob, 'sample-portrait.png', 'sample');
			if (added) {
				showToast('Sample portrait loaded — try changing Background to Red or Blue!');
			}
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to load sample portrait.';
		}
	}

	async function handleCameraCapture(blob: Blob) {
		showCameraModal = false;
		const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
		const added = await addPhotoBlob(blob, `camera-${stamp}.png`, 'camera');
		if (added) showToast('Captured photo from camera.');
	}

	async function handleWindowPaste(e: ClipboardEvent) {
		const items = e.clipboardData?.items;
		if (!items) return;

		for (const clip of Array.from(items)) {
			if (clip.type.startsWith('image/')) {
				const file = clip.getAsFile();
				if (file) {
					e.preventDefault();
					const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
					const added = await addPhotoBlob(file, `clipboard-${stamp}.png`, 'paste');
					if (added) showToast('Pasted photo from clipboard.');
					return;
				}
			}
		}
	}

	function hasFilesInDrag(e: DragEvent): boolean {
		return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));
	}

	function handleWindowDragEnter(e: DragEvent) {
		if (!hasFilesInDrag(e)) return;
		e.preventDefault();
		dragDepth++;
		isDragging = true;
	}

	function handleWindowDragOver(e: DragEvent) {
		if (!hasFilesInDrag(e)) return;
		e.preventDefault();
	}

	function handleWindowDragLeave(e: DragEvent) {
		if (!hasFilesInDrag(e)) return;
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) isDragging = false;
	}

	function handleWindowDrop(e: DragEvent) {
		if (!hasFilesInDrag(e)) return;
		e.preventDefault();
		dragDepth = 0;
		isDragging = false;
		void handleFiles(e.dataTransfer?.files ?? null);
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			if (showLeaveModal) cancelLeave();
			else if (showCameraModal) showCameraModal = false;
			else if (pickMode) pickMode = false;
			else if (brushMode !== 'none') brushMode = 'none';
		}
	}

	// Active photo mutations
	function patchActiveTransform(patch: Partial<CropTransform>) {
		if (!activePhotoId) return;
		photos = photos.map((p) =>
			p.id === activePhotoId ? { ...p, transform: { ...p.transform, ...patch } } : p
		);
	}

	function patchActiveBg(patch: Partial<PhotoItem['bg']>) {
		if (!activePhotoId) return;
		photos = photos.map((p) =>
			p.id === activePhotoId ? { ...p, bg: { ...p.bg, ...patch } } : p
		);
	}

	function patchActiveColor(patch: Partial<ColorAdjustments>) {
		if (!activePhotoId) return;
		photos = photos.map((p) =>
			p.id === activePhotoId ? { ...p, color: { ...p.color, ...patch } } : p
		);
	}

	function setBrushTool(next: BrushToolMode) {
		brushMode = next;
		if (next !== 'none') {
			pickMode = false;
			showOriginal = false;
		}
	}

	function addActiveStroke(stroke: BrushStroke) {
		if (!activePhotoId) return;
		photos = photos.map((p) =>
			p.id === activePhotoId ? { ...p, bgStrokes: [...p.bgStrokes, stroke] } : p
		);
	}

	function undoActiveStroke() {
		if (!activePhotoId) return;
		photos = photos.map((p) =>
			p.id === activePhotoId ? { ...p, bgStrokes: p.bgStrokes.slice(0, -1) } : p
		);
	}

	function clearActiveStrokes() {
		if (!activePhotoId) return;
		photos = photos.map((p) => (p.id === activePhotoId ? { ...p, bgStrokes: [] } : p));
	}

	function rotateActive(delta: 90 | -90 | 180) {
		if (!activePhoto) return;
		const raw = (((activePhoto.transform.rotationDeg + delta) % 360) + 360) % 360;
		const next: RotationDeg = raw === 90 ? 90 : raw === 180 ? 180 : raw === 270 ? 270 : 0;
		patchActiveTransform({ rotationDeg: next });
	}

	function applyBgPreset(key: BgPresetKey, color: string) {
		if (key === 'original') {
			patchActiveBg({ preset: 'original' });
			resetInteractiveTools();
		} else if (key === 'transparent') {
			patchActiveBg({ preset: 'transparent', targetColor: 'transparent' });
		} else if (key === 'custom') {
			patchActiveBg({ preset: 'custom' });
		} else {
			patchActiveBg({ preset: key, targetColor: color });
		}
	}

	function handleSampleColor(hex: string) {
		patchActiveBg({ sampleColor: hex, autoSample: false });
		pickMode = false;
		showToast(`Sampled background color ${hex}`);
	}

	function removePhoto(id: string) {
		const target = photos.find((p) => p.id === id);
		if (!target) return;
		URL.revokeObjectURL(target.originalUrl);
		photos = photos.filter((p) => p.id !== id);
		sheetEntries = sheetEntries.filter((e) => e.photoId !== id);
		if (activePhotoId === id) {
			activePhotoId = photos[0]?.id ?? null;
			resetInteractiveTools();
		}
	}

	function clearWorkspace() {
		for (const p of photos) URL.revokeObjectURL(p.originalUrl);
		photos = [];
		sheetEntries = [];
		activePhotoId = null;
		resetInteractiveTools();
		showOriginal = false;
		showAdvancedBg = false;
		showAdvancedSheet = false;
		showExportOptions = false;
		editTab = 'size';
		mode = 'edit';
		errorMessage = null;
		dismissToast();
	}

	// Print sheet actions
	function addActiveToSheet(qty: number, openSheet = false) {
		if (!activePhoto) return;
		const cleanQty = Math.max(1, Math.min(100, Math.floor(qty)));
		const existing = sheetEntries.find(
			(e) =>
				e.photoId === activePhoto.id &&
				e.presetId === activeSize.id &&
				e.widthMm === activeSize.widthMm &&
				e.heightMm === activeSize.heightMm
		);
		if (existing) {
			sheetEntries = sheetEntries.map((e) =>
				e.id === existing.id ? { ...e, quantity: e.quantity + cleanQty } : e
			);
		} else {
			sheetEntries = [
				...sheetEntries,
				{
					id: makeId('entry'),
					photoId: activePhoto.id,
					presetId: activeSize.id,
					label: activeSize.name,
					widthMm: activeSize.widthMm,
					heightMm: activeSize.heightMm,
					quantity: cleanQty
				}
			];
		}

		if (openSheet) switchMode('sheet');
		showToast(`Added ${cleanQty}× ${activeSize.name} to print sheet.`);
	}

	function fillSheetWithActive() {
		if (!activePhoto) return;
		const count = maxFillInfo.count;
		if (count <= 0) {
			errorMessage = `${activeSize.name} does not fit on ${activePaperBase.name} with current margins.`;
			return;
		}
		sheetEntries = [
			{
				id: makeId('entry'),
				photoId: activePhoto.id,
				presetId: activeSize.id,
				label: activeSize.name,
				widthMm: activeSize.widthMm,
				heightMm: activeSize.heightMm,
				quantity: count
			}
		];
		switchMode('sheet');
		showToast(`Filled ${activePaperBase.name} with ${count}× ${activeSize.name} photos.`);
	}

	function updateEntryQty(entryId: string, nextQty: number) {
		if (nextQty <= 0) {
			sheetEntries = sheetEntries.filter((e) => e.id !== entryId);
		} else {
			sheetEntries = sheetEntries.map((e) =>
				e.id === entryId ? { ...e, quantity: Math.min(200, nextQty) } : e
			);
		}
	}

	function removeEntry(entryId: string) {
		sheetEntries = sheetEntries.filter((e) => e.id !== entryId);
	}

	// Single ID photo exports
	async function exportSinglePhoto(format: 'jpg' | 'png') {
		if (!activePhoto || isExporting) return;
		isExporting = true;
		errorMessage = null;
		try {
			const img = await loadImageElement(activePhoto.originalUrl);
			const outW = mmToPx(activeSize.widthMm, 300);
			const outH = mmToPx(activeSize.heightMm, 300);
			const canvas = renderProcessedPhotoCanvas(img, activePhoto, outW, outH, {
				backdropOverride: format === 'jpg' ? '#FFFFFF' : undefined
			});
			const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
			const blob = await canvasToBlob(canvas, mime, jpgQuality / 100);
			const safeSize = activeSize.id.replace(/[^a-z0-9-]/gi, '');
			downloadBlob(blob, `${stripExt(activePhoto.name)}-${safeSize}-300dpi.${format}`);
			canvas.width = 0;
			canvas.height = 0;
			showToast(`Downloaded single ${activeSize.name} (${outW}×${outH}px).`);
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Export failed.';
		} finally {
			isExporting = false;
		}
	}

	// Full print sheet exports
	async function exportPrintSheet(format: 'pdf' | 'jpg' | 'png') {
		if (sheetLayout.placed.length === 0 || isExporting) return;
		isExporting = true;
		errorMessage = null;
		try {
			const { canvas, effectiveDpi, wasCapped } = await renderPrintSheetCanvas({
				photos,
				placed: sheetLayout.placed,
				paperWmm: paperDims.widthMm,
				paperHmm: paperDims.heightMm,
				dpi: sheetDpi,
				cutGuides,
				showFooterLabel,
				paperName: activePaperBase.name
			});

			const filenameBase = `idphotosheet-${paperId}-${effectiveDpi}dpi`;

			if (format === 'pdf') {
				const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', jpgQuality / 100);
				const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
				const pdfBlob = buildSinglePagePdfFromJpeg(
					jpegBytes,
					canvas.width,
					canvas.height,
					paperDims.widthMm,
					paperDims.heightMm
				);
				downloadBlob(pdfBlob, `${filenameBase}.pdf`);
			} else if (format === 'jpg') {
				const blob = await canvasToBlob(canvas, 'image/jpeg', jpgQuality / 100);
				downloadBlob(blob, `${filenameBase}.jpg`);
			} else {
				const blob = await canvasToBlob(canvas, 'image/png');
				downloadBlob(blob, `${filenameBase}.png`);
			}

			canvas.width = 0;
			canvas.height = 0;
			showToast(
				wasCapped
					? `Exported ${format.toUpperCase()} (capped safely at ${effectiveDpi} DPI for browser memory).`
					: `Exported ${activePaperBase.name} print sheet as ${format.toUpperCase()} (${effectiveDpi} DPI).`
			);
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to generate print sheet.';
		} finally {
			isExporting = false;
		}
	}

	async function handlePrintDirectly() {
		if (sheetLayout.placed.length === 0 || isExporting) return;
		isExporting = true;
		errorMessage = null;
		try {
			const { canvas } = await renderPrintSheetCanvas({
				photos,
				placed: sheetLayout.placed,
				paperWmm: paperDims.widthMm,
				paperHmm: paperDims.heightMm,
				dpi: Math.min(sheetDpi, 300),
				cutGuides,
				showFooterLabel,
				paperName: activePaperBase.name
			});
			const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
			canvas.width = 0;
			canvas.height = 0;

			const printWin = window.open('', '_blank', 'width=900,height=700');
			if (!printWin) {
				errorMessage = 'Pop-up blocked. Export as PDF to print at exact 100% scale.';
				return;
			}
			const doc = printWin.document;
			doc.open();
			doc.write(
				`<!doctype html><html><head><title>Print — IDPhotoSheet</title><style>@page{size:${paperDims.widthMm}mm ${paperDims.heightMm}mm;margin:0}html,body{margin:0;padding:0;background:#fff}img{width:${paperDims.widthMm}mm;height:${paperDims.heightMm}mm;display:block}</style></head><body><img src="${dataUrl}" alt="Print sheet" onload="setTimeout(function(){window.print()},150)" /></body></html>`
			);
			doc.close();
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Could not open print view.';
		} finally {
			isExporting = false;
		}
	}

	function cancelLeave() {
		showLeaveModal = false;
		pendingTarget = null;
	}

	async function confirmLeave() {
		const target = pendingTarget;
		showLeaveModal = false;
		pendingTarget = null;
		if (!target) return;

		bypassLeaveGuard = true;
		try {
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(target);
		} finally {
			bypassLeaveGuard = false;
		}
	}
</script>

<svelte:window
	onpaste={(e: ClipboardEvent) => void handleWindowPaste(e)}
	onkeydown={handleWindowKeydown}
	ondragenter={handleWindowDragEnter}
	ondragover={handleWindowDragOver}
	ondragleave={handleWindowDragLeave}
	ondrop={handleWindowDrop}
/>

<input
	bind:this={fileInputEl}
	type="file"
	multiple
	accept="image/*"
	class="hidden"
	onchange={(e) => {
		void handleFiles(e.currentTarget.files);
		e.currentTarget.value = '';
	}}
/>

<!-- Full-window drop overlay when workspace is active -->
{#if isDragging && photos.length > 0}
	<div
		class="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-indigo-950/30 p-6 backdrop-blur-[2px]"
	>
		<div
			class="flex flex-col items-center rounded-3xl border-2 border-dashed border-indigo-400 bg-white/95 px-12 py-10 text-center shadow-2xl"
		>
			<div
				class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-6 w-6"
					aria-hidden="true"
				>
					<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
					<polyline points="17 8 12 3 7 8" />
					<line x1="12" x2="12" y1="3" y2="15" />
				</svg>
			</div>
			<p class="text-base font-bold text-slate-900">Drop portraits to add to studio</p>
			<p class="mt-1 text-xs text-slate-500">JPG, PNG, WebP supported — zero server uploads</p>
		</div>
	</div>
{/if}

<div
	class="mx-auto w-full max-w-7xl px-4 sm:px-6 {photos.length === 0 ? 'py-6 sm:py-10' : 'py-3 sm:py-4'}"
>
	<!-- Header (only in idle state) -->
	{#if photos.length === 0}
		<header class="mb-8 text-center">
			<h1 class="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
				IDPhotoSheet
				<span class="block text-xl font-semibold text-indigo-600 sm:inline sm:text-3xl">
					· ID Photo &amp; Print Sheet
				</span>
			</h1>
			<p class="mx-auto mt-2.5 max-w-xl text-sm leading-relaxed text-balance text-slate-600">
				Crop passport &amp; ID photos to exact international sizes, swap plain backgrounds, and
				arrange mix-and-match print sheets at true 300 DPI — right in your browser.
			</p>
		</header>
	{/if}

	{#if errorMessage}
		<div
			role="alert"
			class="mb-3 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 shadow-xs sm:text-sm"
		>
			<span>{errorMessage}</span>
			<button
				type="button"
				onclick={() => (errorMessage = null)}
				class="shrink-0 cursor-pointer text-xs font-semibold text-red-600 hover:text-red-900"
			>
				Dismiss
			</button>
		</div>
	{/if}

	{#if photos.length === 0}
		<!-- Friendly Empty State -->
		<section
			aria-label="Upload portrait area"
			class="mx-auto max-w-3xl rounded-3xl border-2 border-dashed px-6 py-12 text-center shadow-xs transition sm:px-10 sm:py-14 {isDragging
				? 'border-indigo-500 bg-indigo-50/80 ring-4 ring-indigo-500/10'
				: 'border-slate-300 bg-white'}"
		>
			<div
				class="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-600/15"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-8 w-8"
					aria-hidden="true"
				>
					<rect width="18" height="18" x="3" y="3" rx="2" />
					<circle cx="12" cy="10" r="3" />
					<path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662" />
				</svg>
			</div>

			<h2 class="text-lg font-bold text-slate-900">
				{isDragging ? 'Release to load portrait' : 'Drop portrait photos here'}
			</h2>
			<p class="mt-1.5 text-sm text-slate-500">
				or press
				<kbd
					class="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700"
				>
					Ctrl+V
				</kbd>
				to paste a photo from clipboard
			</p>

			<div class="mt-6 flex flex-wrap items-center justify-center gap-2.5">
				<button
					type="button"
					onclick={() => fileInputEl?.click()}
					class="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
				>
					<span>Choose Photos</span>
				</button>

				<button
					type="button"
					onclick={() => (showCameraModal = true)}
					class="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
				>
					<span>Use Camera</span>
				</button>

				<button
					type="button"
					onclick={() => void handleLoadSample()}
					class="cursor-pointer rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
				>
					Try Sample Portrait
				</button>
			</div>

			<div class="mt-6 flex flex-wrap items-center justify-center gap-1.5">
				{#each FORMAT_CHIPS as fmt (fmt)}
					<span class="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
						{fmt}
					</span>
				{/each}
			</div>
		</section>

		<div class="mx-auto mt-8 grid max-w-4xl grid-cols-1 gap-3 sm:grid-cols-3">
			<div class="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
				<span
					class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-700"
				>
					1
				</span>
				<div>
					<p class="text-xs font-bold text-slate-900">Frame &amp; Pick Size</p>
					<p class="mt-0.5 text-[11px] leading-relaxed text-slate-500">
						Use oval eye/head guides for 2×3, 3×4, 4×6 cm, EU 35×45 mm, or US 2×2 in.
					</p>
				</div>
			</div>
			<div class="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
				<span
					class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-700"
				>
					2
				</span>
				<div>
					<p class="text-xs font-bold text-slate-900">Swap Background</p>
					<p class="mt-0.5 text-[11px] leading-relaxed text-slate-500">
						Switch plain walls to Red, Blue, White, Gray, or Transparent PNG with edge feathering.
					</p>
				</div>
			</div>
			<div class="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
				<span
					class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-700"
				>
					3
				</span>
				<div>
					<p class="text-xs font-bold text-slate-900">Print Sheet &amp; PDF</p>
					<p class="mt-0.5 text-[11px] leading-relaxed text-slate-500">
						Pack multiple sizes or people onto 4R/A4/Letter and export exact-scale PDF.
					</p>
				</div>
			</div>
		</div>
	{:else}
		<div class="space-y-3">
			<!-- Sticky Compact Top Action Bar -->
			<div
				class="sticky top-2 z-30 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-xs backdrop-blur-sm"
			>
				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<div class="inline-flex rounded-xl bg-slate-100 p-1">
						<button
							type="button"
							onclick={() => switchMode('edit')}
							class="cursor-pointer rounded-lg px-3 py-1 text-xs font-semibold transition {mode ===
							'edit'
								? 'bg-white text-slate-900 shadow-xs'
								: 'text-slate-600 hover:text-slate-900'}"
						>
							1. Edit Photo
						</button>
						<button
							type="button"
							onclick={() => switchMode('sheet')}
							class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition {mode ===
							'sheet'
								? 'bg-white text-slate-900 shadow-xs'
								: 'text-slate-600 hover:text-slate-900'}"
						>
							<span>2. Print Sheet</span>
							{#if totalQueuedCopies > 0}
								<span
									class="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white tabular-nums"
								>
									{totalQueuedCopies}
								</span>
							{/if}
						</button>
					</div>

					{#if mode === 'edit' && activePhoto}
						<span class="hidden h-5 w-px bg-slate-200 md:block" aria-hidden="true"></span>
						<span
							class="hidden shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20 sm:inline"
						>
							{sourceLabel(activePhoto.sourceType)}
						</span>
						<p
							class="hidden max-w-44 truncate text-xs font-bold text-slate-900 md:block lg:max-w-56"
							title={activePhoto.name}
						>
							{activePhoto.name}
						</p>
						<span class="hidden text-[11px] text-slate-400 tabular-nums xl:inline">
							{activePhoto.naturalWidth}×{activePhoto.naturalHeight}
						</span>
					{/if}

					{#if photos.length > 1 && mode === 'edit'}
						<div
							class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums"
						>
							<button
								type="button"
								disabled={activePhotoIndex <= 0}
								aria-label="Previous photo"
								onclick={() => stepPhoto(-1)}
								class="cursor-pointer rounded px-1 py-0.5 hover:bg-white disabled:cursor-not-allowed disabled:opacity-35"
							>
								←
							</button>
							<span class="px-1">{activePhotoIndex + 1}/{photos.length}</span>
							<button
								type="button"
								disabled={activePhotoIndex === -1 || activePhotoIndex >= photos.length - 1}
								aria-label="Next photo"
								onclick={() => stepPhoto(1)}
								class="cursor-pointer rounded px-1 py-0.5 hover:bg-white disabled:cursor-not-allowed disabled:opacity-35"
							>
								→
							</button>
						</div>
					{/if}
				</div>

				<div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
					<button
						type="button"
						onclick={() => fileInputEl?.click()}
						class="cursor-pointer rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
					>
						+ Add
					</button>
					<button
						type="button"
						onclick={() => (showCameraModal = true)}
						aria-label="Open camera"
						title="Capture from camera"
						class="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-3.5 w-3.5 text-slate-500"
							aria-hidden="true"
						>
							<path
								d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"
							/>
							<circle cx="12" cy="13" r="3" />
						</svg>
						<span class="hidden sm:inline">Camera</span>
					</button>
					<button
						type="button"
						onclick={clearWorkspace}
						class="cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
					>
						Clear
					</button>
				</div>
			</div>

			<!-- Uploaded Photos Strip (shown when multiple photos) -->
			{#if photos.length > 1}
				<div
					class="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xs"
				>
					{#each photos as p (p.id)}
						<div
							class="flex shrink-0 items-center gap-1.5 rounded-xl border px-2 py-1.5 transition {p.id ===
							activePhotoId
								? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/20'
								: 'border-slate-200 bg-slate-50/60 hover:bg-slate-100'}"
						>
							<button
								type="button"
								onclick={() => selectPhoto(p.id)}
								class="flex cursor-pointer items-center gap-2 text-left"
							>
								<img
									src={p.originalUrl}
									alt=""
									class="h-9 w-8 rounded-lg object-cover ring-1 ring-slate-200"
								/>
								<div class="w-28 min-w-0">
									<p class="truncate text-xs font-semibold text-slate-800">{p.name}</p>
									<p class="text-[10px] text-slate-500 tabular-nums">
										{p.naturalWidth}×{p.naturalHeight}
									</p>
								</div>
							</button>
							<button
								type="button"
								aria-label="Remove {p.name}"
								onclick={() => removePhoto(p.id)}
								class="cursor-pointer rounded-md p-1 text-xs leading-none text-slate-400 transition hover:bg-red-50 hover:text-red-600"
							>
								✕
							</button>
						</div>
					{/each}
				</div>
			{/if}

			{#if mode === 'edit' && activePhoto}
				<!-- EDIT MODE: Balanced Side-by-Side Workspace -->
				<div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
					<!-- Left: Live Interactive Cropper + Compact Framing Bar -->
					<div class="lg:col-span-6">
						<section class="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
							<!-- Top Preview Toolbar -->
							<div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
								<div class="flex flex-wrap items-center gap-1.5">
									<span
										class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 ring-1 ring-inset ring-indigo-600/15"
									>
										{activeSize.name}
									</span>
									<span
										class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset tabular-nums {effectiveDpiEstimate >=
										300
											? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
											: effectiveDpiEstimate >= 180
												? 'bg-amber-50 text-amber-800 ring-amber-600/20'
												: 'bg-red-50 text-red-700 ring-red-600/20'}"
										title="Estimated source resolution at target print size"
									>
										{dpiQualityLabel(effectiveDpiEstimate)} · ~{effectiveDpiEstimate} DPI
									</span>
								</div>

								<div class="flex items-center gap-1.5">
									<button
										type="button"
										aria-pressed={showGuides}
										onclick={() => (showGuides = !showGuides)}
										class="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition {showGuides
											? 'bg-indigo-600 text-white'
											: 'bg-slate-100 text-slate-600 hover:bg-slate-200'}"
									>
										Guides
									</button>
									<button
										type="button"
										aria-pressed={showOriginal}
										onclick={() => (showOriginal = !showOriginal)}
										class="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition {showOriginal
											? 'bg-slate-900 text-white'
											: 'bg-slate-100 text-slate-600 hover:bg-slate-200'}"
									>
										{showOriginal ? 'Showing Original' : 'Compare'}
									</button>
								</div>
							</div>

							<!-- Contextual Active Tool Banner -->
							{#if pickMode}
								<div
									class="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-medium text-indigo-800"
								>
									<span>Click the plain wall/background in the photo to sample its color.</span>
									<button
										type="button"
										onclick={() => (pickMode = false)}
										class="shrink-0 cursor-pointer rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100"
									>
										Cancel
									</button>
								</div>
							{:else if brushMode !== 'none'}
								<div
									class="mb-2.5 flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-medium {brushMode ===
									'restore'
										? 'border-emerald-200 bg-emerald-50 text-emerald-800'
										: 'border-red-200 bg-red-50 text-red-800'}"
								>
									<span>
										Brush active:
										<strong>{brushMode === 'restore' ? 'Restore Subject' : 'Erase Bg'}</strong>
										({brushSizePx} px) — scroll to zoom, Esc to exit.
									</span>
									<button
										type="button"
										onclick={() => setBrushTool('none')}
										class="shrink-0 cursor-pointer rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold ring-1 transition {brushMode ===
										'restore'
											? 'text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
											: 'text-red-700 ring-red-200 hover:bg-red-100'}"
									>
										Done
									</button>
								</div>
							{:else if showOriginal}
								<div
									class="mb-2.5 rounded-xl bg-slate-100 px-3 py-1.5 text-center text-[11px] text-slate-600"
								>
									Viewing original photo — background &amp; color edits still apply on export.
								</div>
							{/if}

							<PhotoCropper
								photo={activePhoto}
								widthMm={activeSize.widthMm}
								heightMm={activeSize.heightMm}
								{showGuides}
								{showOriginal}
								{pickMode}
								{brushMode}
								{brushSizePx}
								onTransformChange={patchActiveTransform}
								onSampleColor={handleSampleColor}
								onStrokeAdd={addActiveStroke}
							/>

							<!-- Compact Framing Controls -->
							<div class="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
								<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
									<label
										class="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-[11px] font-medium text-slate-600"
									>
										<span class="flex justify-between">
											<span>Zoom</span>
											<span class="font-mono text-slate-900 tabular-nums">
												{activePhoto.transform.zoom.toFixed(2)}×
											</span>
										</span>
										<input
											type="range"
											min="0.5"
											max="4"
											step="0.02"
											value={activePhoto.transform.zoom}
											oninput={(e) => patchActiveTransform({ zoom: Number(e.currentTarget.value) })}
											class="mt-1.5 w-full accent-indigo-600"
										/>
									</label>

									<label
										class="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-[11px] font-medium text-slate-600"
									>
										<span class="flex justify-between">
											<span>Straighten</span>
											<span class="font-mono text-slate-900 tabular-nums">
												{activePhoto.transform.fineAngleDeg}°
											</span>
										</span>
										<input
											type="range"
											min="-15"
											max="15"
											step="0.5"
											value={activePhoto.transform.fineAngleDeg}
											oninput={(e) =>
												patchActiveTransform({ fineAngleDeg: Number(e.currentTarget.value) })}
											class="mt-1.5 w-full accent-indigo-600"
										/>
									</label>
								</div>

								<div class="flex flex-wrap items-center gap-1.5">
									<button
										type="button"
										onclick={() => rotateActive(-90)}
										class="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
									>
										↺ 90°
									</button>
									<button
										type="button"
										onclick={() => rotateActive(90)}
										class="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
									>
										↻ 90°
									</button>
									<button
										type="button"
										onclick={() => patchActiveTransform({ flipH: !activePhoto.transform.flipH })}
										class="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition {activePhoto
											.transform.flipH
											? 'border-indigo-500 bg-indigo-50 text-indigo-700'
											: 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}"
									>
										Flip H
									</button>
									<button
										type="button"
										onclick={() => patchActiveTransform({ ...DEFAULT_TRANSFORM })}
										class="ml-auto cursor-pointer text-[11px] font-semibold text-slate-500 hover:text-indigo-600"
									>
										Reset framing
									</button>
								</div>
							</div>
						</section>
					</div>

					<!-- Right: Unified Editor Card + Integrated Print/Export Footer -->
					<div class="lg:col-span-6">
						<section class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
							<!-- Tab Header -->
							<div
								class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-3.5 pb-3 sm:p-4 sm:pb-3"
							>
								<div class="inline-flex rounded-xl bg-slate-100 p-1">
									<button
										type="button"
										onclick={() => selectEditTab('size')}
										class="cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold transition {editTab ===
										'size'
											? 'bg-white text-slate-900 shadow-xs'
											: 'text-slate-600 hover:text-slate-900'}"
									>
										Size
									</button>
									<button
										type="button"
										onclick={() => selectEditTab('bg')}
										class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition {editTab ===
										'bg'
											? 'bg-white text-slate-900 shadow-xs'
											: 'text-slate-600 hover:text-slate-900'}"
									>
										<span>Background</span>
										{#if activePhoto.bg.preset !== 'original'}
											<span class="h-1.5 w-1.5 rounded-full bg-indigo-600" aria-hidden="true"></span>
										{/if}
									</button>
									<button
										type="button"
										onclick={() => selectEditTab('color')}
										class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition {editTab ===
										'color'
											? 'bg-white text-slate-900 shadow-xs'
											: 'text-slate-600 hover:text-slate-900'}"
									>
										<span>Color &amp; Light</span>
										{#if colorModified}
											<span class="h-1.5 w-1.5 rounded-full bg-indigo-600" aria-hidden="true"></span>
										{/if}
									</button>
								</div>

								{#if editTab === 'color' && colorModified}
									<button
										type="button"
										onclick={() => patchActiveColor({ ...DEFAULT_COLOR })}
										class="cursor-pointer text-[11px] font-semibold text-indigo-600 hover:underline"
									>
										Reset color
									</button>
								{:else if editTab === 'bg' && activePhoto.bg.preset !== 'original' && bgSlidersModified}
									<button
										type="button"
										onclick={() =>
											patchActiveBg({
												tolerance: DEFAULT_BG.tolerance,
												feather: DEFAULT_BG.feather,
												hairRefine: DEFAULT_BG.hairRefine,
												decontaminate: DEFAULT_BG.decontaminate,
												edgeShift: DEFAULT_BG.edgeShift,
												globalMode: DEFAULT_BG.globalMode
											})}
										class="cursor-pointer text-[11px] font-semibold text-indigo-600 hover:underline"
									>
										Reset sliders
									</button>
								{/if}
							</div>

							<!-- Tab Body -->
							<div class="p-3.5 sm:p-4">
								{#if editTab === 'size'}
									<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
										{#each PHOTO_PRESETS as preset (preset.id)}
											<button
												type="button"
												onclick={() => (selectedPresetId = preset.id)}
												class="cursor-pointer rounded-xl border p-2.5 text-left transition {selectedPresetId ===
												preset.id
													? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500/20'
													: 'border-slate-200 bg-slate-50/50 hover:border-slate-300'}"
											>
												<div class="flex items-center justify-between gap-1">
													<p class="text-xs font-bold text-slate-900">{preset.name}</p>
													<span
														class="rounded bg-white px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 ring-1 ring-slate-200"
													>
														{preset.region}
													</span>
												</div>
												<p class="mt-0.5 text-[10px] text-slate-500">
													{preset.widthMm}×{preset.heightMm} mm · {preset.hint}
												</p>
											</button>
										{/each}

										<button
											type="button"
											onclick={() => (selectedPresetId = 'custom')}
											class="cursor-pointer rounded-xl border p-2.5 text-left transition {selectedPresetId ===
											'custom'
												? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500/20'
												: 'border-slate-200 bg-slate-50/50 hover:border-slate-300'}"
										>
											<p class="text-xs font-bold text-slate-900">Custom Size</p>
											<p class="mt-0.5 text-[10px] text-slate-500">Exact mm dimensions</p>
										</button>
									</div>

									{#if selectedPresetId === 'custom'}
										<div
											class="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
										>
											<label class="text-xs font-medium text-slate-700">
												Width (mm)
												<input
													type="number"
													min="10"
													max="200"
													step="0.5"
													bind:value={customWidthMm}
													class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
												/>
											</label>
											<label class="text-xs font-medium text-slate-700">
												Height (mm)
												<input
													type="number"
													min="10"
													max="200"
													step="0.5"
													bind:value={customHeightMm}
													class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
												/>
											</label>
										</div>
									{/if}

									{#if effectiveDpiEstimate < 180}
										<p
											class="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
										>
											Source resolution is ~{effectiveDpiEstimate} DPI at this size. Zoom out
											slightly or use a sharper photo for crisp 300 DPI prints.
										</p>
									{/if}
								{:else if editTab === 'bg'}
									<div class="space-y-3.5">
										<p class="text-[11px] leading-relaxed text-slate-500">
											Works best on plain studio walls or solid backdrops. Processing runs locally in
											your browser.
										</p>

										<div class="flex flex-wrap gap-1.5">
											{#each BG_PRESETS as preset (preset.key)}
												<button
													type="button"
													onclick={() => applyBgPreset(preset.key, preset.color)}
													class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition {activePhoto
														.bg.preset === preset.key
														? 'border-indigo-600 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-500/20'
														: 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}"
												>
													{#if preset.key === 'original'}
														<span class="text-[10px]">⊘</span>
													{:else if preset.key === 'transparent'}
														<span
															class="h-3.5 w-3.5 rounded-full border border-slate-300 bg-[linear-gradient(45deg,#cbd5e1_25%,transparent_25%,transparent_75%,#cbd5e1_75%),linear-gradient(45deg,#cbd5e1_25%,#ffffff_25%,#ffffff_75%,#cbd5e1_75%)] bg-size-[6px_6px] bg-position-[0_0,3px_3px]"
														></span>
													{:else}
														<span
															class="h-3.5 w-3.5 rounded-full border border-slate-300"
															style="background-color: {preset.color}"
														></span>
													{/if}
													<span>{preset.label}</span>
												</button>
											{/each}

											<label
												class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold {activePhoto
													.bg.preset === 'custom'
													? 'border-indigo-600 bg-indigo-50 text-indigo-700'
													: 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}"
											>
												<input
													type="color"
													value={activePhoto.bg.targetColor === 'transparent'
														? '#0B63B8'
														: activePhoto.bg.targetColor}
													oninput={(e) => applyBgPreset('custom', e.currentTarget.value)}
													class="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
												/>
												<span>Custom</span>
											</label>
										</div>

										{#if activePhoto.bg.preset !== 'original'}
											<div class="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
												<div class="flex flex-wrap items-center justify-between gap-2">
													<div class="flex items-center gap-2 text-xs text-slate-700">
														<span
															class="h-4 w-4 rounded border border-slate-300"
															style="background-color: {activePhoto.bg.sampleColor}"
														></span>
														<span class="font-medium">
															{activePhoto.bg.autoSample
																? 'Auto-detected wall'
																: `Picked ${activePhoto.bg.sampleColor}`}
														</span>
													</div>
													<div class="flex items-center gap-1.5">
														<button
															type="button"
															aria-pressed={pickMode}
															onclick={togglePickMode}
															class="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition {pickMode
																? 'bg-indigo-600 text-white'
																: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}"
														>
															{pickMode ? 'Cancel Pick' : 'Eyedropper'}
														</button>
														{#if !activePhoto.bg.autoSample}
															<button
																type="button"
																onclick={() => patchActiveBg({ autoSample: true })}
																class="cursor-pointer text-[11px] font-semibold text-indigo-600 hover:underline"
															>
																Auto
															</button>
														{/if}
													</div>
												</div>

												<!-- Primary flood-fill threshold -->
												<label class="block text-[11px] font-medium text-slate-600">
													<span class="flex justify-between">
														<span>Color Tolerance</span>
														<span class="font-mono text-slate-900">{activePhoto.bg.tolerance}</span>
													</span>
													<input
														type="range"
														min="5"
														max="100"
														step="1"
														value={activePhoto.bg.tolerance}
														oninput={(e) =>
															patchActiveBg({ tolerance: Number(e.currentTarget.value) })}
														class="mt-1 w-full accent-indigo-600"
													/>
												</label>

												<!-- Manual touch-up brush -->
												<div class="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
													<div class="flex flex-wrap items-center justify-between gap-2">
														<span class="text-xs font-bold text-slate-800">Manual Touch-Up</span>
														{#if activePhoto.bgStrokes.length > 0}
															<div class="flex items-center gap-2">
																<button
																	type="button"
																	onclick={undoActiveStroke}
																	class="cursor-pointer text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:underline"
																>
																	Undo
																</button>
																<button
																	type="button"
																	onclick={clearActiveStrokes}
																	class="cursor-pointer text-[11px] font-semibold text-red-600 hover:underline"
																>
																	Clear ({activePhoto.bgStrokes.length})
																</button>
															</div>
														{/if}
													</div>

													<div class="flex flex-wrap gap-1.5">
														<button
															type="button"
															aria-pressed={brushMode === 'none'}
															onclick={() => setBrushTool('none')}
															class="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition {brushMode ===
															'none'
																? 'border-slate-900 bg-slate-900 text-white'
																: 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'}"
														>
															Off (Pan)
														</button>
														<button
															type="button"
															aria-pressed={brushMode === 'restore'}
															onclick={() => setBrushTool('restore')}
															class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition {brushMode ===
															'restore'
																? 'border-emerald-600 bg-emerald-600 text-white'
																: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}"
														>
															<span class="h-2 w-2 rounded-full bg-current" aria-hidden="true"></span>
															<span>Restore</span>
														</button>
														<button
															type="button"
															aria-pressed={brushMode === 'erase'}
															onclick={() => setBrushTool('erase')}
															class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition {brushMode ===
															'erase'
																? 'border-red-600 bg-red-600 text-white'
																: 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'}"
														>
															<span class="h-2 w-2 rounded-full bg-current" aria-hidden="true"></span>
															<span>Erase Bg</span>
														</button>
													</div>

													{#if brushMode !== 'none'}
														<label class="block text-[11px] font-medium text-slate-600">
															<span class="flex justify-between">
																<span>Brush Size</span>
																<span class="font-mono text-slate-900">{brushSizePx} px</span>
															</span>
															<input
																type="range"
																min="6"
																max="60"
																step="2"
																bind:value={brushSizePx}
																class="mt-1 w-full {brushMode === 'restore'
																	? 'accent-emerald-600'
																	: 'accent-red-600'}"
															/>
														</label>
													{/if}
												</div>

												<!-- Collapsible Edge Refinement Drawer (default: hidden) -->
												<div class="overflow-hidden rounded-xl border border-slate-200 bg-white">
													<button
														type="button"
														aria-expanded={showAdvancedBg}
														aria-controls="bg-edge-controls"
														onclick={() => (showAdvancedBg = !showAdvancedBg)}
														class="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left transition {showAdvancedBg
															? 'hover:bg-slate-50'
															: 'bg-indigo-50/30 hover:bg-indigo-50/60'}"
													>
														<div class="min-w-0">
															<div class="flex items-center gap-1.5">
																<span class="text-xs font-bold text-slate-800">
																	More Edge Adjustments
																</span>
																{#if bgEdgesModified}
																	<span
																		class="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700"
																	>
																		Modified
																	</span>
																{/if}
															</div>
															<p class="mt-0.5 truncate text-[10px] text-slate-500">
																Feather {activePhoto.bg.feather} · Hair {activePhoto.bg.hairRefine}px
																· Halo {activePhoto.bg.decontaminate}% · Shift
																{activePhoto.bg.edgeShift > 0
																	? `+${activePhoto.bg.edgeShift}`
																	: activePhoto.bg.edgeShift}px
															</p>
														</div>
														<span
															class="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold {showAdvancedBg
																? 'bg-slate-100 text-slate-600'
																: 'bg-indigo-100/80 text-indigo-700'}"
														>
															<span>{showAdvancedBg ? 'Hide' : 'Show'}</span>
															<svg
																xmlns="http://www.w3.org/2000/svg"
																viewBox="0 0 24 24"
																fill="none"
																stroke="currentColor"
																stroke-width="2"
																stroke-linecap="round"
																stroke-linejoin="round"
																class="h-3 w-3 transition-transform {showAdvancedBg ? 'rotate-180' : ''}"
																aria-hidden="true"
															>
																<path d="m6 9 6 6 6-6" />
															</svg>
														</span>
													</button>

													{#if showAdvancedBg}
														<div
															id="bg-edge-controls"
															class="space-y-3 border-t border-slate-100 p-3"
														>
															<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
																<label class="block text-[11px] font-medium text-slate-600">
																	<span class="flex justify-between">
																		<span>Edge Softness</span>
																		<span class="font-mono text-slate-900">
																			{activePhoto.bg.feather}
																		</span>
																	</span>
																	<input
																		type="range"
																		min="0"
																		max="4"
																		step="0.5"
																		value={activePhoto.bg.feather}
																		oninput={(e) =>
																			patchActiveBg({ feather: Number(e.currentTarget.value) })}
																		class="mt-1 w-full accent-indigo-600"
																	/>
																</label>

																<label class="block text-[11px] font-medium text-slate-600">
																	<span class="flex justify-between">
																		<span>Hair Edge Refine</span>
																		<span class="font-mono text-slate-900">
																			{activePhoto.bg.hairRefine} px
																		</span>
																	</span>
																	<input
																		type="range"
																		min="0"
																		max="6"
																		step="1"
																		value={activePhoto.bg.hairRefine}
																		oninput={(e) =>
																			patchActiveBg({ hairRefine: Number(e.currentTarget.value) })}
																		class="mt-1 w-full accent-indigo-600"
																	/>
																</label>

																<label class="block text-[11px] font-medium text-slate-600">
																	<span class="flex justify-between">
																		<span>Halo Removal</span>
																		<span class="font-mono text-slate-900">
																			{activePhoto.bg.decontaminate}%
																		</span>
																	</span>
																	<input
																		type="range"
																		min="0"
																		max="100"
																		step="5"
																		value={activePhoto.bg.decontaminate}
																		oninput={(e) =>
																			patchActiveBg({
																				decontaminate: Number(e.currentTarget.value)
																			})}
																		class="mt-1 w-full accent-indigo-600"
																	/>
																</label>

																<label class="block text-[11px] font-medium text-slate-600">
																	<span class="flex justify-between">
																		<span>Edge Shift</span>
																		<span class="font-mono text-slate-900">
																			{activePhoto.bg.edgeShift > 0
																				? `+${activePhoto.bg.edgeShift}`
																				: activePhoto.bg.edgeShift} px
																		</span>
																	</span>
																	<input
																		type="range"
																		min="-2"
																		max="3"
																		step="1"
																		value={activePhoto.bg.edgeShift}
																		oninput={(e) =>
																			patchActiveBg({ edgeShift: Number(e.currentTarget.value) })}
																		class="mt-1 w-full accent-indigo-600"
																	/>
																</label>
															</div>

															<label class="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
																<input
																	type="checkbox"
																	checked={activePhoto.bg.globalMode}
																	onchange={(e) =>
																		patchActiveBg({ globalMode: e.currentTarget.checked })}
																	class="h-3.5 w-3.5 rounded text-indigo-600"
																/>
																<span>Global replace (removes enclosed gaps too)</span>
															</label>
														</div>
													{/if}
												</div>
											</div>
										{/if}
									</div>
								{:else}
									<div class="space-y-3">
										<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
											<label
												class="block rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-[11px] text-slate-600"
											>
												<span class="flex justify-between font-medium">
													<span>Brightness</span>
													<span class="font-mono text-slate-900">
														{activePhoto.color.brightness}
													</span>
												</span>
												<input
													type="range"
													min="-60"
													max="60"
													step="2"
													value={activePhoto.color.brightness}
													oninput={(e) =>
														patchActiveColor({ brightness: Number(e.currentTarget.value) })}
													class="mt-1.5 w-full accent-indigo-600"
												/>
											</label>

											<label
												class="block rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-[11px] text-slate-600"
											>
												<span class="flex justify-between font-medium">
													<span>Contrast</span>
													<span class="font-mono text-slate-900">{activePhoto.color.contrast}</span>
												</span>
												<input
													type="range"
													min="-60"
													max="60"
													step="2"
													value={activePhoto.color.contrast}
													oninput={(e) =>
														patchActiveColor({ contrast: Number(e.currentTarget.value) })}
													class="mt-1.5 w-full accent-indigo-600"
												/>
											</label>

											<label
												class="block rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-[11px] text-slate-600"
											>
												<span class="flex justify-between font-medium">
													<span>Saturation</span>
													<span class="font-mono text-slate-900">
														{activePhoto.color.saturation}
													</span>
												</span>
												<input
													type="range"
													min="-100"
													max="80"
													step="2"
													value={activePhoto.color.saturation}
													oninput={(e) =>
														patchActiveColor({ saturation: Number(e.currentTarget.value) })}
													class="mt-1.5 w-full accent-indigo-600"
												/>
											</label>

											<label
												class="block rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-[11px] text-slate-600"
											>
												<span class="flex justify-between font-medium">
													<span>Warmth</span>
													<span class="font-mono text-slate-900">{activePhoto.color.warmth}</span>
												</span>
												<input
													type="range"
													min="-60"
													max="60"
													step="2"
													value={activePhoto.color.warmth}
													oninput={(e) =>
														patchActiveColor({ warmth: Number(e.currentTarget.value) })}
													class="mt-1.5 w-full accent-indigo-600"
												/>
											</label>
										</div>

										<label class="flex cursor-pointer items-center gap-2 pt-0.5 text-xs text-slate-700">
											<input
												type="checkbox"
												checked={activePhoto.color.grayscale}
												onchange={(e) =>
													patchActiveColor({ grayscale: e.currentTarget.checked })}
												class="h-3.5 w-3.5 rounded text-indigo-600"
											/>
											<span>Black &amp; White</span>
										</label>
									</div>
								{/if}
							</div>

							<!-- Integrated Single Download & Send to Print Sheet Footer -->
							<div class="space-y-3 border-t border-slate-100 bg-slate-50/70 p-3.5 sm:p-4">
								<!-- Single Photo Download (Prominent) -->
								<div class="rounded-xl border border-emerald-200/80 bg-white p-3 shadow-xs">
									<div class="mb-2 flex flex-wrap items-center justify-between gap-1.5">
										<span class="text-[11px] font-bold tracking-wide text-slate-700 uppercase">
											Download Single Photo
										</span>
										<span class="text-[11px] text-slate-500 tabular-nums">
											{activeSize.name} · {mmToPx(activeSize.widthMm, 300)}×{mmToPx(
												activeSize.heightMm,
												300
											)}px @ 300 DPI
										</span>
									</div>
									<div class="grid grid-cols-2 gap-2">
										<button
											type="button"
											disabled={isExporting}
											onclick={() => void exportSinglePhoto('jpg')}
											class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
										>
											<svg
												xmlns="http://www.w3.org/2000/svg"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												stroke-width="2"
												stroke-linecap="round"
												stroke-linejoin="round"
												class="h-3.5 w-3.5 shrink-0"
												aria-hidden="true"
											>
												<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
												<polyline points="7 10 12 15 17 10" />
												<line x1="12" x2="12" y1="15" y2="3" />
											</svg>
											<span>Download .JPG</span>
										</button>
										<button
											type="button"
											disabled={isExporting}
											onclick={() => void exportSinglePhoto('png')}
											class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
										>
											<svg
												xmlns="http://www.w3.org/2000/svg"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												stroke-width="2"
												stroke-linecap="round"
												stroke-linejoin="round"
												class="h-3.5 w-3.5 shrink-0"
												aria-hidden="true"
											>
												<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
												<polyline points="7 10 12 15 17 10" />
												<line x1="12" x2="12" y1="15" y2="3" />
											</svg>
											<span>Download .PNG</span>
										</button>
									</div>
								</div>

								<!-- Send to Print Sheet -->
								<div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
									<span class="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
										Print Sheet ({activePaperBase.name})
									</span>

									<div class="flex flex-wrap items-center gap-1.5">
										<div
											class="inline-flex items-center rounded-xl border border-slate-300 bg-white p-0.5"
										>
											<button
												type="button"
												aria-label="Decrease quantity"
												onclick={() => setAddQuantity(addQuantity - 1)}
												class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
											>
												−
											</button>
											<input
												type="number"
												min="1"
												max="100"
												aria-label="Quantity to add"
												bind:value={addQuantity}
												onblur={() => setAddQuantity(addQuantity)}
												class="w-10 bg-transparent text-center font-mono text-xs font-semibold text-slate-900 focus:outline-none"
											/>
											<button
												type="button"
												aria-label="Increase quantity"
												onclick={() => setAddQuantity(addQuantity + 1)}
												class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
											>
												+
											</button>
										</div>

										<button
											type="button"
											onclick={() => addActiveToSheet(addQuantity, true)}
											class="cursor-pointer rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
										>
											Add {addQuantity}× to Sheet
										</button>

										<button
											type="button"
											onclick={fillSheetWithActive}
											class="cursor-pointer rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
										>
											Fill ({maxFillInfo.count}×)
										</button>
									</div>
								</div>
							</div>
						</section>
					</div>
				</div>
			{:else}
				<!-- PRINT SHEET MODE -->
				<div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
					<!-- Left: Sticky Live Sheet Preview -->
					<div class="space-y-3 lg:sticky lg:top-20 lg:col-span-7">
						<div
							class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-xs"
						>
							<div class="flex flex-wrap items-center gap-2 text-xs">
								<span class="font-bold text-slate-900">{activePaperBase.name}</span>
								<span class="text-slate-400 tabular-nums">
									{paperDims.widthMm}×{paperDims.heightMm} mm · {orientation === 'portrait'
										? 'Portrait'
										: 'Landscape'}
								</span>
							</div>
							<div class="flex items-center gap-1.5 text-[11px] font-semibold">
								<span
									class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-indigo-700 ring-1 ring-inset ring-indigo-600/15 tabular-nums"
								>
									{sheetLayout.placed.length} placed
								</span>
								{#if sheetLayout.overflowCount > 0}
									<span
										class="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800 ring-1 ring-inset ring-amber-600/20 tabular-nums"
									>
										{sheetLayout.overflowCount} overflow
									</span>
								{/if}
							</div>
						</div>

						{#if sheetLayout.overflowCount > 0}
							<div
								role="alert"
								class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800"
							>
								<strong>{sheetLayout.overflowCount}</strong> photo{sheetLayout.overflowCount === 1
									? ''
									: 's'} did not fit on this {activePaperBase.name} sheet. Switch to a larger paper
								(e.g. <strong>A4</strong>), reduce margins/gaps, or lower quantities.
							</div>
						{/if}

						<PrintSheetPreview
							{photos}
							placed={sheetLayout.placed}
							paperWmm={paperDims.widthMm}
							paperHmm={paperDims.heightMm}
							paperName={activePaperBase.name}
							{cutGuides}
							{showFooterLabel}
						/>
					</div>

					<!-- Right: Compact Queue, Paper & Export Cards -->
					<div class="space-y-3 lg:col-span-5">
						<!-- Sheet Items Queue (Mix-and-Match) -->
						<section class="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
							<div class="flex items-center justify-between gap-2">
								<h2 class="text-xs font-bold tracking-wide text-slate-600 uppercase">
									Photos on Sheet ({totalQueuedCopies})
								</h2>
								<button
									type="button"
									onclick={() => switchMode('edit')}
									class="cursor-pointer text-[11px] font-semibold text-indigo-600 hover:underline"
								>
									+ Add more sizes
								</button>
							</div>

							{#if entryListView.length === 0}
								<div
									class="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center"
								>
									<p class="text-xs font-medium text-slate-600">Sheet is empty right now.</p>
									<div class="mt-2.5 flex flex-wrap justify-center gap-2">
										{#if activePhoto}
											<button
												type="button"
												onclick={fillSheetWithActive}
												class="cursor-pointer rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
											>
												Fill with {maxFillInfo.count}× {activeSize.name}
											</button>
										{/if}
										<button
											type="button"
											onclick={() => switchMode('edit')}
											class="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
										>
											Back to Edit
										</button>
									</div>
								</div>
							{:else}
								<div class="mt-2.5 space-y-2">
									{#each entryListView as row (row.entry.id)}
										<div
											class="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2"
										>
											{#if row.photo}
												<img
													src={row.photo.originalUrl}
													alt=""
													class="h-10 w-8 shrink-0 rounded object-cover ring-1 ring-slate-200"
												/>
											{/if}
											<div class="min-w-0 flex-1">
												<p class="truncate text-xs font-bold text-slate-900">{row.entry.label}</p>
												<p class="truncate text-[10px] text-slate-500">
													{row.photo?.name ?? 'Photo'} · {row.entry.widthMm}×{row.entry.heightMm} mm
												</p>
											</div>
											<div class="flex items-center gap-1">
												<button
													type="button"
													aria-label="Decrease quantity"
													onclick={() => updateEntryQty(row.entry.id, row.entry.quantity - 1)}
													class="flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
												>
													−
												</button>
												<span class="w-6 text-center font-mono text-xs font-semibold tabular-nums">
													{row.entry.quantity}
												</span>
												<button
													type="button"
													aria-label="Increase quantity"
													onclick={() => updateEntryQty(row.entry.id, row.entry.quantity + 1)}
													class="flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
												>
													+
												</button>
												<button
													type="button"
													aria-label="Remove entry"
													onclick={() => removeEntry(row.entry.id)}
													class="ml-1 cursor-pointer rounded p-1 text-xs text-slate-400 hover:bg-red-50 hover:text-red-600"
												>
													✕
												</button>
											</div>
										</div>
									{/each}
								</div>
							{/if}
						</section>

						<!-- Paper & Collapsible Layout Controls -->
						<section class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
							<div class="p-3.5 sm:p-4">
								<div class="flex items-center justify-between gap-2">
									<h2 class="text-xs font-bold tracking-wide text-slate-600 uppercase">Paper</h2>
									<div class="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
										<button
											type="button"
											onclick={() => (orientation = 'portrait')}
											class="cursor-pointer rounded-md px-2.5 py-0.5 {orientation === 'portrait'
												? 'bg-white text-slate-900 shadow-xs'
												: 'text-slate-600'}"
										>
											Portrait
										</button>
										<button
											type="button"
											onclick={() => (orientation = 'landscape')}
											class="cursor-pointer rounded-md px-2.5 py-0.5 {orientation === 'landscape'
												? 'bg-white text-slate-900 shadow-xs'
												: 'text-slate-600'}"
										>
											Landscape
										</button>
									</div>
								</div>

								<div class="mt-2.5 grid grid-cols-2 gap-2">
									{#each PAPER_PRESETS as paper (paper.id)}
										<button
											type="button"
											onclick={() => (paperId = paper.id)}
											class="cursor-pointer rounded-xl border px-3 py-2 text-left transition {paperId ===
											paper.id
												? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500/20'
												: 'border-slate-200 bg-slate-50/50 hover:border-slate-300'}"
										>
											<p class="text-xs font-bold text-slate-900">{paper.name}</p>
											<p class="text-[10px] text-slate-500">
												{paper.widthMm}×{paper.heightMm} mm
											</p>
										</button>
									{/each}
								</div>

								<div class="mt-2">
									<button
										type="button"
										onclick={() => (paperId = 'custom')}
										class="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold {paperId ===
										'custom'
											? 'border-indigo-600 bg-indigo-50 text-indigo-700'
											: 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}"
									>
										Custom Paper Size
									</button>
								</div>

								{#if paperId === 'custom'}
									<div
										class="mt-2.5 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5"
									>
										<label class="text-[11px] font-medium text-slate-600">
											Width (mm)
											<input
												type="number"
												min="40"
												max="450"
												bind:value={customPaperW}
												class="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
											/>
										</label>
										<label class="text-[11px] font-medium text-slate-600">
											Height (mm)
											<input
												type="number"
												min="40"
												max="600"
												bind:value={customPaperH}
												class="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
											/>
										</label>
									</div>
								{/if}
							</div>

							<!-- Collapsible Margins & Cut Guides Drawer (default: hidden) -->
							<div class="border-t border-slate-100">
								<button
									type="button"
									aria-expanded={showAdvancedSheet}
									aria-controls="sheet-layout-controls"
									onclick={() => (showAdvancedSheet = !showAdvancedSheet)}
									class="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition sm:px-4 {showAdvancedSheet
										? 'hover:bg-slate-50'
										: 'bg-indigo-50/30 hover:bg-indigo-50/60'}"
								>
									<div class="min-w-0">
										<p class="text-xs font-bold text-slate-800">Margins, Gap &amp; Cut Guides</p>
										<p class="mt-0.5 truncate text-[10px] text-slate-500">
											Margin {marginMm}mm · Gap {gapMm}mm · {cutGuideLabel}
										</p>
									</div>
									<span
										class="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold {showAdvancedSheet
											? 'bg-slate-100 text-slate-600'
											: 'bg-indigo-100/80 text-indigo-700'}"
									>
										<span>{showAdvancedSheet ? 'Hide' : 'Show'}</span>
										<svg
											xmlns="http://www.w3.org/2000/svg"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linecap="round"
											stroke-linejoin="round"
											class="h-3 w-3 transition-transform {showAdvancedSheet ? 'rotate-180' : ''}"
											aria-hidden="true"
										>
											<path d="m6 9 6 6 6-6" />
										</svg>
									</span>
								</button>

								{#if showAdvancedSheet}
									<div
										id="sheet-layout-controls"
										class="space-y-3 border-t border-slate-100 p-3.5 sm:p-4"
									>
										<div class="grid grid-cols-2 gap-3">
											<label class="text-[11px] font-medium text-slate-600">
												<span class="flex justify-between">
													<span>Margin</span>
													<span class="font-mono text-slate-900">{marginMm} mm</span>
												</span>
												<input
													type="range"
													min="0"
													max="20"
													step="1"
													bind:value={marginMm}
													class="mt-1 w-full accent-indigo-600"
												/>
											</label>
											<label class="text-[11px] font-medium text-slate-600">
												<span class="flex justify-between">
													<span>Gap</span>
													<span class="font-mono text-slate-900">{gapMm} mm</span>
												</span>
												<input
													type="range"
													min="0"
													max="12"
													step="0.5"
													bind:value={gapMm}
													class="mt-1 w-full accent-indigo-600"
												/>
											</label>
										</div>

										<div>
											<p class="mb-1.5 text-[11px] font-medium text-slate-600">Cut Guides</p>
											<div class="flex flex-wrap gap-1.5">
												{#each CUT_GUIDE_OPTIONS as opt (opt.key)}
													<button
														type="button"
														onclick={() => (cutGuides = opt.key)}
														class="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold {cutGuides ===
														opt.key
															? 'border-indigo-600 bg-indigo-50 text-indigo-700'
															: 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}"
													>
														{opt.label}
													</button>
												{/each}
											</div>
										</div>

										<label class="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
											<input
												type="checkbox"
												bind:checked={showFooterLabel}
												class="h-3.5 w-3.5 rounded text-indigo-600"
											/>
											<span>Print 100% scale info label at bottom</span>
										</label>
									</div>
								{/if}
							</div>
						</section>

						<!-- Export Print Sheet -->
						<section class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
							<div class="p-3.5 sm:p-4">
								<h2 class="text-xs font-bold tracking-wide text-slate-600 uppercase">
									Export &amp; Print
								</h2>

								<div class="mt-2.5 flex flex-wrap gap-2">
									<button
										type="button"
										disabled={sheetLayout.placed.length === 0 || isExporting}
										onclick={() => void exportPrintSheet('pdf')}
										class="flex-1 cursor-pointer rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
									>
										{isExporting ? 'Generating...' : 'Download .PDF (Exact Scale)'}
									</button>
									<button
										type="button"
										disabled={sheetLayout.placed.length === 0 || isExporting}
										onclick={() => void handlePrintDirectly()}
										class="cursor-pointer rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
									>
										Print
									</button>
								</div>

								<div class="mt-2 flex gap-2">
									<button
										type="button"
										disabled={sheetLayout.placed.length === 0 || isExporting}
										onclick={() => void exportPrintSheet('jpg')}
										class="flex-1 cursor-pointer rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
									>
										.JPG Sheet
									</button>
									<button
										type="button"
										disabled={sheetLayout.placed.length === 0 || isExporting}
										onclick={() => void exportPrintSheet('png')}
										class="flex-1 cursor-pointer rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
									>
										.PNG Sheet
									</button>
								</div>

								<p class="mt-2.5 text-[10px] leading-relaxed text-slate-500">
									Tip: When printing the PDF, select <strong>Actual Size / 100%</strong> (turn off
									"Fit to Page") so photos match exact millimeter dimensions.
								</p>
							</div>

							<!-- Collapsible Quality & DPI Drawer (default: hidden) -->
							<div class="border-t border-slate-100">
								<button
									type="button"
									aria-expanded={showExportOptions}
									aria-controls="sheet-export-options"
									onclick={() => (showExportOptions = !showExportOptions)}
									class="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition sm:px-4 {showExportOptions
										? 'hover:bg-slate-50'
										: 'bg-slate-50/70 hover:bg-slate-100/80'}"
								>
									<span class="text-xs font-semibold text-slate-700">Quality &amp; DPI</span>
									<span class="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
										<span class="font-mono tabular-nums">{sheetDpi} DPI · {jpgQuality}%</span>
										<svg
											xmlns="http://www.w3.org/2000/svg"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linecap="round"
											stroke-linejoin="round"
											class="h-3 w-3 transition-transform {showExportOptions ? 'rotate-180' : ''}"
											aria-hidden="true"
										>
											<path d="m6 9 6 6 6-6" />
										</svg>
									</span>
								</button>

								{#if showExportOptions}
									<div
										id="sheet-export-options"
										class="space-y-3 border-t border-slate-100 p-3.5 sm:p-4"
									>
										<label class="block text-[11px] font-medium text-slate-600">
											Export DPI
											<select
												bind:value={sheetDpi}
												class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
											>
												{#each DPI_OPTIONS as opt (opt.value)}
													<option value={opt.value}>{opt.label}</option>
												{/each}
											</select>
										</label>

										<label class="block text-[11px] font-medium text-slate-600">
											<span class="flex justify-between">
												<span>JPEG / PDF Quality</span>
												<span class="font-mono text-slate-900">{jpgQuality}%</span>
											</span>
											<input
												type="range"
												min="75"
												max="100"
												step="1"
												bind:value={jpgQuality}
												class="mt-1 w-full accent-indigo-600"
											/>
										</label>
									</div>
								{/if}
							</div>
						</section>
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>

<!-- Floating Toast -->
{#if statusMessage}
	<div
		role="status"
		aria-live="polite"
		class="fixed right-4 bottom-4 z-40 flex max-w-sm items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs font-medium text-slate-800 shadow-lg ring-1 ring-slate-900/5"
	>
		<span
			class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-700"
		>
			✓
		</span>
		<span class="flex-1 leading-snug">{statusMessage}</span>
		<button
			type="button"
			onclick={dismissToast}
			aria-label="Dismiss notification"
			class="shrink-0 cursor-pointer text-slate-400 hover:text-slate-700"
		>
			✕
		</button>
	</div>
{/if}

{#if showCameraModal}
	<CameraModal
		onCapture={(blob: Blob) => void handleCameraCapture(blob)}
		onClose={() => (showCameraModal = false)}
	/>
{/if}

{#if showLeaveModal}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			tabindex="-1"
			aria-label="Cancel navigation"
			onclick={cancelLeave}
			class="fixed inset-0 cursor-default bg-slate-900/50 backdrop-blur-sm"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="leave-modal-title"
			class="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
		>
			<h2 id="leave-modal-title" class="text-base font-bold text-slate-900">
				Leave IDPhotoSheet and discard workspace?
			</h2>
			<p class="mt-1.5 text-sm leading-relaxed text-slate-600">
				All portraits and print layouts stay strictly in browser memory. Export your photos or PDF
				before leaving this page.
			</p>
			<div class="mt-5 flex justify-end gap-2">
				<button
					type="button"
					onclick={cancelLeave}
					class="cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
				>
					Stay Here
				</button>
				<button
					type="button"
					onclick={confirmLeave}
					class="cursor-pointer rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
				>
					Leave &amp; Clear
				</button>
			</div>
		</div>
	</div>
{/if}
