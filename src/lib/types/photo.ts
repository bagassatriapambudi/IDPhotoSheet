export type SourceType = 'upload' | 'camera' | 'paste' | 'sample';

export type BgPresetKey =
	| 'original'
	| 'red'
	| 'blue'
	| 'navy'
	| 'white'
	| 'gray'
	| 'transparent'
	| 'custom';

export type CutGuideStyle = 'none' | 'border' | 'corners' | 'dashed';

export type PaperOrientation = 'portrait' | 'landscape';

export type SheetDpi = 150 | 300 | 450;

export interface PhotoPreset {
	id: string;
	name: string;
	region: 'Indonesia' | 'Global' | 'Digital' | 'Custom';
	widthMm: number;
	heightMm: number;
	hint: string;
}

export interface PaperPreset {
	id: string;
	name: string;
	widthMm: number;
	heightMm: number;
	hint: string;
}

export interface CropTransform {
	zoom: number; // 0.5..4
	panX: number; // normalized relative to output width
	panY: number; // normalized relative to output height
	rotationDeg: 0 | 90 | 180 | 270;
	fineAngleDeg: number; // -15..15
	flipH: boolean;
}

export interface BgSettings {
	preset: BgPresetKey;
	targetColor: string; // Hex color to fill behind subject
	sampleColor: string; // Hex color detected/picked from photo wall
	autoSample: boolean;
	tolerance: number; // 5..120
	feather: number; // 0..4
	globalMode: boolean; // false = safe edge flood-fill
	hairRefine: number; // 0..6 px, local two-sided matting band around edges
	decontaminate: number; // 0..100 %, removes old wall halo from edge pixels
	edgeShift: number; // -2..3 px, positive chokes halo inward, negative expands edge
}

export type BrushToolMode = 'none' | 'restore' | 'erase';

export interface BrushPoint {
	x: number; // Normalized 0..1 relative to original image width
	y: number; // Normalized 0..1 relative to original image height
}

export interface BrushStroke {
	id: string;
	mode: 'restore' | 'erase';
	radius: number; // Normalized relative to original image width
	points: BrushPoint[];
}

export interface ColorAdjustments {
	brightness: number; // -100..100
	contrast: number; // -100..100
	saturation: number; // -100..100
	warmth: number; // -100..100
	grayscale: boolean;
}

export interface PhotoItem {
	id: string;
	name: string;
	sourceType: SourceType;
	originalUrl: string;
	naturalWidth: number;
	naturalHeight: number;
	transform: CropTransform;
	bg: BgSettings;
	color: ColorAdjustments;
    bgStrokes: BrushStroke[];
}

export interface SheetEntry {
	id: string;
	photoId: string;
	presetId: string;
	label: string;
	widthMm: number;
	heightMm: number;
	quantity: number;
}

export interface PlacedPrintItem {
	entryId: string;
	photoId: string;
	label: string;
	xMm: number;
	yMm: number;
	widthMm: number;
	heightMm: number;
}

export interface SheetLayoutResult {
	placed: PlacedPrintItem[];
	overflowCount: number;
	totalRequested: number;
	usedHeightMm: number;
}

export const PHOTO_PRESETS: PhotoPreset[] = [
	{
		id: 'id-2x3',
		name: '2 × 3 cm',
		region: 'Indonesia',
		widthMm: 20,
		heightMm: 30,
		hint: 'Small ID / student card'
	},
	{
		id: 'id-3x4',
		name: '3 × 4 cm',
		region: 'Indonesia',
		widthMm: 30,
		heightMm: 40,
		hint: 'Standard form / CV / SKCK'
	},
	{
		id: 'id-4x6',
		name: '4 × 6 cm',
		region: 'Indonesia',
		widthMm: 40,
		heightMm: 60,
		hint: 'Diploma / official docs'
	},
	{
		id: 'global-eu',
		name: '35 × 45 mm',
		region: 'Global',
		widthMm: 35,
		heightMm: 45,
		hint: 'EU / UK / Schengen / JP / SG'
	},
	{
		id: 'global-us',
		name: '2 × 2 in',
		region: 'Global',
		widthMm: 50.8,
		heightMm: 50.8,
		hint: 'US Passport & Visa (51×51 mm)'
	},
	{
		id: 'global-cn',
		name: '33 × 48 mm',
		region: 'Global',
		widthMm: 33,
		heightMm: 48,
		hint: 'China Passport / Visa'
	},
	{
		id: 'global-ca',
		name: '50 × 70 mm',
		region: 'Global',
		widthMm: 50,
		heightMm: 70,
		hint: 'Canada Passport'
	},
	{
		id: 'digital-square',
		name: '50.8 mm Square',
		region: 'Digital',
		widthMm: 50.8,
		heightMm: 50.8,
		hint: '600 × 600 px @ 300 DPI avatar'
	}
];

export const PAPER_PRESETS: PaperPreset[] = [
	{ id: '4r', name: '4R (4×6 in)', widthMm: 102, heightMm: 152, hint: 'Standard photo lab print' },
	{ id: '5r', name: '5R (5×7 in)', widthMm: 127, heightMm: 178, hint: 'Medium photo print' },
	{ id: 'a6', name: 'A6', widthMm: 105, heightMm: 148, hint: 'Postcard size' },
	{ id: 'a5', name: 'A5', widthMm: 148, heightMm: 210, hint: 'Half A4' },
	{ id: 'a4', name: 'A4', widthMm: 210, heightMm: 297, hint: 'Standard home/office sheet' },
	{ id: 'letter', name: 'US Letter', widthMm: 215.9, heightMm: 279.4, hint: '8.5 × 11 in' }
];

export const BG_PRESETS: { key: BgPresetKey; label: string; color: string }[] = [
	{ key: 'original', label: 'Original', color: '' },
	{ key: 'red', label: 'Red', color: '#DB1514' },
	{ key: 'blue', label: 'Blue', color: '#0B63B8' },
	{ key: 'navy', label: 'Navy', color: '#1E3A8A' },
	{ key: 'white', label: 'White', color: '#FFFFFF' },
	{ key: 'gray', label: 'Gray', color: '#E5E7EB' },
	{ key: 'transparent', label: 'Clear', color: 'transparent' }
];

export const DEFAULT_TRANSFORM: CropTransform = {
	zoom: 1,
	panX: 0,
	panY: 0,
	rotationDeg: 0,
	fineAngleDeg: 0,
	flipH: false
};

export const DEFAULT_BG: BgSettings = {
	preset: 'original',
	targetColor: '#0B63B8',
	sampleColor: '#E5E7EB',
	autoSample: true,
	tolerance: 32,
	feather: 1.5,
	globalMode: false,
	hairRefine: 3,
	decontaminate: 80,
	edgeShift: 0
};

export const DEFAULT_COLOR: ColorAdjustments = {
	brightness: 0,
	contrast: 0,
	saturation: 0,
	warmth: 0,
	grayscale: false
};

export function makeId(prefix = 'id'): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function mmToPx(mm: number, dpi: number): number {
	return Math.max(1, Math.round((mm / 25.4) * dpi));
}

export function mmToPt(mm: number): number {
	return (mm * 72) / 25.4;
}
