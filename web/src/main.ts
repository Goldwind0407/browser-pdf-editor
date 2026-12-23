// 工具頁入口：依頁面上的 data-tool 載入對應的工具（各工具分開打包，只下載用得到的程式）
import "./style.css";
import "./shell";
import { whenStrings } from "./i18n";

const tool = document.getElementById("app")?.dataset.tool;
const loaders: Record<string, () => Promise<unknown>> = {
  "edit-pdf": () => import("./tools/edit"),
  "sign-pdf": () => import("./tools/edit"),
  "merge-pdf": () => import("./tools/page-tools").then(m => m.merge()),
  "split-pdf": () => import("./tools/page-tools").then(m => m.split()),
  "organize-pdf": () => import("./tools/page-tools").then(m => m.organize()),
  "rotate-pdf": () => import("./tools/page-tools").then(m => m.rotate()),
  "delete-pages": () => import("./tools/page-tools").then(m => m.deletePages()),
  "jpg-to-pdf": () => import("./tools/convert-tools").then(m => m.imagesToPdf()),
  "pdf-to-jpg": () => import("./tools/convert-tools").then(m => m.pdfToImages()),
  "pdf-to-word": () => import("./tools/convert-tools").then(m => m.pdfToWord()),
  "pdf-to-excel": () => import("./tools/convert-tools").then(m => m.pdfToExcel()),
  "compress-pdf": () => import("./tools/process-tools").then(m => m.compress()),
  "watermark-pdf": () => import("./tools/process-tools").then(m => m.watermark()),
  "add-page-numbers": () => import("./tools/process-tools").then(m => m.pageNumbers()),
  "protect-pdf": () => import("./tools/process-tools").then(m => m.protect()),
  "unlock-pdf": () => import("./tools/process-tools").then(m => m.unlock()),
  "redact-pdf": () => import("./tools/edit"),
  "crop-pdf": () => import("./tools/more-tools").then(m => m.cropTool()),
  "resize-pdf": () => import("./tools/more-tools").then(m => m.resizeTool()),
  "extract-pages": () => import("./tools/more-tools").then(m => m.extractTool()),
  "pdf-metadata": () => import("./tools/more-tools").then(m => m.metadataTool()),
  "repair-pdf": () => import("./tools/more-tools").then(m => m.repairTool()),
  "fill-pdf-form": () => import("./tools/more-tools").then(m => m.fillFormTool()),
  "compare-pdf": () => import("./tools/more-tools").then(m => m.compareTool()),
  "ocr-pdf": () => import("./tools/more-tools").then(m => m.ocrTool()),
  "digital-sign-pdf": () => import("./tools/more-tools").then(m => m.digitalSignTool()),
};
// 工具的程式一載入就會用到介面文字。載入完成後設定 data-ready：之後下載失敗不會自動重新整理（scripts/reload-script.mjs）
whenStrings(() => void loaders[tool ?? ""]?.().then(() => { document.documentElement.dataset.ready = "1"; }));
