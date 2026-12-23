// 首頁、隱私權、條款頁：共用版型；首頁另有大拖放區（丟檔案 → 選工具 → 帶著檔案開啟該工具）
import "./style.css";
import "./shell";
import { goWithFiles } from "./handoff";

const box = document.getElementById("homeDrop");
if (box) {
  const zone = document.getElementById("homeZone")!;
  const pick = document.getElementById("homePick")!;
  const input = document.getElementById("homeFile") as HTMLInputElement;
  const list = document.getElementById("homeTools")!;
  const label = document.getElementById("homeFiles")!;
  // 依檔案類型推薦的順序（最常用的在前面）
  const ORDER = ["edit-pdf", "sign-pdf", "fill-pdf-form", "compress-pdf", "merge-pdf", "split-pdf", "ocr-pdf", "pdf-to-word", "pdf-to-excel", "pdf-to-jpg",
    "organize-pdf", "rotate-pdf", "delete-pages", "extract-pages", "crop-pdf", "resize-pdf", "redact-pdf", "watermark-pdf", "add-page-numbers",
    "protect-pdf", "unlock-pdf", "pdf-metadata", "repair-pdf", "compare-pdf", "jpg-to-pdf"];
  const cards = new Map<string, HTMLAnchorElement>();
  document.querySelectorAll<HTMLAnchorElement>(".tools-wrap .tool-card[data-slug]").forEach(a => cards.set(a.dataset.slug!, a));
  let files: File[] = [];

  const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  const isImage = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/i.test(f.name);
  /** 這些檔案適合用哪些工具 */
  function suitable(fs: File[]): string[] {
    const pdfs = fs.filter(isPdf), images = fs.filter(isImage);
    if (!pdfs.length) return images.length ? ["jpg-to-pdf"] : [];
    if (pdfs.length === 1) return ORDER.filter(s => !["merge-pdf", "compare-pdf", "jpg-to-pdf"].includes(s));
    return ["merge-pdf", "compress-pdf", ...(pdfs.length === 2 ? ["compare-pdf"] : [])];
  }
  function choose(picked: File[]) {
    const slugs = suitable(picked).filter(s => cards.has(s));
    if (!slugs.length) return;
    // 有 PDF 就只帶 PDF；只有圖片就帶圖片
    files = picked.some(isPdf) ? picked.filter(isPdf) : picked.filter(isImage);
    label.textContent = files.length === 1 ? files[0].name : (box!.dataset.nfiles ?? "{n}").replace("{n}", String(files.length));
    list.replaceChildren(...slugs.map(s => {
      const c = cards.get(s)!.cloneNode(true) as HTMLAnchorElement;
      c.addEventListener("click", e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        goWithFiles(c.href, files);
      });
      return c;
    }));
    zone.hidden = true;
    pick.hidden = false;
    pick.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  input.addEventListener("change", () => { if (input.files?.length) choose([...input.files]); input.value = ""; });
  document.getElementById("homeAnother")!.addEventListener("click", () => { pick.hidden = true; zone.hidden = false; files = []; input.click(); });
  zone.addEventListener("dragover", e => { e.preventDefault(); zone.classList.add("over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  // 檔案丟在整個頁面任何地方都接收（避免瀏覽器直接打開 PDF、離開網站）
  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => {
    e.preventDefault();
    zone.classList.remove("over");
    const fs = [...(e.dataTransfer?.files ?? [])];
    if (fs.length) choose(fs);
  });
}
// 頁面的程式都載入了：之後下載失敗不會自動重新整理（scripts/reload-script.mjs）
document.documentElement.dataset.ready = "1";
