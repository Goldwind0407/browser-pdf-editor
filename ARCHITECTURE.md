# Architecture

A map of the codebase for contributors and coding agents. Read this before changing the editor engine, adding a tool, or touching the build. Code comments are mostly in Traditional Chinese; identifiers and this file are in English.

## Ground rules

- **Everything runs in the browser.** No server code and no uploads. The site is static files on Cloudflare Workers (static assets). Never add a feature that sends file contents, file names or personal data anywhere. The only third-party scripts are Cloudflare Web Analytics (injected by Cloudflare) and, once `web/scripts/ads.config.mjs` has a publisher ID, Google AdSense; neither ever sees documents. e2e tests block both (`web/e2e/test.ts`).
- **MuPDF does the PDF work.** MuPDF.js (WASM, AGPL-3.0) runs in Web Workers so the UI never blocks. The whole project is AGPL-3.0; the built site links to its own source (`/source.zip`).
- **No UI framework.** Vite and TypeScript, with DOM built by a small `h()` helper in each tool module.
- **9 locales everywhere:** en, zh-TW, zh-CN, ja, ko, es, pt-BR, de, fr. Every new user-facing string needs all 9 (`tests/i18n.test.ts` checks).
- **Be honest in the UI.** When the editor can't keep the original font, it says so and shows which font it used instead. Keep that behaviour.

## Repository layout

```
ARCHITECTURE.md, README.md, PROGRESS.md (work log), ACCEPTANCE.md (acceptance criteria)
spike/                 early experiments (not shipped)
marketing/             gitignored drafts
web/
  src/
    main.ts            tool pages: reads data-tool and lazy-loads one tool module
    home.ts            homepage drop zone (drop a file → suggest tools → hand off)
    shell.ts           shared header, menus, theme, language hint, feedback dialog
    early-view.ts      switches the layout within 250 ms of picking a file when opening is slow, so nothing jumps later (CLS)
    handoff.ts         passes files between pages via IndexedDB (deleted after read; every page load sweeps one older than 10 minutes)
    style.css          all styles (light and dark themes via CSS variables)
    core/              PDF logic, no DOM; runs in workers and in Node tests
      engine.ts        PdfEditorEngine: text editing, added objects, page ops, undo
      worker.ts        editor worker (wraps engine)
      ops-worker.ts    worker for all other tools (ops, process, pagebox, forms…)
      client.ts        Promise-based RPC proxy for both workers
      fontname.ts      font-name parsing: style kind (sans/serif/kai/round), weight
      ops.ts           merge, split, organize, rotate, delete pages
      process.ts       compress, watermark, page numbers, encrypt, decrypt
      pagebox.ts       crop, detect margins, resize to A4/Letter
      forms.ts         list/fill/flatten AcroForm fields
      docinfo.ts       metadata, hidden-data removal, repair
      compare.ts       text diff between two PDFs
      ocr.ts           invisible text layers on scanned pages: Tesseract's text-only PDF, or PaddleOCR lines written with Tesseract's glyphless font
      paddle-ocr.ts    PaddleOCR (PP-OCRv6 small) on onnxruntime-web: DB detection post-process, CTC decode, dictionary from model metadata
      paddle-worker.ts, paddle-client.ts   accurate-mode OCR worker (loads /ocr/paddle/*.onnx.gz) and its main-thread client
      paddle-text.ts   reading order (rows, then left to right) and .txt output for OCR lines
      scan.ts          scanned-page editing: erase a line's letters (keep rules and paper), measure ink color and stroke widths
      to-word.ts, docx.ts, tables.ts   PDF → .docx (layout, ruled tables)
      to-excel.ts, xlsx.ts             PDF → .xlsx (ruled tables + columns from text alignment)
      digisign.ts      PAdES digital signatures (.p12/.pfx, node-forge)
      exif.ts          JPEG orientation (main thread)
      mupdf-patch.ts   MuPDF.js fixes: PDFObject.Null.get() returns Null; destroying a document also destroys its pages; loadImage reference leak; no extra copy when opening; out-of-memory detection
    tools/
      edit.ts          the editor UI (also serves sign-pdf and redact-pdf)
      framework.ts     shared tool UI: file picking, thumbnail grid, results, ZIP
      page-tools.ts, process-tools.ts, convert-tools.ts, more-tools.ts
      img-util.ts      image decoding, canvas trimming
    i18n/              UI strings: types.ts (which strings exist), strings/<locale>.ts (one file per language), index.ts (this page's strings), all.ts (tests only)
  scripts/
    gen-pages.mjs      generates every static HTML page (all locales × all tools)
    i18n/tools.mjs     tool registry: slug, category, icon, ready flag, names, NEXT
    i18n/content*.mjs  long-form page text, FAQ, privacy, terms (9 locales)
    build_fonts.py     builds bundled open fonts + public/fonts/catalog.json
    build_cmaps.mjs    Adobe CJK CMaps → compact JSON (for CID fonts with no ToUnicode)
    copy-ocr.mjs       copies tesseract.js worker/core into public/ocr
    fetch_ocr_lang.mjs downloads tessdata (fast, or `best` for accurate mode with Korean)
    fetch_paddle_models.mjs downloads the PaddleOCR models, checks SHA-256, gzips them into public/ocr/paddle
    convert_korean_rec.py   converts the official PaddleOCR Korean model to ONNX (pinned paddle2onnx), checks it against Paddle, gzips it
    asset-headers.mjs  after vite build: one long-cache rule per file in dist/assets (see Deploying)
    reload-script.mjs  the inline script that recovers a page whose /assets/ files failed to load
    pack-source.mjs    builds dist/source.zip; fails on any file over 25 MiB
  public/              fonts/, cmaps/, ocr/, img/ (served as-is)
  tests/               vitest unit tests (Node, real MuPDF) + fixture generators (*.py)
  e2e/                 Playwright tests (Chromium, Edge, Firefox, WebKit)
```

The per-locale folders in `web/` (`zh-tw/`, `edit-pdf/`, `index.html`, …) and `404.html` are **generated** by `gen-pages.mjs` and gitignored. Edit the generator or `scripts/i18n/*`, not the output.

## Build and pages

`npm run build` = `gen-pages.mjs` → `copy-ocr.mjs` → `tsc` → `vite build` → `asset-headers.mjs` → `pack-source.mjs`.

- `gen-pages.mjs` writes one HTML file per (locale, page), with English at the root. Each tool page contains `<div id="app" data-tool="slug">`, and `main.ts` dynamic-imports only that tool's module. `vite.config.ts` gets the page list from `pageFiles()`.
- Each page loads only its own language's strings (`pageScripts` adds `src/i18n/strings/<locale>.ts`). Bundling doesn't fix which script runs first, so code that needs strings starts from `whenStrings` (`src/i18n/index.ts`): `main.ts` loads the tool module there, and tool modules can then call `pageStrings()` at the top level. Page code must not import `i18n/all.ts` or a language file directly (`tests/page-strings.test.ts`).
- `404.html` (text in `scripts/i18n/not-found.mjs`, all 9 languages) is served for unknown addresses by `not_found_handling` in `wrangler.jsonc`.
- To add a tool:
  1. Add it to `TOOLS` in `scripts/i18n/tools.mjs` (with `ready: true`).
  2. Add its page text to `content*.mjs`.
  3. Add a loader in `main.ts`.
  4. Implement the logic in `core/` and the UI in `tools/`.
- Cloudflare rejects any static file over 25 MiB. That is why OCR "best" language data and fonts are kept out of `source.zip`.

## Workers and RPC

`client.ts` wraps a Worker in a Proxy: `await engine.method(...args)`.

- Protocol: `{id, method, args}` → `{id, ok, result}` or `{id, ok: false, code, message, detail}`.
- Errors come back as `EngineCallError` with a stable `code`, which the UI maps to localized text.
- The first `put` of file bytes is *transferred*, not copied.
- `worker.ts` holds one `PdfEditorEngine`. `ops-worker.ts` is a method table over the stateless `core/*` modules. Heavy optional dependencies (`digisign` → node-forge) are lazy-imported there.
- If the worker fails before it posts `ready` (WASM or module load error), the waiting calls and every later call reject with code `worker` instead of hanging; `messageerror` rejects the calls in flight (`connect`, testable with a fake worker).
- Progress: a method that reports progress gets its own reporter per call (`methodFor` in `ops-worker.ts`), never a shared variable.

## The editor engine (`core/engine.ts`)

### Text model

- `getSpans(page)` returns MuPDF structured-text spans, enriched with font info: base font, embedded or not, bold/italic, `kind`, `weight`, and `symbol` for math/symbol fonts.
- `getLines(page)` groups spans into lines for whole-line editing.
- `getBlocks(page)` groups lines into paragraphs (`TextBlock.para`): consecutive lines in the same column with the same size and line spacing, where each line ended because it was full (the next line's first word wouldn't fit before the column's right margin). List items, lines with symbol fonts or super/subscripts, and paragraphs with line art or images inside (formulas, underlines) stay single lines. A two-line group needs another line in the same column to confirm the right margin.
- Coordinates are MuPDF page space: top-left origin, rotation applied, in points.

### Editing text: the font decision chain

`planEdit` / `planLineEdit` only plan (the UI shows the plan before you apply). `applyEdit` / `applyLineEdit` write to the PDF. Fonts are tried in this order (`resolveLineInner`):

1. **Original embedded subset**, plus other subsets of the same font elsewhere in the document (`familySubsets`). Missing glyphs are detected per character. Symbol fonts keep their original glyphs, and newly typed characters borrow a nearby text font (`nearbyFonts`).
2. **A registered full font**: a matching local font, a font file the user picked, or a bundled open font with the same name (`public/fonts/catalog.json`).
3. **A PDF standard-14 font**, when the original wasn't embedded and the text is Latin-1.
4. **A style-matched fallback** (`pickFallback`): same kind (sans / serif / kai / round) and nearest weight. Its size is adjusted to the original glyph height (`sizeMatch`, stored as `Run.scale`). If the heaviest weight available is still too light, faux bold is applied (`fauxBoldFor` → stroke with `2 Tr`).

**Per-character mixing.** Between steps 2 and 4, a line whose subset lacks only some characters is not switched wholesale: `originalRuns` keeps original-font runs for the characters it has and writes only the missing ones with the style-matched fallback (same `sizeMatch` scale and faux bold, same baseline). This is used when the missing characters are at most as many as the ones available, and when no registered full font of the same name exists (that one is exact, so it wins). If the fallback *is* the original family (e.g. the PDF already uses Noto Sans TC), the whole line uses it instead, since that is exact. Plans mark this with `mixed: true`; the UI says "only these characters use …". Symbol-font spans that need the fallback for new characters are also `mixed`.

The plan's `source`, `exact`, `missing` and `fallbackName` drive the UI messages. CID fonts without ToUnicode are handled by loading Adobe CMaps (`neededOrderings` / `addOrderingMap`). Kangxi radicals and compatibility ideographs are normalized (`normalizeRadicalCMap`).

The write step is split into: `write.ts` (`writeLines`, the flow, inside one journal operation), `write-layout.ts` (where the lines go; all overflow errors are thrown here, before the document changes), `write-ops.ts` (content-stream strings, pure), `bg-fill.ts` and `bg-extent.ts` (background color and area), `push.ts` (what moves down or right).

Everything that records existing artwork to draw it again (`captureArtIn`, `captureBelow`, `captureRight`) or to reason about it (`artBoxes`, `pushAmount`) runs the page through a device that includes `ClipStack` (`clip-stack.ts`). A path's box is what is left of it after clipping, invisible art is skipped, and the clip is written again with the art (`MovedPath.clip`, `MovedImage.clip`). Clips that can't be written back (text, stroked paths, image masks) make the art not redrawn, or the push refused; an image's own soft mask doesn't count, because it travels with the image. Our own redrawn art is always clipped, so ignoring clips breaks the second edit of a file.

`writeLines` removes the old text, draws the new text, and can push content below downward when a block grows (`captureBelow`). It only pushes when the new lines would actually hit something (`pushAmount`): if the blank space below is enough, nothing moves and the erase box simply grows. The UI previews this with `pushPreview`. Items that straddle the cut line but don't overlap the new text horizontally (a picture in the next column) stay where they are; they are erased with the rest and redrawn unmoved.
- **Pushing the rest of the line right** (`captureRight`, `EditRequest.pushRight`, on by default): when a single line grows wider than it was (beyond the 6% squeeze), things that follow it on the same line in a tight chain (gap at most max(4, 1.2 x size): following text, superscripts, units, inline paths and images) are erased item by item and redrawn shifted right; text is rewritten in its own font. A wider gap (the next table column) ends the chain and is never moved. If the chain would hit what comes next, run off the page, contains text that cannot be rewritten exactly, or overlaps other content, the edit fails with `overflow` instead of erasing the neighbours. Paths being moved are excluded from `captureArtIn` so they are not also redrawn in place.
- **Live preview of the real result** (`previewEdit`): runs the normal apply path, and just before `endOperation` renders only the affected region (union of old and new text, anything pushed right, everything below when pushing down) with a `DrawDevice` into an offset pixmap, then throws an internal `PreviewDone` so the operation is abandoned. The document, journal and caches are unchanged. The editor requests it 0.18 s after typing stops (0.35 s if the previous preview took over 250 ms), overlays the image and makes the textarea text transparent (caret only); for single lines it sets letter-spacing so the caret lines up with the real glyph widths; for paragraphs it spreads the difference between the browser-font width and the total written line widths over all characters, so the textarea wraps like the real result. When an edit fails with `overflow`, the UI offers "shrink to X pt" (size × available ÷ width, not below half the size) in the error and the status toast. `renderRGBA` un-premultiplies MuPDF's RGBA before handing it to `ImageData`.

Paragraph reflow (`applyBlockEdit` → `layoutBlock`): the edited text is diffed against the paragraph. Lines before the first change are left untouched; from there the text is re-broken greedily (CJK per character with line-start/line-end punctuation rules, Latin per word) to the paragraph width, calibrated by how much the original lines were squeezed. Once a break lands on an original line start and the rest of the text is unchanged, the remaining lines are kept (not rewritten at all if the line count didn't change). Justified paragraphs get character spacing (`Tc`, CJK) or word spacing (`TJ` offsets, Latin) on full lines. `writeLines` takes per-line x offsets (first-line indent) and `added` (extra lines) so push-down works the same way. Changing the width or the size reflows the whole paragraph. The log records the unwrapped text, so replay re-runs the same layout.

Push-down moves what is below by how much the last baseline moved (`paraGrowth` in `para-growth.ts`): the extra lines plus the larger spacing of the existing ones, so making the size bigger pushes even when no line is added.

Grouping lines into paragraphs (`getBlocks`): normally each line is compared with the one before it. On pages with columns side by side the lines of the columns alternate, so `column-layout.ts` (pure) first finds the columns, and each line is compared with the previous line of its own column. A column needs at least three wide lines (14 em) next to three wide lines of the other one; that is what keeps table rows from becoming a paragraph. `getLines` uses the same columns to cut lines that were merged across a narrow gutter.

Push-down also works per column (`column-push.ts`, pure): what is in another column is neither erased nor redrawn. From the first item that spans the columns (a full-width table, the next section), everything moves as on a single-column page.

Moved text is written back the way it was drawn (`moved-text.ts`): every character at its original offset, in its original direction, with its original paint mode (`text-paint.ts`: stroked faux bold, invisible OCR text). When a font has several codes for one character, `code-choice.ts` picks one that has a glyph. `push-room.ts` keeps a minimum gap to the next paragraph and pushes only the shortfall.

Line-end hyphens are joined or kept by `core/hyphen.ts`, shared by the paragraph editor and the Word export: it looks for the word elsewhere in the document first.

One page can hold several embedded fonts with the same name: the original subset and the full copy an edit added. The `Font` that structured text reports may be the other one, and its glyph codes don't match. Always go through `fontFileOf` before looking up codes or widths. A word can also span two fonts; `wordWidth` measures each part with its own.

Scanned pages (`scanLook` → `planScan` → `applyScan`): the editor runs tesseract.js on the rendered page (PSM 4, lines split at wide gaps so table cells stay separate) or, for files that were already OCR'd, uses the invisible GlyphLessFont layer. `scanLook` renders the line's surroundings at the scan's own resolution and `eraseLine` (scan.ts) builds the patch: per-column paper level, ink = clearly darker pixels minus long horizontal/vertical runs (underlines, table rules), only components touching the OCR box, grown over anti-aliasing and JPEG ringing, filled with paper colour plus texture sampled nearby. The patch is stored as a full-colour PNG plus a separate mask (an SMask), so downscaled rendering doesn't show a dark seam. `planScan` picks a font (Helvetica/Times for ASCII, otherwise a style-matched fallback), derives size and baseline from the original ink box and the OCR text's glyph extents in that font, and letter spacing (`Tc` for CJK) or horizontal scale (`Tz` for Latin) from the ink width; bold is decided from vertical stroke width ÷ size (different thresholds for CJK and Latin). The result is an added object of kind `scan` (patch + text, values precomputed so replay is identical); editing the same line again replaces it through a `change` entry. On already-OCR'd pages the invisible text under the line is removed with a text-only redaction.

Wrapping: outside paragraphs the engine doesn't wrap on its own; lines come from newline characters in the text. The editor's inline box wraps visually (drag handle or page margin), and on commit calls `wrapText(page, id, text, width)`, which breaks lines using the same fonts and widths `writeLines` will use. The wrapped text (with its newlines) is what gets logged, so replay is deterministic.

### Added objects

`NewObject` is one of `text | image | ink | rect | shape | redact`. `addObject(page, obj)` appends a content stream (wrapped in `q … Q`). Redact is different: it uses MuPDF redaction annotations, so text, image pixels and touching line art are really removed. `listObjects` / `moveObject` / `deleteObject` support selection, drag and resize in the UI.

### Page operations

`pageOp({type: rotate | delete | insert | move})` runs inside one MuPDF journal operation. `mapPage` keeps added objects attached to the right page after pages move.

### Undo and redo: log plus replay

Every change is appended to `log` (`edit`, `add`, `change`, `page`), and `pos` marks the current point.

- If every entry maps 1:1 to a MuPDF journal step, undo and redo use the journal (fast).
- Otherwise (objects moved or deleted, or page ops), `rebuild(n)` reopens the original bytes and replays the first `n` entries (`replaying = true`). Replayed edits find their target again by text and position (`replayTarget`).
- **Any new kind of change must be replayable:** it must be deterministic, given the original bytes and the log.

### Saving

`save()` works on a copy: it subsets the fonts that edits added and saves with `garbage=4,compress=yes`. The live document is never rewritten.

Fonts of the original file are left alone (`save-fonts.ts`), including characters it doesn't use: with them removed, the next edit of the downloaded file would need a substitute font. Fonts added by edits are recognized by their object number, which is above the object count at open. Don't call `resolve()` on every object before saving: MuPDF then merges Form XObjects that are not the same and text disappears.

## Editor UI (`tools/edit.ts`)

A single module; read it top to bottom.

- The page is rendered to a canvas at `displayScale()`, which is fit-to-width × `zoom`.
- Overlays on top of the canvas:
  - text boxes (`#pageBox .box`)
  - added objects (`#objLayer`)
  - the drawing layer for annotation modes (`#drawLayer`)
  - find hits
- Modes (`MODE_ORDER`): edit, text, image, sign, highlight, draw, shape, whiteout, redact. Number keys 1–9 switch modes; `?` shows all shortcuts.
- Text editing happens in place: `openInline` opens a textarea over the block, and `commitInline` calls `applyEdit`.
- Edit granularity: span, line (`lineMode`), or paragraph (`paraMode`, on by default; uses `getBlocks` / `applyBlockEdit`). For paragraphs the textarea gets the paragraph's width, line height, first-line `text-indent` and a calibrated `letter-spacing` so the browser's wrapping matches the engine's; the right-hand grip changes the paragraph width.
- Find and replace (Ctrl+F) searches every page's spans or lines. Replace goes through the same inline-edit path, so the font rules still apply.
- Add text can use a font from the PDF (`docFonts`, `NewObject.text.font`). The engine writes it through `resolveLine` on a span that uses that font, so the same font chain as editing applies (original subsets, then a style-matched fallback for missing characters).
- Moving text: dragging a text box (or the inline editor's move handle) shows snap guides and distances (`snapMove` / `drawGuides`), then applies an edit with `offset`. The engine erases the original spot and writes the text, in the same fonts, at origin + offset.
- Saved signatures live only in `localStorage` (`sfp-signatures`, PNG base64, max 8).

## Other tools

- Each tool follows the same pattern: pick files (`framework.ts`) → call `ops-worker` → show the result or a ZIP. The "next tool" handoff uses `handoff.ts`.
- OCR, fast mode: tesseract.js from `/ocr/`, with `/ocr/lang` and the SIMD cores.
- OCR, accurate mode: PaddleOCR PP-OCRv6 small (one model for Chinese, English, Japanese and European languages; 98% vs Tesseract best 89% on a real delivery-note scan).
  - Runs in `paddle-worker.ts` on onnxruntime-web (CPU WASM, single thread: the site has no cross-origin isolation because COOP/COEP would break AdSense). Vite emits `ort-wasm-simd-threaded.wasm` (14 MB, 3.9 MB gzip) into `/assets/`; the jsep build is 28 MB, over Cloudflare's 25 MiB file limit, so only `onnxruntime-web/wasm` is imported.
  - Models are `/ocr/paddle/*.onnx.gz` (7.6 + 17.7 MB), decompressed in the worker with `DecompressionStream`. The dictionary is inside the recognition model (`metadata_props.character`).
  - Pages are rendered at 300 dpi as raw RGB (`renderPixels`); lines come back as image-pixel boxes and `addLinesLayer` writes them as invisible text (3 Tr) with Tesseract's glyphless font, scaled with Tz to fill each box.
  - Korean (alone or with English) uses a second recognition model, PP-OCRv5 korean mobile (`korean_PP-OCRv5_mobile_rec.onnx.gz`, 7.9 MB), converted by us from the official Paddle model with `scripts/convert_korean_rec.py`; the detector is shared. `paddleModelFor` (paddle-client.ts) picks the model; the editor (`scan.ts`) and the OCR tool both use it. About 20 MB the first time vs 26 MB for Tesseract Korean.
  - Korean photos: `looksLikePhoto` (background brightness spread > 45) → `flattenLighting` (divide by the paper background, light smoothing, contrast) before recognition; `restoreSpaces` puts back spaces the model drops next to Hangul on blurry crops, from blank gaps in the line image. Tilted pages are straightened (`estimateSkew`) and rows are numbered in the straightened image (`OcrLine.row`), so a price stays on its item's line after boxes are mapped back. Measured on generated receipt photos (3–7°, blur, uneven light): 99–100% of characters, vs Tesseract 60–80%.
  - Korean mixed with Chinese or Japanese (`mixed`): the multi model's dictionary has no Hangul and the Korean model's has no Han or kana, so both read every box (one detection pass). `mergeReads` (`paddle-mix.ts`) keeps the read with more letters × confidence and inserts, by position in the line, the other read's characters that the winner's dictionary lacks (per-character confidence ≥ 0.5 from the CTC decode). About 38 MB the first time.
  - Korean mixed with a European language: Tesseract `/ocr/lang-best`, which **must** use the non-SIMD core `/ocr/core/tesseract-core.wasm.js` (tessdata_best needs DotProductSSE).
- Digital signatures (`digisign.ts`):
  - MuPDF writes the signature field and a placeholder. ByteRange placeholder values must stay below 2³¹, because MuPDF integers are 32-bit.
  - node-forge builds a detached PKCS#7 (`adbe.pkcs7.detached`), which is written into `/Contents`.
  - `verifySignature` re-checks the result. Output has been verified with pyHanko.
  - Keys: RSA is signed with node-forge (SHA-256); ECC P-256/P-384/P-521 with WebCrypto ECDSA (SHA-256/384/512 to match the curve; WebCrypto's r‖s output is converted to DER). node-forge can't parse EC keys or certificates, so the CMS SignedData is built by a small DER writer in `digisign.ts` and certificates are embedded byte-for-byte; to read names, validity and keyUsage from an EC certificate, forge is given a copy with the public key swapped for a dummy RSA key. `signPdf` and `verifySignature` are async. Other keys (secp256k1, Ed25519) → `unsupported-key`; certificates whose keyUsage lacks digitalSignature/nonRepudiation → `not-for-signing`. Checked independently with `openssl cms -verify` in the unit tests and with pyHanko (intact, valid, trusted, whole-file coverage). Expiry is checked in the UI. Test certificates: `tests/make_certs.sh` → `tests/fixtures/certs/`.
- MuPDF.js memory: a page keeps its document (and the whole file buffer) alive, and WASM memory doesn't trigger JS garbage collection. `mupdf-patch.ts` tracks loaded pages (WeakRef) and destroys them with the document; without it, reopening a 200 MB file ran out of memory on the 11th time. Allocation failures map to the `out-of-memory` error code instead of `not-pdf`. `PDFDocument.loadImage()` returns an image with one reference too many (the `Image` constructor keeps the pointer again), so `destroy()` never freed it; the patch drops the extra reference, detected by matching the constructor and `loadImage` source in a way that survives minification. `openDocument(Uint8Array)` copies the array in JS first; the patch hands over the whole `ArrayBuffer` when the array covers it. The editor keeps the original file as a WASM `Buffer` and opens documents from it (no JS copy, no copy on rebuild). Saving still peaks at about 3× the output size in WASM because MuPDF grows its output buffer by 1.5× and the freed blocks can't be reused.

## Testing

| What | Command (from `web/`) |
| --- | --- |
| Types (`src`, then `tests` + `e2e` with `tsconfig.test.json`) | `npm run typecheck` |
| Unit (Node, real MuPDF) | `npx vitest run` |
| E2E, all 4 browsers (builds, then serves on :4173) | `npx playwright test` |
| E2E against the live site | `BASE_URL=https://samefontpdf.com npx playwright test` |

- GitHub Actions (`.github/workflows/test.yml`) runs the build, the type check and the unit tests on every push to `main` and on pull requests. Browser tests run locally only.
- `vite preview` sends the production headers (`scripts/site-headers.mjs`), and every browser test fails if the content security policy blocks anything (`e2e/test.ts`).
- Damaged files (`tests/damaged.test.ts`): truncated, garbage, wrong file type, broken xref, page-tree loops, corrupt streams, absurd MediaBox, random byte flips. Each tool must either work or fail with a coded error, and the editor and the other tools must agree.
- Browser memory (Chromium, renderer process peak): `MEM=1 npx playwright test e2e/memory.spec.ts --project=chromium` → `test-results/memory.txt`.
- Fixtures are generated by `tests/make_*.py` (PyMuPDF, fontTools) and committed.
- Python tools run in `web/.venv`. `python-docx` is in `web/.venv-docx`, used by `tests/check_docx.py`.
- On Windows, run vitest from a path with an uppercase drive letter (`C:\…`).
- Never commit users' PDFs. When debugging with a real file, record only statistics.

## Deploying

Every push to `main` triggers a Cloudflare Workers Build (root `web`, `npm run build`, `npx wrangler deploy`). Check the GitHub check run, then smoke-test with `BASE_URL`.

Response headers are in `web/public/_headers`: an enforced `Content-Security-Policy`, `X-Frame-Options`, `Permissions-Policy` (device features off, `local-fonts` kept for the site) and HSTS. Pages have two inline scripts, the theme script and `scripts/reload-script.mjs`; when one changes, update its `sha256-` hash in the policy (`tests/site-headers.test.ts` checks both). Turning ads on needs Google's origins in the policy first; `gen-pages.mjs` stops the build otherwise. Don't add `no-transform` to `Cache-Control`: it turns off Cloudflare's compression for that file.

While a deployment rolls out (a few seconds), a new page can ask a location that still has the old version for a new file and get a 404. Two things keep that from sticking:

- `_headers` rules also apply to 404s, so a `/assets/*` rule would let browsers remember the 404 for a year. `asset-headers.mjs` replaces it in `dist/_headers` with one rule per existing file (Cloudflare allows 100 rules; the build fails above that). Missing files get the `/*` rule, which is checked every time.
- `reload-script.mjs` refetches the page's `/assets/` files past the cache and reloads, at most three times in five minutes. It stops acting once `main.ts` or `home.ts` sets `data-ready` on `<html>`, so it never throws away a file the user has opened (`e2e/report23.spec.ts`).
