import {
	mmToPx,
	type CutGuideStyle,
	type PhotoItem,
	type PlacedPrintItem,
	type SheetEntry,
	type SheetLayoutResult
} from '../types/photo';
import { loadImageElement, renderProcessedPhotoCanvas } from './photoRender';

const MAX_SHEET_SIDE_PX = 5200;

export function computeMaxFillCount(
	paperWmm: number,
	paperHmm: number,
	marginMm: number,
	gapMm: number,
	photoWmm: number,
	photoHmm: number
): { count: number; cols: number; rows: number } {
	const usableW = paperWmm - marginMm * 2;
	const usableH = paperHmm - marginMm * 2;
	if (usableW < photoWmm || usableH < photoHmm) {
		return { count: 0, cols: 0, rows: 0 };
	}
	const cols = Math.floor((usableW + gapMm) / (photoWmm + gapMm));
	const rows = Math.floor((usableH + gapMm) / (photoHmm + gapMm));
	return { count: Math.max(0, cols * rows), cols: Math.max(0, cols), rows: Math.max(0, rows) };
}

/** Shelf-packing layout for mixing multiple ID photo sizes on one sheet. */
export function computeSheetLayout(
	entries: SheetEntry[],
	paperWmm: number,
	paperHmm: number,
	marginMm: number,
	gapMm: number,
	reserveFooterMm = 0
): SheetLayoutResult {
	const expanded: {
		entryId: string;
		photoId: string;
		label: string;
		widthMm: number;
		heightMm: number;
	}[] = [];

	for (const entry of entries) {
		const qty = Math.max(0, Math.floor(entry.quantity));
		for (let i = 0; i < qty; i++) {
			expanded.push({
				entryId: entry.id,
				photoId: entry.photoId,
				label: entry.label,
				widthMm: entry.widthMm,
				heightMm: entry.heightMm
			});
		}
	}

	// Sort tallest first so rows pack neatly
	expanded.sort((a, b) => b.heightMm - a.heightMm || b.widthMm - a.widthMm);

	const usableW = paperWmm - marginMm * 2;
	const usableH = paperHmm - marginMm * 2 - reserveFooterMm;
	const placed: PlacedPrintItem[] = [];

	let cursorX = marginMm;
	let cursorY = marginMm;
	let rowH = 0;
	let overflowCount = 0;
	let maxBottom = marginMm;

	for (const item of expanded) {
		if (item.widthMm > usableW + 0.01 || item.heightMm > usableH + 0.01) {
			overflowCount++;
			continue;
		}

		if (cursorX > marginMm && cursorX + item.widthMm > marginMm + usableW + 0.01) {
			cursorX = marginMm;
			cursorY += rowH + gapMm;
			rowH = 0;
		}

		if (cursorY + item.heightMm > marginMm + usableH + 0.01) {
			overflowCount++;
			continue;
		}

		placed.push({
			entryId: item.entryId,
			photoId: item.photoId,
			label: item.label,
			xMm: cursorX,
			yMm: cursorY,
			widthMm: item.widthMm,
			heightMm: item.heightMm
		});

		cursorX += item.widthMm + gapMm;
		rowH = Math.max(rowH, item.heightMm);
		maxBottom = Math.max(maxBottom, cursorY + item.heightMm);
	}

	return {
		placed,
		overflowCount,
		totalRequested: expanded.length,
		usedHeightMm: Math.max(0, maxBottom - marginMm)
	};
}

export function getSafeSheetPixelSize(
	paperWmm: number,
	paperHmm: number,
	requestedDpi: number
): { widthPx: number; heightPx: number; effectiveDpi: number; wasCapped: boolean } {
	let widthPx = mmToPx(paperWmm, requestedDpi);
	let heightPx = mmToPx(paperHmm, requestedDpi);
	const maxSide = Math.max(widthPx, heightPx);

	if (maxSide > MAX_SHEET_SIDE_PX) {
		const ratio = MAX_SHEET_SIDE_PX / maxSide;
		widthPx = Math.max(1, Math.round(widthPx * ratio));
		heightPx = Math.max(1, Math.round(heightPx * ratio));
		return {
			widthPx,
			heightPx,
			effectiveDpi: Math.round(requestedDpi * ratio),
			wasCapped: true
		};
	}

	return { widthPx, heightPx, effectiveDpi: requestedDpi, wasCapped: false };
}

function drawCutGuides(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	guide: CutGuideStyle,
	pxPerMm: number
): void {
	if (guide === 'none') return;
	const lw = Math.max(1, Math.round(pxPerMm * 0.14));

	ctx.save();
	if (guide === 'border') {
		ctx.strokeStyle = '#94A3B8';
		ctx.lineWidth = lw;
		ctx.strokeRect(x, y, w, h);
	} else if (guide === 'dashed') {
		ctx.strokeStyle = '#64748B';
		ctx.lineWidth = lw;
		const dash = Math.max(3, Math.round(pxPerMm * 1.4));
		ctx.setLineDash([dash, dash]);
		ctx.strokeRect(x - lw, y - lw, w + lw * 2, h + lw * 2);
	} else if (guide === 'corners') {
		ctx.strokeStyle = '#334155';
		ctx.lineWidth = lw;
		const len = Math.max(4, Math.round(pxPerMm * 2.2));
		const off = Math.max(1, Math.round(pxPerMm * 0.35));

		ctx.beginPath();
		// Top-left
		ctx.moveTo(x - off, y + len);
		ctx.lineTo(x - off, y - off);
		ctx.lineTo(x + len, y - off);
		// Top-right
		ctx.moveTo(x + w - len, y - off);
		ctx.lineTo(x + w + off, y - off);
		ctx.lineTo(x + w + off, y + len);
		// Bottom-right
		ctx.moveTo(x + w + off, y + h - len);
		ctx.lineTo(x + w + off, y + h + off);
		ctx.lineTo(x + w - len, y + h + off);
		// Bottom-left
		ctx.moveTo(x + len, y + h + off);
		ctx.lineTo(x - off, y + h + off);
		ctx.lineTo(x - off, y + h - len);
		ctx.stroke();
	}
	ctx.restore();
}

export interface RenderSheetParams {
	photos: PhotoItem[];
	placed: PlacedPrintItem[];
	paperWmm: number;
	paperHmm: number;
	dpi: number;
	cutGuides: CutGuideStyle;
	showFooterLabel: boolean;
	paperName: string;
}

export async function renderPrintSheetCanvas(
	params: RenderSheetParams
): Promise<{ canvas: HTMLCanvasElement; effectiveDpi: number; wasCapped: boolean }> {
	const safe = getSafeSheetPixelSize(params.paperWmm, params.paperHmm, params.dpi);
	const pxPerMm = safe.widthPx / Math.max(1, params.paperWmm);

	const canvas = document.createElement('canvas');
	canvas.width = safe.widthPx;
	canvas.height = safe.heightPx;
	const ctx = canvas.getContext('2d');
	if (!ctx) return { canvas, effectiveDpi: safe.effectiveDpi, wasCapped: safe.wasCapped };

	// Crisp pure-white print sheet
	ctx.fillStyle = '#FFFFFF';
	ctx.fillRect(0, 0, canvas.width, canvas.height);

	// Cache decoded images & rendered photo tiles by unique (photoId + size)
	const imgCache = new Map<string, HTMLImageElement>();
	const tileCache = new Map<string, HTMLCanvasElement>();
	const photoMap = new Map<string, PhotoItem>(params.photos.map((p) => [p.id, p]));

	for (const p of params.placed) {
		const photo = photoMap.get(p.photoId);
		if (!photo) continue;

		let img = imgCache.get(photo.id);
		if (!img) {
			img = await loadImageElement(photo.originalUrl);
			imgCache.set(photo.id, img);
		}

		const wPx = Math.max(1, Math.round(p.widthMm * pxPerMm));
		const hPx = Math.max(1, Math.round(p.heightMm * pxPerMm));
		const tileKey = `${photo.id}|${wPx}x${hPx}`;
		let tile = tileCache.get(tileKey);
		if (!tile) {
			tile = renderProcessedPhotoCanvas(img, photo, wPx, hPx, { backdropOverride: '#FFFFFF' });
			tileCache.set(tileKey, tile);
		}

		const xPx = Math.round(p.xMm * pxPerMm);
		const yPx = Math.round(p.yMm * pxPerMm);
		ctx.drawImage(tile, xPx, yPx, wPx, hPx);
		drawCutGuides(ctx, xPx, yPx, wPx, hPx, params.cutGuides, pxPerMm);
	}

	if (params.showFooterLabel) {
		const fontSize = Math.max(9, Math.round(pxPerMm * 2.1));
		ctx.fillStyle = '#64748B';
		ctx.font = `500 ${fontSize}px system-ui, -apple-system, sans-serif`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'bottom';
		const footerText = `IDPhotoSheet · ${params.paperName} (${params.paperWmm}×${params.paperHmm} mm) · ${safe.effectiveDpi} DPI · Print at 100% / Actual Size`;
		ctx.fillText(footerText, canvas.width / 2, canvas.height - Math.max(6, Math.round(pxPerMm * 2.5)));
	}

	// Free tile canvases
	for (const tile of tileCache.values()) {
		tile.width = 0;
		tile.height = 0;
	}

	return { canvas, effectiveDpi: safe.effectiveDpi, wasCapped: safe.wasCapped };
}

export function canvasToBlob(
	canvas: HTMLCanvasElement,
	type: 'image/jpeg' | 'image/png',
	quality = 0.95
): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) => {
				if (blob) resolve(blob);
				else reject(new Error(`Failed to encode ${type}.`));
			},
			type,
			type === 'image/jpeg' ? quality : undefined
		);
	});
}

export function downloadBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1200);
}
