# IDPhotoSheet

A fast, privacy-first **ID & passport photo maker and print sheet generator** that runs entirely in your browser. Crop portraits to international millimeter dimensions, replace plain studio backgrounds with two-sided hair edge matting and manual touch-up brushes, pack mix-and-match print sheets, and export true-scale PDFs at 300 DPI — **zero uploads, zero watermarks, zero server storage**.

**Live Demo:** [idphotosheet.netlify.app/](https://idphotosheet.netlify.app/) 

## Why IDPhotoSheet?

Personal portraits and ID documents are sensitive. Unlike online photo booths that send your face to a remote server, **IDPhotoSheet** runs every step locally in browser memory using the native HTML5 Canvas API and a built-in PDF 1.4 writer — with **no external image or PDF libraries**.

## Key Features

### 1. Flexible Photo Input & Multi-Photo Workspace
- **Upload** multiple portraits at once (`JPG`, `PNG`, `WebP`, `BMP`, `GIF`).
- **Drag & drop** directly onto the empty state or active workspace.
- **Paste from clipboard** with `Ctrl+V`.
- **Use Camera** to capture a portrait directly from your webcam.
- **Try Sample Portrait** to test all tools immediately.
- Manage multiple photos in one session with a quick-switch thumbnail strip and a leave-page guard to prevent accidental loss of in-memory edits.

### 2. Precision Framing & Biometric Guides
- **International & Indonesian presets:** `2×3 cm`, `3×4 cm`, `4×6 cm`, EU/UK/Schengen `35×45 mm`, US `2×2 in`, China, Canada, digital avatars, and **Custom Size** (`10–200 mm`).
- **Interactive cropper:** Drag or use arrow keys (`Shift` for larger steps) to align, scroll to zoom (`0.5×–4×`), straighten (`-15°` to `+15°`), rotate `90°` left/right, and flip horizontally.
- **Overlay Guides:** Toggleable oval face zone, head-top margin, eye line, chin guide, and center axis.
- **Compare Mode & DPI Indicator:** Toggle between edited and original views (crop/rotation kept) and monitor estimated source resolution (`~DPI`) with low-resolution warnings below `180 DPI`.

### 3. Background Replacement, Hair Matting & Touch-Up Brush
- **Color Presets:** `Original`, `Red`, `Blue`, `Navy`, `White`, `Gray`, `Custom` color picker, and `Clear` (Transparent PNG).
- **Smart Wall Detection & Eyedropper:** Automatic edge color sampling plus manual click-to-sample eyedropper.
- **Edge & Matting Controls:**
  - `Color Tolerance` (`5–100`) — primary flood-fill threshold.
  - `Edge Softness (Feather)` (`0–4`) — softens transitions around the subject boundary.
  - `Hair Edge Refine (Matting)` (`0–6 px`) — local two-sided matting band that projects edge pixels between local foreground and wall colors for softer hair strands.
  - `Halo Removal (Defringe)` (`0–100%`) — color decontamination that removes bright wall residue from semi-transparent edge pixels.
  - `Edge Shift (Choke / Expand)` (`-2` to `+3 px`) — shrinks halos inward or expands the edge slightly.
  - `Global replace` — optional mode to remove matching enclosed gaps.
- **Manual Touch-Up Brush (Non-Destructive):**
  - **Restore Subject** (green) — paint back leaked collar, shirt, or shoulder areas.
  - **Erase Bg** (red) — remove stubborn leftover wall pixels.
  - Adjustable brush size (`6–60 px`), `Undo`, and `Clear` strokes.
  - Strokes are stored in normalized image coordinates (`0..1`), staying aligned across zoom, pan, rotation, size changes, and 300 DPI exports.

### 4. Color & Light Grading
- Fine-tune **Brightness**, **Contrast**, **Saturation**, and **Warmth**, plus a one-click **Black & White** toggle and quick reset.

### 5. Mix-and-Match Print Sheets & True-Scale Export
- **Paper Presets:** `4R`, `5R`, `A6`, `A5`, `A4`, `US Letter`, and **Custom Paper** (`40–450 mm` × `40–600 mm`) in Portrait or Landscape.
- **Sheet Packing:** Combine multiple sizes and multiple people on a single sheet, use **Fill Sheet** to pack the maximum count automatically, and adjust per-entry quantities with overflow alerts.
- **Print-Ready Options:** Adjustable margins (`0–20 mm`), gaps (`0–12 mm`), cut guides (`None`, `Thin Border`, `Corner Marks`, `Dashed Grid`), and an optional 100% scale footer label.
- **Export Formats:**
  - **Single photo:** `.JPG` or `.PNG` at `300 DPI`.
  - **Print sheet:** `.PDF` (native PDF 1.4 writer at exact millimeter dimensions), `.JPG`, or `.PNG` at `150 DPI (Draft)`, `300 DPI (Standard)`, or `450 DPI (High Detail)` (automatically memory-capped when needed for very large sheets).
  - **JPEG / PDF Quality:** `75–100%`.
  - **Direct Print:** Built-in print dialog sized in exact millimeters (capped at `300 DPI`).

> **Printing Tip:** When printing exported PDFs, choose **Actual Size / 100%** (disable *"Fit to Page"*) so printed photos match exact physical millimeter measurements.

## Tech Stack

- **[SvelteKit](https://svelte.dev) & Svelte 5** — Fine-grained reactivity for smooth live previews.
- **TypeScript** — Type-safe image transforms, brush coordinates, and layout math.
- **[Tailwind CSS](https://tailwindcss.com)** — Clean, responsive studio workspace.
- **HTML5 Canvas API & Custom PDF 1.4 Writer** — Zero external image/PDF dependencies.

## Project Structure

```text
IDPhotoSheet/
├── src/
│   ├── lib/
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── CameraModal.svelte       # Webcam capture modal
│   │   │   ├── PhotoCropper.svelte      # Interactive cropper, guides & live brush overlay
│   │   │   └── PrintSheetPreview.svelte # Live print sheet preview canvas
│   │   ├── types/
│   │   │   └── photo.ts                 # Presets, settings & brush types
│   │   └── utils/
│   │       ├── bgReplace.ts             # Flood-fill, two-sided hair matting, defringe & brush overrides
│   │       ├── pdfSheet.ts              # Native PDF 1.4 exact-scale writer
│   │       ├── photoRender.ts           # Transform math, color grading & brush canvas rendering
│   │       └── sheetLayout.ts           # Sheet packing, cut guides & download helpers
│   ├── routes/
│   │   ├── about/
│   │   │   └── +page.svelte             # About & tech credits page
│   │   ├── +layout.svelte               # Navigation bar & layout shell
│   │   ├── +layout.ts
│   │   ├── +page.svelte                 # Main studio & print sheet workspace
│   │   └── layout.css
│   ├── app.d.ts
│   └── app.html
└── static/
```

## Getting Started

### Prerequisites
- Node.js and `npm`

### Local Development

```bash
# 1. Clone the repository
git clone [https://github.com/bgst-p/IDPhotoSheet.git](https://github.com/bgst-p/IDPhotoSheet.git)
cd IDPhotoSheet

# 2. Install dependencies
npm install

# 3. Start the development server
npm run dev
```

### Type Check, Lint & Production Build

```bash
npx svelte-kit sync && npx svelte-check && npx eslint . && npm run build
```

Preview the production build locally:

```bash
npm run preview
```

## License

This project is open source under the **MIT License**. See the `LICENSE` file for details.
