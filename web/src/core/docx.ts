/**
 * 最小的 Word（.docx）產生器：段落（字型、字級、粗斜體、顏色、對齊、縮排、段前距）、圖片、表格（含合併儲存格）、分頁。
 * 不依賴其他套件，用 fflate 打包成 zip。
 */
import { zipSync, strToU8 } from "fflate";

export interface DocxRun { text: string; font?: string; size?: number; bold?: boolean; italic?: boolean; color?: string }
export interface DocxPara { kind: "p"; runs: DocxRun[]; align?: "left" | "center" | "right"; indent?: number; spaceBefore?: number }
export interface DocxImage { kind: "img"; png: Uint8Array; width: number; height: number; indent?: number; spaceBefore?: number }
/** 表格的一格：gridSpan＝往右合併幾欄；vMerge＝和上一列合併（restart 是合併區的第一格，continue 是被合併的格子） */
export interface DocxCell { paras: DocxPara[]; gridSpan?: number; vMerge?: "restart" | "continue" }
export interface DocxTable { kind: "table"; colWidths: number[]; rows: DocxCell[][]; rowHeights?: number[]; indent?: number; spaceBefore?: number }
export interface DocxPage { width: number; height: number; items: (DocxPara | DocxImage | DocxTable)[] }

/** XML 文字跳脫，並移除 XML 不允許的控制字元 */
const esc = (s: string) => s
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
  .replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const twip = (pt: number) => Math.max(0, Math.round(pt * 20));
const emu = (pt: number) => Math.max(1, Math.round(pt * 12700));
export const MARGIN = 54; // 0.75 吋

function runXml(r: DocxRun): string {
  const pr: string[] = [];
  if (r.font) { const f = esc(r.font); pr.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`); }
  if (r.bold) pr.push("<w:b/>");
  if (r.italic) pr.push("<w:i/>");
  if (r.color && r.color !== "000000") pr.push(`<w:color w:val="${r.color}"/>`);
  if (r.size) { const hp = Math.max(2, Math.round(r.size * 2)); pr.push(`<w:sz w:val="${hp}"/><w:szCs w:val="${hp}"/>`); }
  const rpr = pr.length ? `<w:rPr>${pr.join("")}</w:rPr>` : "";
  // 跳格字元要用 <w:tab/>
  return r.text.split("\t").map((part, k) => `<w:r>${rpr}${k ? "<w:tab/>" : ""}${part ? `<w:t xml:space="preserve">${esc(part)}</w:t>` : ""}</w:r>`).join("");
}

function pPr(o: { align?: string; indent?: number; spaceBefore?: number; pageBreakBefore?: boolean }) {
  const pr: string[] = [];
  if (o.pageBreakBefore) pr.push("<w:pageBreakBefore/>");
  pr.push(`<w:spacing w:before="${twip(o.spaceBefore ?? 0)}" w:after="0"/>`);
  if (o.indent && o.indent > 1) pr.push(`<w:ind w:left="${twip(o.indent)}"/>`);
  if (o.align && o.align !== "left") pr.push(`<w:jc w:val="${o.align}"/>`);
  return `<w:pPr>${pr.join("")}</w:pPr>`;
}

function tableXml(t: DocxTable, usable: number): string {
  // 表格比版面寬就等比例縮小欄寬
  const total = t.colWidths.reduce((a, b) => a + b, 0);
  const k = total > usable ? usable / total : 1;
  const cols = t.colWidths.map(w => twip(w * k));
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const pr = `<w:tblPr><w:tblW w:w="${cols.reduce((a, b) => a + b, 0)}" w:type="dxa"/>` +
    (t.indent && t.indent > 1 ? `<w:tblInd w:w="${twip(t.indent)}" w:type="dxa"/>` : "") +
    `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(border).join("")}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="57" w:type="dxa"/><w:right w:w="57" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
  const grid = `<w:tblGrid>${cols.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
  const rows = t.rows.map((row, r) => {
    let c = 0;
    const cells = row.map(cell => {
      const span = cell.gridSpan ?? 1;
      const w = cols.slice(c, c + span).reduce((a, b) => a + b, 0);
      c += span;
      const tcPr = `<w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}` +
        `${cell.vMerge === "restart" ? '<w:vMerge w:val="restart"/>' : cell.vMerge === "continue" ? "<w:vMerge/>" : ""}</w:tcPr>`;
      // 每一格至少要有一個段落（Word 規定）
      const paras = cell.paras.length ? cell.paras.map(p => `<w:p>${pPr(p)}${p.runs.map(runXml).join("")}</w:p>`).join("") : "<w:p/>";
      return `<w:tc>${tcPr}${paras}</w:tc>`;
    }).join("");
    const h = t.rowHeights?.[r];
    return `<w:tr>${h ? `<w:trPr><w:trHeight w:val="${twip(h * k)}"/></w:trPr>` : ""}${cells}</w:tr>`;
  }).join("");
  return `<w:tbl>${pr}${grid}${rows}</w:tbl>`;
}

function imageXml(rid: string, id: number, w: number, h: number) {
  const cx = emu(w), cy = emu(h);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>` +
    `<pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

export function buildDocx(pages: DocxPage[], title = ""): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const rels: string[] = [`<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`];
  const body: string[] = [];
  let img = 0;
  pages.forEach((page, pi) => {
    const usable = page.width - 2 * MARGIN;
    if (!page.items.length) { body.push(`<w:p>${pPr({ pageBreakBefore: pi > 0 })}</w:p>`); return; }
    page.items.forEach((it, k) => {
      const first = pi > 0 && k === 0;
      if (it.kind === "p") {
        body.push(`<w:p>${pPr({ ...it, pageBreakBefore: first })}${it.runs.map(runXml).join("")}</w:p>`);
      } else if (it.kind === "table") {
        // 表格前的間距與分頁用一個空段落表示（表格本身不能設段前距、分頁）
        if (first || (it.spaceBefore ?? 0) > 2) body.push(`<w:p>${pPr({ spaceBefore: Math.max(0, (it.spaceBefore ?? 0) - 12), pageBreakBefore: first })}</w:p>`);
        body.push(tableXml(it, usable));
      } else {
        img++;
        const rid = `rIdImg${img}`;
        files[`word/media/image${img}.png`] = it.png;
        rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${img}.png"/>`);
        // 圖片不超過版面寬度
        const s = Math.min(1, usable / it.width);
        body.push(`<w:p>${pPr({ indent: it.indent, spaceBefore: it.spaceBefore, pageBreakBefore: first })}${imageXml(rid, img, it.width * s, it.height * s)}</w:p>`);
      }
    });
  });
  // 文件最後是表格時，Word 要求後面還有一個段落
  if (body.length && body[body.length - 1].startsWith("<w:tbl>")) body.push("<w:p/>");
  const p0 = pages[0] ?? { width: 595, height: 842 };
  const sect = `<w:sectPr><w:pgSz w:w="${twip(p0.width)}" w:h="${twip(p0.height)}"${p0.width > p0.height ? ' w:orient="landscape"' : ""}/>` +
    `<w:pgMar w:top="${twip(MARGIN)}" w:right="${twip(MARGIN)}" w:bottom="${twip(MARGIN)}" w:left="${twip(MARGIN)}" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr>`;

  files["[Content_Types].xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  files["_rels/.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  files["docProps/core.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title></cp:coreProperties>`);
  files["word/_rels/document.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`);
  files["word/styles.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`);
  files["word/document.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join("")}${sect}</w:body></w:document>`);
  return zipSync(files, { level: 6 });
}
