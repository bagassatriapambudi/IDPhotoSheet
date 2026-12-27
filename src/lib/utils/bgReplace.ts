import type { BgSettings } from '../types/photo';

export interface RgbColor {
	r: number;
	g: number;
	b: number;
}

export function hexToRgb(hex: string): RgbColor {
	const clean = hex.replace('#', '').trim();
	if (clean.length === 3) {
		const r = parseInt(clean[0] + clean[0], 16);
		const g = parseInt(clean[1] + clean[1], 16);
		const b = parseInt(clean[2] + clean[2], 16);
		return {
			r: Number.isNaN(r) ? 255 : r,
			g: Number.isNaN(g) ? 255 : g,
			b: Number.isNaN(b) ? 255 : b
		};
	}
	const num = parseInt(clean.slice(0, 6), 16);
	if (Number.isNaN(num)) return { r: 255, g: 255, b: 255 };
	return {
		r: (num >> 16) & 255,
		g: (num >> 8) & 255,
		b: num & 255
	};
}

export function rgbToHex(r: number, g: number, b: number): string {
	const toHex = (n: number) =>
		Math.max(0, Math.min(255, Math.round(n)))
			.toString(16)
			.padStart(2, '0');
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/** Perceptually weighted Euclidean RGB distance (0..~441). */
function colorDistance(
	r1: number,
	g1: number,
	b1: number,
	r2: number,
	g2: number,
	b2: number
): number {
	const dr = r1 - r2;
	const dg = g1 - g2;
	const db = b1 - b2;
	const meanR = (r1 + r2) * 0.5;
	return Math.sqrt(
		(2 + meanR / 256) * dr * dr + 4 * dg * dg + (2 + (255 - meanR) / 256) * db * db
	);
}

/** Samples median-ish wall color from top corners and upper edges. */
export function sampleEdgeBackgroundColor(imageData: ImageData): string {
	const { data, width, height } = imageData;
	const rs: number[] = [];
	const gs: number[] = [];
	const bs: number[] = [];

	const bandX = Math.max(2, Math.floor(width * 0.14));
	const bandY = Math.max(2, Math.floor(height * 0.12));
	const step = Math.max(1, Math.floor(Math.min(width, height) / 48));

	const pushPx = (x: number, y: number) => {
		const idx = (y * width + x) * 4;
		if (data[idx + 3] < 128) return;
		rs.push(data[idx]);
		gs.push(data[idx + 1]);
		bs.push(data[idx + 2]);
	};

	for (let y = 0; y < bandY; y += step) {
		for (let x = 0; x < bandX; x += step) {
			pushPx(x, y);
			pushPx(width - 1 - x, y);
		}
	}

	if (rs.length === 0) return '#E5E7EB';
	const median = (arr: number[]) => {
		arr.sort((a, b) => a - b);
		return arr[Math.floor(arr.length / 2)];
	};
	return rgbToHex(median(rs), median(gs), median(bs));
}

function blurMaskPass(src: Float32Array, width: number, height: number) {
	const tmp = new Float32Array(width * height);
	const dst = new Float32Array(width * height);

	// Horizontal 3-tap blur
	for (let y = 0; y < height; y++) {
		const row = y * width;
		for (let x = 0; x < width; x++) {
			const l = src[row + (x > 0 ? x - 1 : x)];
			const c = src[row + x];
			const r = src[row + (x + 1 < width ? x + 1 : x)];
			tmp[row + x] = (l + c * 2 + r) * 0.25;
		}
	}

	// Vertical 3-tap blur
	for (let y = 0; y < height; y++) {
		const row = y * width;
		const rowU = (y > 0 ? y - 1 : y) * width;
		const rowD = (y + 1 < height ? y + 1 : y) * width;
		for (let x = 0; x < width; x++) {
			dst[row + x] = (tmp[rowU + x] + tmp[row + x] * 2 + tmp[rowD + x]) * 0.25;
		}
	}

	return dst;
}

/** Expands or shrinks the binary background mask by 4-connected 1px steps. */
function shiftBinaryMask(
	src: Uint8Array<ArrayBuffer>,
	width: number,
	height: number,
	shiftPx: number
): Uint8Array<ArrayBuffer> {
	const steps = Math.abs(Math.round(shiftPx));
	if (steps === 0) return src;

	const dilateBg = shiftPx > 0; // Positive values choke foreground halo inward
	let cur = new Uint8Array(src.length);
	cur.set(src);
	let next = new Uint8Array(src.length);

	for (let s = 0; s < steps; s++) {
		next.set(cur);
		for (let y = 0; y < height; y++) {
			const row = y * width;
			for (let x = 0; x < width; x++) {
				const idx = row + x;
				if (dilateBg) {
					if (cur[idx] === 1) continue;
					if (
						(x > 0 && cur[idx - 1] === 1) ||
						(x + 1 < width && cur[idx + 1] === 1) ||
						(y > 0 && cur[idx - width] === 1) ||
						(y + 1 < height && cur[idx + width] === 1)
					) {
						next[idx] = 1;
					}
				} else {
					if (cur[idx] === 0) continue;
					if (
						(x > 0 && cur[idx - 1] === 0) ||
						(x + 1 < width && cur[idx + 1] === 0) ||
						(y > 0 && cur[idx - width] === 0) ||
						(y + 1 < height && cur[idx + width] === 0)
					) {
						next[idx] = 0;
					}
				}
			}
		}
		const tmp = cur;
		cur = next;
		next = tmp;
	}

	return cur;
}

/** Propagates averaged RGB colors from confident pixels into the unknown edge band via BFS. */
function propagateRegionColors(
	data: Uint8ClampedArray,
	width: number,
	height: number,
	isSure: Uint8Array,
	isUnknown: Uint8Array
) {
	const total = width * height;
	const colR = new Uint8Array(total);
	const colG = new Uint8Array(total);
	const colB = new Uint8Array(total);
	const hasCol = new Uint8Array(total);
	const queue = new Int32Array(total);
	let head = 0;
	let tail = 0;

	const touchesUnknown = (idx: number, x: number, y: number) =>
		(x > 0 && isUnknown[idx - 1] === 1) ||
		(x + 1 < width && isUnknown[idx + 1] === 1) ||
		(y > 0 && isUnknown[idx - width] === 1) ||
		(y + 1 < height && isUnknown[idx + width] === 1);

	// Seed boundary pixels of the sure region using a small local average to suppress noise
	for (let y = 0; y < height; y++) {
		const row = y * width;
		for (let x = 0; x < width; x++) {
			const idx = row + x;
			if (isSure[idx] !== 1 || !touchesUnknown(idx, x, y)) continue;

			let sr = 0;
			let sg = 0;
			let sb = 0;
			let cnt = 0;

			const addSample = (sIdx: number) => {
				if (isSure[sIdx] !== 1) return;
				const p = sIdx * 4;
				sr += data[p];
				sg += data[p + 1];
				sb += data[p + 2];
				cnt++;
			};

			addSample(idx);
			if (x > 0) addSample(idx - 1);
			if (x + 1 < width) addSample(idx + 1);
			if (y > 0) addSample(idx - width);
			if (y + 1 < height) addSample(idx + width);

			colR[idx] = Math.round(sr / cnt);
			colG[idx] = Math.round(sg / cnt);
			colB[idx] = Math.round(sb / cnt);
			hasCol[idx] = 1;
			queue[tail++] = idx;
		}
	}

	// Expand outward strictly through the unknown band
	while (head < tail) {
		const idx = queue[head++];
		const x = idx % width;
		const y = (idx - x) / width;

		const visit = (nIdx: number) => {
			if (isUnknown[nIdx] !== 1 || hasCol[nIdx] === 1) return;
			colR[nIdx] = colR[idx];
			colG[nIdx] = colG[idx];
			colB[nIdx] = colB[idx];
			hasCol[nIdx] = 1;
			queue[tail++] = nIdx;
		};

		if (x > 0) visit(idx - 1);
		if (x + 1 < width) visit(idx + 1);
		if (y > 0) visit(idx - width);
		if (y + 1 < height) visit(idx + width);
	}

	return { colR, colG, colB, hasCol };
}

/** Computes BFS distance up to maxDist strictly inside pixels where targetMask === targetVal. */
function computeEdgeDistance(
	binaryBg: Uint8Array,
	width: number,
	height: number,
	targetVal: 0 | 1,
	maxDist: number
) {
	const total = width * height;
	const dist = new Int16Array(total);
	dist.fill(-1);
	if (maxDist <= 0) return dist;

	const queue = new Int32Array(total);
	let head = 0;
	let tail = 0;
	const oppVal = targetVal === 1 ? 0 : 1;

	for (let y = 0; y < height; y++) {
		const row = y * width;
		for (let x = 0; x < width; x++) {
			const idx = row + x;
			if (binaryBg[idx] !== targetVal) continue;
			const bordersOpp =
				(x > 0 && binaryBg[idx - 1] === oppVal) ||
				(x + 1 < width && binaryBg[idx + 1] === oppVal) ||
				(y > 0 && binaryBg[idx - width] === oppVal) ||
				(y + 1 < height && binaryBg[idx + width] === oppVal);

			if (bordersOpp) {
				dist[idx] = 1;
				queue[tail++] = idx;
			}
		}
	}

	while (head < tail) {
		const idx = queue[head++];
		const d = dist[idx];
		if (d >= maxDist) continue;
		const x = idx % width;
		const y = (idx - x) / width;

		const expand = (nIdx: number) => {
			if (binaryBg[nIdx] !== targetVal || dist[nIdx] !== -1) return;
			dist[nIdx] = d + 1;
			queue[tail++] = nIdx;
		};

		if (x > 0) expand(idx - 1);
		if (x + 1 < width) expand(idx + 1);
		if (y > 0) expand(idx - width);
		if (y + 1 < height) expand(idx + width);
	}

	return dist;
}

function clampByte(n: number): number {
	return n < 0 ? 0 : n > 255 ? 255 : n;
}

export function replaceBackgroundInPlace(imageData: ImageData, bg: BgSettings, overrideData?: Uint8ClampedArray): void {
	if (bg.preset === 'original') return;

	const { data, width, height } = imageData;
	const total = width * height;
	if (total === 0) return;

	const sampleHex = bg.autoSample ? sampleEdgeBackgroundColor(imageData) : bg.sampleColor;
	const key = hexToRgb(sampleHex);
	const tol = bg.tolerance * 2.2;
	const softSpan = Math.max(10, bg.feather * 14);

	let binaryBg = new Uint8Array(total);
	let mask = new Float32Array(total);

	if (bg.globalMode) {
		for (let i = 0; i < total; i++) {
			const p = i * 4;
			const dist = colorDistance(data[p], data[p + 1], data[p + 2], key.r, key.g, key.b);
			if (dist <= tol) {
				binaryBg[i] = 1;
				mask[i] = 1;
			} else if (dist < tol + softSpan) {
				mask[i] = 1 - (dist - tol) / softSpan;
			}
		}
	} else {
		// Edge-connected BFS flood fill so matching clothing/eyes stay intact
		const visited = new Uint8Array(total);
		const queue = new Int32Array(total);
		let head = 0;
		let tail = 0;

		const trySeed = (idx: number) => {
			if (visited[idx]) return;
			const p = idx * 4;
			const dist = colorDistance(data[p], data[p + 1], data[p + 2], key.r, key.g, key.b);
			if (dist <= tol * 1.15) {
				visited[idx] = 1;
				binaryBg[idx] = 1;
				mask[idx] = 1;
				queue[tail++] = idx;
			}
		};

		for (let x = 0; x < width; x++) {
			trySeed(x);
			trySeed((height - 1) * width + x);
		}
		for (let y = 1; y < height - 1; y++) {
			trySeed(y * width);
			trySeed(y * width + width - 1);
		}

		while (head < tail) {
			const idx = queue[head++];
			const x = idx % width;
			const y = (idx - x) / width;

			const checkNeighbor = (nIdx: number) => {
				if (visited[nIdx]) return;
				const p = nIdx * 4;
				const dist = colorDistance(data[p], data[p + 1], data[p + 2], key.r, key.g, key.b);
				if (dist <= tol) {
					visited[nIdx] = 1;
					binaryBg[nIdx] = 1;
					mask[nIdx] = 1;
					queue[tail++] = nIdx;
				} else if (dist < tol + softSpan) {
					const m = 1 - (dist - tol) / softSpan;
					if (m > mask[nIdx]) mask[nIdx] = m;
				}
			};

			if (x > 0) checkNeighbor(idx - 1);
			if (x + 1 < width) checkNeighbor(idx + 1);
			if (y > 0) checkNeighbor(idx - width);
			if (y + 1 < height) checkNeighbor(idx + width);
		}
	}

	const edgeShiftPx = Math.max(-2, Math.min(3, Math.round(bg.edgeShift ?? 0)));
	if (edgeShiftPx !== 0) {
		binaryBg = shiftBinaryMask(binaryBg, width, height, edgeShiftPx);
		for (let i = 0; i < total; i++) {
			mask[i] = binaryBg[i];
		}
	}

	const refineRadius = Math.max(0, Math.min(6, Math.round(bg.hairRefine ?? 0)));
	const decontamFactor = Math.max(0, Math.min(1, (bg.decontaminate ?? 0) / 100));
	const isTransparent = bg.preset === 'transparent' || bg.targetColor === 'transparent';
	const targetRgb = isTransparent ? { r: 255, g: 255, b: 255 } : hexToRgb(bg.targetColor);

	if (refineRadius > 0) {
		const innerRadius = refineRadius;
		const outerRadius = Math.max(1, Math.floor(refineRadius * 0.6));

		const fgDist = computeEdgeDistance(binaryBg, width, height, 0, innerRadius);
		const bgDist = computeEdgeDistance(binaryBg, width, height, 1, outerRadius);

		const isUnknown = new Uint8Array(total);
		const isSureFg = new Uint8Array(total);
		const isSureBg = new Uint8Array(total);

		for (let i = 0; i < total; i++) {
			if (binaryBg[i] === 0) {
				if (fgDist[i] !== -1) isUnknown[i] = 1;
				else isSureFg[i] = 1;
			} else {
				if (bgDist[i] !== -1) isUnknown[i] = 1;
				else isSureBg[i] = 1;
			}
		}

		const fgMap = propagateRegionColors(data, width, height, isSureFg, isUnknown);
		const bgMap = propagateRegionColors(data, width, height, isSureBg, isUnknown);

		// Smooth unknown pixels only, keeping sure background/foreground crisp
		const nextMask = new Float32Array(mask);

		for (let i = 0; i < total; i++) {
			if (isUnknown[i] !== 1) continue;
			if (fgMap.hasCol[i] !== 1 || bgMap.hasCol[i] !== 1) continue;

			const p = i * 4;
			const cr = data[p];
			const cg = data[p + 1];
			const cb = data[p + 2];

			const fr = fgMap.colR[i];
			const fg = fgMap.colG[i];
			const fb = fgMap.colB[i];

			const br = bgMap.colR[i];
			const bgCol = bgMap.colG[i];
			const bb = bgMap.colB[i];

			const vx = br - fr;
			const vy = bgCol - fg;
			const vz = bb - fb;
			const vLenSq = vx * vx + vy * vy + vz * vz;

			const rawDist = colorDistance(cr, cg, cb, br, bgCol, bb);
			const rawM = rawDist <= tol ? 1 : rawDist < tol + softSpan ? 1 - (rawDist - tol) / softSpan : 0;

			let m = rawM;
			if (vLenSq >= 2500) {
				// Project observed pixel onto the local line between foreground and wall color
				const tRaw = ((cr - fr) * vx + (cg - fg) * vy + (cb - fb) * vz) / vLenSq;
				const tClamped = Math.max(0, Math.min(1, tRaw));
				const pr = fr + tClamped * vx;
				const pg = fg + tClamped * vy;
				const pb = fb + tClamped * vz;
				const perpDist = Math.hypot(cr - pr, cg - pg, cb - pb);

				// Fade projection trust if the pixel color diverges from the F-B line (e.g. skin near hair)
				const lineTrust =
					perpDist <= 42 ? 1 : perpDist >= 95 ? 0 : 1 - (perpDist - 42) / (95 - 42);

				// Slight deadzone snaps interior hair to opaque and clean wall pixels to full replacement
				const tSnap = Math.max(0, Math.min(1, (tClamped - 0.08) / 0.82));
				m = tSnap * lineTrust + rawM * (1 - lineTrust);
			}

			nextMask[i] = m;

			// Decontaminate edge pixels so old bright wall color does not create a white halo
			let effectiveDecontam = decontamFactor;
			if (overrideData) {
				const op = i * 4;
				const oa = overrideData[op + 3];
				if (oa > 0) {
					const or = overrideData[op];
					const og = overrideData[op + 1];
					if (or + og > 0) {
						const restoreStrength = (og / (or + og)) * (oa / 255);
						effectiveDecontam *= 1 - restoreStrength;
					}
				}
			}

			if (effectiveDecontam > 0 && m > 0.01 && m < 0.99) {
				const alpha = 1 - m;
				const denom = Math.max(alpha, 0.35);
				const ur = clampByte((cr - m * br) / denom);
				const ug = clampByte((cg - m * bgCol) / denom);
				const ub = clampByte((cb - m * bb) / denom);

				// Favor local solid foreground color at very low opacity to avoid amplifying JPEG noise
				const trustC = Math.max(0, Math.min(1, (alpha - 0.15) / 0.55));
				const tr = ur * trustC + fr * (1 - trustC);
				const tg = ug * trustC + fg * (1 - trustC);
				const tb = ub * trustC + fb * (1 - trustC);

				data[p] = clampByte(cr + (tr - cr) * effectiveDecontam);
				data[p + 1] = clampByte(cg + (tg - cg) * effectiveDecontam);
				data[p + 2] = clampByte(cb + (tb - cb) * effectiveDecontam);
			}

		}

		// Optional micro-smoothing inside the unknown band only (zero halo bleed from sureBg)
		mask = nextMask;
		if (bg.feather >= 2) {
			const smoothed = new Float32Array(mask);
			for (let y = 1; y < height - 1; y++) {
				const row = y * width;
				for (let x = 1; x < width - 1; x++) {
					const idx = row + x;
					if (isUnknown[idx] !== 1) continue;
					smoothed[idx] =
						(mask[idx] * 4 +
							mask[idx - 1] +
							mask[idx + 1] +
							mask[idx - width] +
							mask[idx + width]) /
						8;
				}
			}
			mask = smoothed;
		}
	} else {
		// Classic mode relies on box blur feather passes
		const blurPasses = Math.round(bg.feather);
		for (let pass = 0; pass < blurPasses; pass++) {
			mask = blurMaskPass(mask, width, height);
		}
	}

    // Apply manual touch-up brush overrides (green = restore subject, red = erase background)
	if (overrideData) {
		for (let i = 0; i < total; i++) {
			const op = i * 4;
			const oa = overrideData[op + 3];
			if (oa === 0) continue;
			const or = overrideData[op];
			const og = overrideData[op + 1];
			const sum = or + og;
			if (sum === 0) continue;

			const targetMask = or / sum; // 0 = keep subject, 1 = replace with background
			const strength = oa / 255;
			mask[i] = mask[i] * (1 - strength) + targetMask * strength;
		}
	}


	for (let i = 0; i < total; i++) {
		const m = mask[i];
		if (m <= 0.001) continue;
		const p = i * 4;

		if (isTransparent) {
			data[p + 3] = Math.round(data[p + 3] * (1 - m));
		} else {
			const inv = 1 - m;
			data[p] = Math.round(data[p] * inv + targetRgb.r * m);
			data[p + 1] = Math.round(data[p + 1] * inv + targetRgb.g * m);
			data[p + 2] = Math.round(data[p + 2] * inv + targetRgb.b * m);
			data[p + 3] = 255;
		}
	}
}
