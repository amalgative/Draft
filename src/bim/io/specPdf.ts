/**
 * Deterministic Project Manual PDF publisher for `.amspec` documents.
 *
 * Dynamically imports `pdf-lib` so startup chunks never pull in the PDF engine.
 * Sets fixed epoch timestamps for bit-deterministic manual exports ready for
 * Amalgative Redline review and Record archival.
 */

import { t, tPlural } from "../../i18n/t";
import { activeSpecItems, type SpecDocument, type SpecItem } from "./amspec";
import { divisionTitle } from "./csiStarter";

const PAGE_W = 612; // Letter portrait (pt)
const PAGE_H = 792;
const MARGIN = 54;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FIXED_EPOCH = new Date(0);

/** Map non-WinAnsi characters to clean ASCII equivalents so Helvetica Standard-14 never throws. */
function winAnsiSafe(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\xFF\n\r\t]/g, " ");
}

function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  measure: (s: string, size: number) => number,
): string[] {
  const safe = winAnsiSafe(text);
  const out: string[] = [];
  for (const para of safe.split(/\r?\n/)) {
    const trimmed = para.trim();
    if (!trimmed) {
      out.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, fontSize) <= maxWidth || !line) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

interface TocEntry {
  readonly code: string;
  readonly division: string;
  readonly title: string;
  readonly startPage: number; // 1-based page index
}

/** Export active sections of `doc` into a deterministic Cover + TOC + Sections PDF. */
export async function exportSpecManualPdf(doc: SpecDocument): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const items = activeSpecItems(doc);

  const renderWithToc = async (tocPagesCount: number, tocEntriesInput: TocEntry[]) => {
    const pdf = await PDFDocument.create();
    pdf.setTitle(winAnsiSafe(doc.project.name || t("bim.spec.pdf.manualHeading")));
    pdf.setCreator("Amalgative Draft");
    pdf.setProducer("Amalgative Draft");
    pdf.setCreationDate(FIXED_EPOCH);
    pdf.setModificationDate(FIXED_EPOCH);

    const fontReg = await pdf.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const ink = rgb(0.1, 0.11, 0.14);
    const muted = rgb(0.4, 0.43, 0.48);
    const accent = rgb(0.42, 0.27, 0.8);
    const rule = rgb(0.82, 0.84, 0.88);
    const measure = (s: string, size: number) => fontReg.widthOfTextAtSize(s, size);

    // 1. Cover Page
    const cover = pdf.addPage([PAGE_W, PAGE_H]);
    cover.drawRectangle({ x: MARGIN, y: PAGE_H - 120, width: 56, height: 6, color: accent });
    cover.drawText(winAnsiSafe(t("bim.spec.pdf.manualHeading")), {
      x: MARGIN,
      y: PAGE_H - 160,
      size: 26,
      font: fontBold,
      color: ink,
    });
    const projectLabel = doc.project.name.trim() || t("bim.spec.pdf.untitledProject");
    cover.drawText(winAnsiSafe(projectLabel), {
      x: MARGIN,
      y: PAGE_H - 205,
      size: 18,
      font: fontBold,
      color: accent,
    });
    if (doc.project.number.trim()) {
      cover.drawText(
        winAnsiSafe(t("bim.spec.pdf.projectNumber", { number: doc.project.number.trim() })),
        { x: MARGIN, y: PAGE_H - 232, size: 11, font: fontReg, color: muted },
      );
    }
    if (doc.project.issueLabel?.trim()) {
      cover.drawText(
        winAnsiSafe(t("bim.spec.pdf.issueLabel", { label: doc.project.issueLabel.trim() })),
        { x: MARGIN, y: PAGE_H - 252, size: 11, font: fontReg, color: ink },
      );
    }
    cover.drawLine({
      start: { x: MARGIN, y: 120 },
      end: { x: PAGE_W - MARGIN, y: 120 },
      thickness: 0.75,
      color: rule,
    });
    cover.drawText(
      winAnsiSafe(
        tPlural("bim.spec.pdf.sectionCount", items.length) + " - " + doc.classification.toUpperCase(),
      ),
      { x: MARGIN, y: 98, size: 10, font: fontReg, color: muted },
    );

    // 2. Reserve TOC pages (to keep page numbering exact between passes)
    const tocPages = Array.from({ length: Math.max(1, tocPagesCount) }, () =>
      pdf.addPage([PAGE_W, PAGE_H]),
    );

    // 3. Render Sections
    const measuredToc: TocEntry[] = [];
    const pageFooterCodes: string[] = ["", ...Array.from({ length: tocPages.length }, () => "TOC")];

    for (const item of items) {
      let page = pdf.addPage([PAGE_W, PAGE_H]);
      const startPageNum = pdf.getPageCount();
      measuredToc.push({
        code: item.code,
        division: item.division,
        title: item.title,
        startPage: startPageNum,
      });
      pageFooterCodes.push(item.code);

      let y = PAGE_H - MARGIN - 18;
      const newSectionPage = () => {
        page = pdf.addPage([PAGE_W, PAGE_H]);
        pageFooterCodes.push(item.code);
        y = PAGE_H - MARGIN - 18;
      };
      const ensureSpace = (needPt: number) => {
        if (y - needPt < MARGIN + 24) newSectionPage();
      };

      const drawParagraph = (txt: string, size: number, bold = false, indent = 0) => {
        const font = bold ? fontBold : fontReg;
        const lines = wrapText(txt, CONTENT_W - indent, size, (s, sz) => font.widthOfTextAtSize(s, sz));
        const lh = size * 1.38;
        for (const line of lines) {
          ensureSpace(lh);
          if (line) {
            page.drawText(line, { x: MARGIN + indent, y, size, font, color: ink });
          }
          y -= lh;
        }
      };

      // Section Header
      page.drawText(winAnsiSafe(`${t("bim.spec.pdf.sectionWord")} ${item.code}`), {
        x: MARGIN,
        y,
        size: 10,
        font: fontBold,
        color: accent,
      });
      y -= 16;
      drawParagraph(item.title.toUpperCase(), 14, true);
      y -= 4;
      page.drawLine({
        start: { x: MARGIN, y },
        end: { x: PAGE_W - MARGIN, y },
        thickness: 0.75,
        color: rule,
      });
      y -= 14;

      // Structured Metadata Block
      const metaRows: [string, string][] = [];
      if (item.keynote.trim()) metaRows.push([t("bim.spec.field.keynote"), item.keynote.trim()]);
      if (item.metadata.manufacturer?.trim()) {
        metaRows.push([t("bim.spec.field.manufacturer"), item.metadata.manufacturer.trim()]);
      }
      if (item.metadata.product?.trim()) {
        metaRows.push([t("bim.spec.field.product"), item.metadata.product.trim()]);
      }
      if (item.metadata.fireRating?.trim()) {
        metaRows.push([t("bim.spec.field.fireRating"), item.metadata.fireRating.trim()]);
      }
      if (item.metadata.finish?.trim()) {
        metaRows.push([t("bim.spec.field.finish"), item.metadata.finish.trim()]);
      }
      if (item.metadata.submittals?.length) {
        metaRows.push([t("bim.spec.field.submittals"), item.metadata.submittals.join("; ")]);
      }
      for (const [k, v] of metaRows) {
        drawParagraph(`${k}: ${v}`, 9.5, false);
      }
      if (metaRows.length) y -= 8;

      if (item.mode === "threePart" && item.parts) {
        const blocks: [string, string][] = [
          [t("bim.spec.pdf.part1"), item.parts.general],
          [t("bim.spec.pdf.part2"), item.parts.products],
          [t("bim.spec.pdf.part3"), item.parts.execution],
        ];
        for (const [heading, body] of blocks) {
          if (!body.trim()) continue;
          ensureSpace(26);
          drawParagraph(heading, 10.5, true);
          y -= 2;
          drawParagraph(body, 9.5, false, 8);
          y -= 8;
        }
      } else if (item.outlineNotes?.trim()) {
        drawParagraph(item.outlineNotes.trim(), 10, false);
      }
    }

    // 4. Populate TOC pages using tocEntriesInput
    let tocIdx = 0;
    let tocY = PAGE_H - MARGIN - 18;
    const drawTocHeader = (p: (typeof tocPages)[number]) => {
      p.drawText(winAnsiSafe(t("bim.spec.pdf.tocHeading")), {
        x: MARGIN,
        y: PAGE_H - MARGIN - 18,
        size: 14,
        font: fontBold,
        color: ink,
      });
      p.drawLine({
        start: { x: MARGIN, y: PAGE_H - MARGIN - 26 },
        end: { x: PAGE_W - MARGIN, y: PAGE_H - MARGIN - 26 },
        thickness: 0.75,
        color: rule,
      });
      tocY = PAGE_H - MARGIN - 46;
    };
    drawTocHeader(tocPages[0]!);

    let lastDiv = "";
    for (const entry of tocEntriesInput) {
      if (entry.division !== lastDiv) {
        if (tocY < MARGIN + 48 && tocIdx + 1 < tocPages.length) {
          tocIdx++;
          drawTocHeader(tocPages[tocIdx]!);
        }
        lastDiv = entry.division;
        tocY -= 4;
        tocPages[tocIdx]!.drawText(
          winAnsiSafe(entry.division + " - " + divisionTitle(entry.division)),
          { x: MARGIN, y: tocY, size: 9.5, font: fontBold, color: accent },
        );
        tocY -= 14;
      }
      if (tocY < MARGIN + 30 && tocIdx + 1 < tocPages.length) {
        tocIdx++;
        drawTocHeader(tocPages[tocIdx]!);
      }
      const p = tocPages[tocIdx]!;
      p.drawText(winAnsiSafe(`${entry.code}   ${entry.title}`), {
        x: MARGIN + 8,
        y: tocY,
        size: 9.5,
        font: fontReg,
        color: ink,
      });
      const pgStr = String(entry.startPage);
      const pw = measure(pgStr, 9.5);
      p.drawText(pgStr, { x: PAGE_W - MARGIN - pw, y: tocY, size: 9.5, font: fontReg, color: muted });
      tocY -= 13;
    }

    const neededTocPages = tocIdx + 1;

    // 5. Running headers/footers on pages 2..N
    const allPages = pdf.getPages();
    const totalPages = allPages.length;
    const headerProj = winAnsiSafe(doc.project.number.trim() || doc.project.name.trim() || "AMSPEC");
    for (let i = 1; i < allPages.length; i++) {
      const p = allPages[i]!;
      const sectionTag = winAnsiSafe(pageFooterCodes[i] || "");
      p.drawText(headerProj, { x: MARGIN, y: PAGE_H - 34, size: 8, font: fontReg, color: muted });
      if (sectionTag) {
        const sw = fontBold.widthOfTextAtSize(sectionTag, 8);
        p.drawText(sectionTag, {
          x: PAGE_W - MARGIN - sw,
          y: PAGE_H - 34,
          size: 8,
          font: fontBold,
          color: muted,
        });
      }
      const pageLabel = winAnsiSafe(
        t("bim.spec.pdf.pageOf", { page: String(i + 1), total: String(totalPages) }),
      );
      const lw = measure(pageLabel, 8);
      p.drawText(pageLabel, { x: PAGE_W - MARGIN - lw, y: 28, size: 8, font: fontReg, color: muted });
    }

    return { bytes: await pdf.save(), measuredToc, neededTocPages };
  };

  // First pass measures exact TOC pagination & section start pages; second pass fills final page numbers.
  const first = await renderWithToc(Math.max(1, Math.ceil((items.length + 12) / 36)), []);
  const second = await renderWithToc(first.neededTocPages, first.measuredToc);
  // If adding TOC entries shifts pages by 1, re-run with exact measured offsets once.
  const third = await renderWithToc(second.neededTocPages, second.measuredToc);
  return third.bytes;
}

export type { SpecItem };
