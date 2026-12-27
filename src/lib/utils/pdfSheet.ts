import { mmToPt } from '../types/photo';

function concatBytes(chunks: Uint8Array[]): Uint8Array {
	let total = 0;
	for (const chunk of chunks) total += chunk.length;
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const buffer = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(buffer).set(bytes);
	return buffer;
}

/**
 * Generates a single-page PDF 1.4 wrapping a JPEG image at exact physical millimeter dimensions.
 * Zero external dependencies — guarantees 100% scale printing on A4 / 4R / Letter paper.
 */
export function buildSinglePagePdfFromJpeg(
	jpegBytes: Uint8Array,
	imageWidthPx: number,
	imageHeightPx: number,
	paperWidthMm: number,
	paperHeightMm: number
): Blob {
	const encoder = new TextEncoder();
	const chunks: Uint8Array[] = [];
	let cursor = 0;
	const offsets: number[] = [0]; // 0 is the free object entry

	const pushBytes = (bytes: Uint8Array) => {
		chunks.push(bytes);
		cursor += bytes.length;
	};
	const pushText = (text: string) => pushBytes(encoder.encode(text));

	const wPt = mmToPt(paperWidthMm).toFixed(2);
	const hPt = mmToPt(paperHeightMm).toFixed(2);
	const contentStream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
	const contentBytes = encoder.encode(contentStream);

	// PDF Header + binary marker
	pushText('%PDF-1.4\n');
	pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

	// Object 1: Catalog
	offsets.push(cursor);
	pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

	// Object 2: Pages
	offsets.push(cursor);
	pushText('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

	// Object 3: Page
	offsets.push(cursor);
	pushText(
		`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
	);

	// Object 4: JPEG Image XObject
	offsets.push(cursor);
	pushText(
		`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imageWidthPx} /Height ${imageHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
	);
	pushBytes(jpegBytes);
	pushText('\nendstream\nendobj\n');

	// Object 5: Content stream
	offsets.push(cursor);
	pushText(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
	pushBytes(contentBytes);
	pushText('endstream\nendobj\n');

	// Cross-reference table
	const xrefOffset = cursor;
	pushText('xref\n0 6\n');
	pushText('0000000000 65535 f \n');
	for (let i = 1; i <= 5; i++) {
		pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
	}

	// Trailer
	pushText(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

	return new Blob([toArrayBuffer(concatBytes(chunks))], { type: 'application/pdf' });
}
