import type { BrushPoint, BrushStroke, ColorAdjustments, CropTransform, PhotoItem } from '../types/photo';
import { replaceBackgroundInPlace, rgbToHex } from './bgReplace';

export function loadImageElement(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.decoding = 'async';
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('Failed to decode image file.'));
		img.src = url;
	});
}

function clampByte(n: number): number {
	return n < 0 ? 0 : n > 255 ? 255 : n;
}

export function applyColorAdjustmentsInPlace(
	imageData: ImageData,
	color: ColorAdjustments
): void {
	const needsPass =
		color.brightness !== 0 ||
		color.contrast !== 0 ||
		color.saturation !== 0 ||
		color.warmth !== 0 ||
		color.grayscale;
	if (!needsPass) return;

	const data = imageData.data;
	const brightShift = color.brightness * 2.55;
	const cVal = color.contrast * 2.55;
	const cFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
	const satFactor = 1 + color.saturation / 100;
	const warmShift = color.warmth * 0.45;

	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3] === 0) continue;

		let r = cFactor * (data[i] + brightShift - 128) + 128 + warmShift;
		let g = cFactor * (data[i + 1] + brightShift - 128) + 128;
		let b = cFactor * (data[i + 2] + brightShift - 128) + 128 - warmShift;

		if (color.grayscale) {
			const lum = 0.299 * r + 0.587 * g + 0.114 * b;
			r = lum;
			g = lum;
			b = lum;
		} else if (color.saturation !== 0) {
			const lum = 0.299 * r + 0.587 * g + 0.114 * b;
			r = lum + (r - lum) * satFactor;
			g = lum + (g - lum) * satFactor;
			b = lum + (b - lum) * satFactor;
		}

		data[i] = clampByte(r);
		data[i + 1] = clampByte(g);
		data[i + 2] = clampByte(b);
	}
}

export function computeTransformMetrics(
	img: HTMLImageElement,
	transform: CropTransform,
	outW: number,
	outH: number
) {
	const swap = transform.rotationDeg === 90 || transform.rotationDeg === 270;
	const effSrcW = swap ? img.naturalHeight : img.naturalWidth;
	const effSrcH = swap ? img.naturalWidth : img.naturalHeight;
	const coverScale = Math.max(outW / Math.max(1, effSrcW), outH / Math.max(1, effSrcH));
	const drawScale = coverScale * transform.zoom;
	return {
		drawScale,
		drawW: img.naturalWidth * drawScale,
		drawH: img.naturalHeight * drawScale
	};
}

/** Converts canvas-space pointer coordinates back to normalized original image coordinates (0..1). */
export function canvasPointToImageNorm(
	img: HTMLImageElement,
	transform: CropTransform,
	px: number,
	py: number,
	outW: number,
	outH: number
): BrushPoint {
	const { drawW, drawH } = computeTransformMetrics(img, transform, outW, outH);

	// Invert translation
	const rx = px - (outW / 2 + transform.panX * outW);
	const ry = py - (outH / 2 + transform.panY * outH);

	// Invert rotation
	const theta = ((transform.rotationDeg + transform.fineAngleDeg) * Math.PI) / 180;
	const cos = Math.cos(-theta);
	const sin = Math.sin(-theta);
	let lx = rx * cos - ry * sin;
	const ly = rx * sin + ry * cos;

	// Invert horizontal flip
	if (transform.flipH) lx = -lx;

	return {
		x: lx / Math.max(1, drawW) + 0.5,
		y: ly / Math.max(1, drawH) + 0.5
	};
}

/** Renders manual brush strokes into a matching output canvas (green = restore, red = erase). */
export function renderBrushOverrideCanvas(
	img: HTMLImageElement,
	transform: CropTransform,
	strokes: BrushStroke[],
	outW: number,
	outH: number
): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(outW));
	canvas.height = Math.max(1, Math.round(outH));
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx || strokes.length === 0) return canvas;

	const { drawW, drawH } = computeTransformMetrics(img, transform, canvas.width, canvas.height);

	ctx.save();
	ctx.translate(
		canvas.width / 2 + transform.panX * canvas.width,
		canvas.height / 2 + transform.panY * canvas.height
	);
	ctx.rotate(((transform.rotationDeg + transform.fineAngleDeg) * Math.PI) / 180);
	if (transform.flipH) ctx.scale(-1, 1);

	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';

	for (const stroke of strokes) {
		if (stroke.points.length === 0) continue;
		const diameter = Math.max(1, stroke.radius * 2 * drawW);
		const color = stroke.mode === 'restore' ? 'rgb(0, 255, 0)' : 'rgb(255, 0, 0)';
		ctx.strokeStyle = color;
		ctx.fillStyle = color;

		if (stroke.points.length === 1) {
			const x = (stroke.points[0].x - 0.5) * drawW;
			const y = (stroke.points[0].y - 0.5) * drawH;
			// Soft feathered outer rim
			ctx.globalAlpha = 0.45;
			ctx.beginPath();
			ctx.arc(x, y, (diameter * 1.16) / 2, 0, Math.PI * 2);
			ctx.fill();
			// Solid inner core
			ctx.globalAlpha = 1;
			ctx.beginPath();
			ctx.arc(x, y, (diameter * 0.84) / 2, 0, Math.PI * 2);
			ctx.fill();
			continue;
		}

		const drawPath = () => {
			ctx.beginPath();
			ctx.moveTo((stroke.points[0].x - 0.5) * drawW, (stroke.points[0].y - 0.5) * drawH);
			for (let i = 1; i < stroke.points.length; i++) {
				ctx.lineTo((stroke.points[i].x - 0.5) * drawW, (stroke.points[i].y - 0.5) * drawH);
			}
			ctx.stroke();
		};

		// Soft feathered outer rim
		ctx.globalAlpha = 0.45;
		ctx.lineWidth = diameter * 1.16;
		drawPath();

		// Solid inner core
		ctx.globalAlpha = 1;
		ctx.lineWidth = diameter * 0.84;
		drawPath();
	}

	ctx.restore();
	return canvas;
}


export function drawTransformedPhoto(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement,
	transform: CropTransform,
	outW: number,
	outH: number,
	fillBg = '#FFFFFF'
): void {
	if (fillBg !== 'transparent') {
		ctx.fillStyle = fillBg;
		ctx.fillRect(0, 0, outW, outH);
	} else {
		ctx.clearRect(0, 0, outW, outH);
	}

	const { drawW, drawH } = computeTransformMetrics(img, transform, outW, outH);

	ctx.save();
	ctx.translate(outW / 2 + transform.panX * outW, outH / 2 + transform.panY * outH);
	ctx.rotate(((transform.rotationDeg + transform.fineAngleDeg) * Math.PI) / 180);
	if (transform.flipH) ctx.scale(-1, 1);
	ctx.imageSmoothingEnabled = true;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
	ctx.restore();
}

export function renderProcessedPhotoCanvas(
	img: HTMLImageElement,
	item: PhotoItem,
	outW: number,
	outH: number,
	options: { skipEffects?: boolean; backdropOverride?: string } = {}
): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(outW));
	canvas.height = Math.max(1, Math.round(outH));
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) return canvas;

	const useTransparent =
		item.bg.preset === 'transparent' || item.bg.targetColor === 'transparent';
	const backdrop = options.backdropOverride ?? (useTransparent ? 'transparent' : '#FFFFFF');

	drawTransformedPhoto(ctx, img, item.transform, canvas.width, canvas.height, backdrop);

	if (!options.skipEffects) {
		const needsBg = item.bg.preset !== 'original';
		const needsColor =
			item.color.brightness !== 0 ||
			item.color.contrast !== 0 ||
			item.color.saturation !== 0 ||
			item.color.warmth !== 0 ||
			item.color.grayscale;

		if (needsBg || needsColor) {
			const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            
            if (needsBg) {
                let overrideData: Uint8ClampedArray | undefined;
                let overrideCanvas: HTMLCanvasElement | undefined;

                if (item.bgStrokes.length > 0) {
                    overrideCanvas = renderBrushOverrideCanvas(
                        img,
                        item.transform,
                        item.bgStrokes,
                        canvas.width,
                        canvas.height
                    );
                    const oCtx = overrideCanvas.getContext('2d');
                    if (oCtx) {
                        overrideData = oCtx.getImageData(0, 0, overrideCanvas.width, overrideCanvas.height).data;
                    }
                }

                replaceBackgroundInPlace(imageData, item.bg, overrideData);

                if (overrideCanvas) {
                    overrideCanvas.width = 0;
                    overrideCanvas.height = 0;
                }
            }

			if (needsColor) applyColorAdjustmentsInPlace(imageData, item.color);
			ctx.putImageData(imageData, 0, 0);
		}
	}

	return canvas;
}

export function samplePixelHexFromPhoto(
	img: HTMLImageElement,
	transform: CropTransform,
	normX: number,
	normY: number,
	aspectRatio: number
): string {
	const sampleW = 300;
	const sampleH = Math.max(100, Math.round(sampleW / Math.max(0.25, aspectRatio)));
	const canvas = document.createElement('canvas');
	canvas.width = sampleW;
	canvas.height = sampleH;
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) return '#E5E7EB';

	drawTransformedPhoto(ctx, img, transform, sampleW, sampleH, '#FFFFFF');
	const x = Math.max(0, Math.min(sampleW - 1, Math.floor(normX * sampleW)));
	const y = Math.max(0, Math.min(sampleH - 1, Math.floor(normY * sampleH)));
	const px = ctx.getImageData(x, y, 1, 1).data;
	return rgbToHex(px[0], px[1], px[2]);
}

/** Estimates effective DPI of the cropped area at the requested physical size. */
export function estimateSourceDpi(
	naturalW: number,
	naturalH: number,
	transform: CropTransform,
	targetWidthMm: number,
	targetHeightMm: number
): number {
	const swap = transform.rotationDeg === 90 || transform.rotationDeg === 270;
	const effW = swap ? naturalH : naturalW;
	const effH = swap ? naturalW : naturalH;

	const targetRatio = targetWidthMm / Math.max(1, targetHeightMm);
	const srcRatio = effW / Math.max(1, effH);

	const visibleSrcW =
		srcRatio > targetRatio ? effH * targetRatio / transform.zoom : effW / transform.zoom;
	const inchesW = targetWidthMm / 25.4;
	return Math.round(visibleSrcW / Math.max(0.1, inchesW));
}

/** Generates a clean studio portrait illustration for instant testing. */
export async function generateSamplePortraitBlob(): Promise<Blob> {
	const canvas = document.createElement('canvas');
	canvas.width = 900;
	canvas.height = 1200;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Canvas 2D context unavailable.');

	// Neutral studio wall backdrop (ideal for background replace demo)
	ctx.fillStyle = '#E6EAEF';
	ctx.fillRect(0, 0, 900, 1200);

	// Subtle top-down studio light falloff
	const wallGrad = ctx.createRadialGradient(450, 420, 60, 450, 520, 760);
	wallGrad.addColorStop(0, 'rgba(255,255,255,0.22)');
	wallGrad.addColorStop(1, 'rgba(203,213,225,0.25)');
	ctx.fillStyle = wallGrad;
	ctx.fillRect(0, 0, 900, 1200);

	// Blazer shoulders (dark navy)
	ctx.fillStyle = '#1E293B';
	ctx.beginPath();
	ctx.moveTo(85, 1200);
	ctx.quadraticCurveTo(105, 865, 290, 810);
	ctx.lineTo(610, 810);
	ctx.quadraticCurveTo(795, 865, 815, 1200);
	ctx.closePath();
	ctx.fill();

	// Crisp white dress shirt V-neck
	ctx.fillStyle = '#F8FAFC';
	ctx.beginPath();
	ctx.moveTo(338, 808);
	ctx.lineTo(562, 808);
	ctx.lineTo(450, 1140);
	ctx.closePath();
	ctx.fill();

	// Tie
	ctx.fillStyle = '#334155';
	ctx.beginPath();
	ctx.moveTo(432, 875);
	ctx.lineTo(468, 875);
	ctx.lineTo(480, 1085);
	ctx.lineTo(450, 1138);
	ctx.lineTo(420, 1085);
	ctx.closePath();
	ctx.fill();

	// Blazer lapels
	ctx.fillStyle = '#0F172A';
	ctx.beginPath();
	ctx.moveTo(290, 810);
	ctx.lineTo(350, 808);
	ctx.lineTo(445, 1135);
	ctx.lineTo(330, 1015);
	ctx.closePath();
	ctx.fill();

	ctx.beginPath();
	ctx.moveTo(610, 810);
	ctx.lineTo(550, 808);
	ctx.lineTo(455, 1135);
	ctx.lineTo(570, 1015);
	ctx.closePath();
	ctx.fill();

	// Neck
	ctx.fillStyle = '#DDA882';
	ctx.fillRect(382, 665, 136, 175);
	ctx.fillStyle = '#C8926E';
	ctx.beginPath();
	ctx.ellipse(450, 690, 82, 52, 0, 0, Math.PI * 2);
	ctx.fill();

	// Hair back
	ctx.fillStyle = '#261C17';
	ctx.beginPath();
	ctx.ellipse(450, 445, 198, 240, 0, 0, Math.PI * 2);
	ctx.fill();

	// Ears
	ctx.fillStyle = '#E0AC86';
	ctx.beginPath();
	ctx.ellipse(268, 495, 28, 52, -0.1, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.ellipse(632, 495, 28, 52, 0.1, 0, Math.PI * 2);
	ctx.fill();

	// Face oval
	ctx.fillStyle = '#E8B691';
	ctx.beginPath();
	ctx.ellipse(450, 475, 168, 214, 0, 0, Math.PI * 2);
	ctx.fill();

	// Soft cheek warmth
	ctx.fillStyle = 'rgba(218, 128, 108, 0.14)';
	ctx.beginPath();
	ctx.ellipse(362, 530, 38, 22, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.ellipse(538, 530, 38, 22, 0, 0, Math.PI * 2);
	ctx.fill();

	// Hair front contour
	ctx.fillStyle = '#261C17';
	ctx.beginPath();
	ctx.moveTo(276, 440);
	ctx.quadraticCurveTo(286, 250, 452, 232);
	ctx.quadraticCurveTo(618, 248, 624, 440);
	ctx.quadraticCurveTo(568, 326, 468, 314);
	ctx.quadraticCurveTo(378, 304, 320, 355);
	ctx.quadraticCurveTo(295, 382, 276, 440);
	ctx.closePath();
	ctx.fill();

	// Eyebrows
	ctx.strokeStyle = '#33251E';
	ctx.lineWidth = 11;
	ctx.lineCap = 'round';
	ctx.beginPath();
	ctx.moveTo(340, 428);
	ctx.quadraticCurveTo(376, 415, 412, 426);
	ctx.stroke();
	ctx.beginPath();
	ctx.moveTo(488, 426);
	ctx.quadraticCurveTo(524, 415, 560, 428);
	ctx.stroke();

	// Eyes
	ctx.fillStyle = '#FFFFFF';
	ctx.beginPath();
	ctx.ellipse(378, 468, 28, 13, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.ellipse(522, 468, 28, 13, 0, 0, Math.PI * 2);
	ctx.fill();

	ctx.fillStyle = '#2B1F19';
	ctx.beginPath();
	ctx.arc(378, 468, 11.5, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.arc(522, 468, 11.5, 0, Math.PI * 2);
	ctx.fill();

	// Eye glints
	ctx.fillStyle = 'rgba(255,255,255,0.85)';
	ctx.beginPath();
	ctx.arc(382, 464, 3.5, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.arc(526, 464, 3.5, 0, Math.PI * 2);
	ctx.fill();

	// Nose
	ctx.strokeStyle = '#C68D67';
	ctx.lineWidth = 5;
	ctx.beginPath();
	ctx.moveTo(450, 472);
	ctx.lineTo(445, 540);
	ctx.quadraticCurveTo(450, 550, 462, 543);
	ctx.stroke();

	// Subtle smile
	ctx.strokeStyle = '#B86F63';
	ctx.lineWidth = 7;
	ctx.beginPath();
	ctx.moveTo(404, 594);
	ctx.quadraticCurveTo(450, 616, 496, 594);
	ctx.stroke();

	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) resolve(blob);
			else reject(new Error('Failed to generate sample portrait.'));
		}, 'image/png');
	});
}
