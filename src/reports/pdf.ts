/**
 * Deterministic A4 portrait PDF for the official Kpogede report sheet.
 *
 * Uses the PDF standard fonts (no embedded font files) and uncompressed RGB
 * image streams. The same snapshot and images always produce identical bytes,
 * so the issued artifact checksum is stable and can be verified on retrieval.
 */
import {
  PERFORMANCE_BANDS,
  type ReportSheetData,
  type ReportSubjectRow,
} from '../domain/reportSheet';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 54;
const MARGIN_TOP = 24;
const MARGIN_BOTTOM = 30;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

const COL_WIDTHS = [108, 53, 49, 49, 42, 62, CONTENT_WIDTH - 363];

type FontKey = 'regular' | 'bold' | 'italic' | 'boldItalic';

const FONT_NAMES: Record<FontKey, string> = {
  regular: 'Helvetica',
  bold: 'Helvetica-Bold',
  italic: 'Times-Italic',
  boldItalic: 'Times-BoldItalic',
};

// Standard Helvetica metrics (1/1000 em) for deterministic wrapping/centering.
const HELVETICA: Record<number, number> = {
  32: 278,
  33: 278,
  34: 355,
  35: 556,
  36: 556,
  37: 889,
  38: 667,
  39: 191,
  40: 333,
  41: 333,
  42: 389,
  43: 584,
  44: 278,
  45: 333,
  46: 278,
  47: 278,
  58: 278,
  59: 278,
  60: 584,
  61: 584,
  62: 584,
  63: 556,
  64: 1015,
  65: 667,
  66: 667,
  67: 722,
  68: 722,
  69: 667,
  70: 611,
  71: 778,
  72: 722,
  73: 278,
  74: 500,
  75: 667,
  76: 556,
  77: 833,
  78: 722,
  79: 778,
  80: 667,
  81: 778,
  82: 722,
  83: 667,
  84: 611,
  85: 722,
  86: 667,
  87: 944,
  88: 667,
  89: 667,
  90: 611,
  91: 278,
  92: 278,
  93: 278,
  94: 469,
  95: 556,
  96: 333,
  97: 556,
  98: 556,
  99: 500,
  100: 556,
  101: 556,
  102: 278,
  103: 556,
  104: 556,
  105: 222,
  106: 222,
  107: 500,
  108: 222,
  109: 833,
  110: 556,
  111: 556,
  112: 556,
  113: 556,
  114: 333,
  115: 500,
  116: 278,
  117: 556,
  118: 500,
  119: 722,
  120: 500,
  121: 500,
  122: 500,
  123: 334,
  124: 260,
  125: 334,
  126: 584,
};
const HELVETICA_BOLD: Record<number, number> = {
  32: 278,
  33: 333,
  34: 474,
  35: 556,
  36: 556,
  37: 889,
  38: 722,
  39: 238,
  40: 333,
  41: 333,
  42: 389,
  43: 584,
  44: 278,
  45: 333,
  46: 278,
  47: 278,
  58: 333,
  59: 333,
  60: 584,
  61: 584,
  62: 584,
  63: 611,
  64: 975,
  65: 722,
  66: 722,
  67: 722,
  68: 722,
  69: 667,
  70: 611,
  71: 778,
  72: 722,
  73: 278,
  74: 556,
  75: 722,
  76: 611,
  77: 833,
  78: 722,
  79: 778,
  80: 667,
  81: 778,
  82: 722,
  83: 667,
  84: 611,
  85: 722,
  86: 667,
  87: 944,
  88: 667,
  89: 667,
  90: 611,
  91: 333,
  92: 278,
  93: 333,
  94: 584,
  95: 556,
  96: 333,
  97: 556,
  98: 611,
  99: 556,
  100: 611,
  101: 556,
  102: 333,
  103: 611,
  104: 611,
  105: 278,
  106: 278,
  107: 556,
  108: 278,
  109: 889,
  110: 611,
  111: 611,
  112: 611,
  113: 611,
  114: 389,
  115: 556,
  116: 333,
  117: 611,
  118: 556,
  119: 778,
  120: 556,
  121: 556,
  122: 500,
  123: 389,
  124: 280,
  125: 389,
  126: 584,
};
const TIMES_ITALIC: Record<number, number> = {
  32: 250,
  33: 333,
  34: 420,
  35: 500,
  36: 500,
  37: 833,
  38: 778,
  39: 333,
  40: 333,
  41: 333,
  42: 500,
  43: 675,
  44: 250,
  45: 333,
  46: 250,
  47: 278,
  58: 333,
  59: 333,
  60: 675,
  61: 675,
  62: 675,
  63: 500,
  64: 920,
  65: 611,
  66: 611,
  67: 667,
  68: 722,
  69: 611,
  70: 611,
  71: 722,
  72: 722,
  73: 333,
  74: 444,
  75: 667,
  76: 556,
  77: 833,
  78: 667,
  79: 722,
  80: 611,
  81: 722,
  82: 611,
  83: 500,
  84: 556,
  85: 722,
  86: 611,
  87: 833,
  88: 611,
  89: 556,
  90: 556,
  91: 389,
  92: 278,
  93: 389,
  94: 422,
  95: 500,
  96: 333,
  97: 500,
  98: 500,
  99: 444,
  100: 500,
  101: 500,
  102: 278,
  103: 500,
  104: 500,
  105: 278,
  106: 278,
  107: 444,
  108: 278,
  109: 722,
  110: 500,
  111: 500,
  112: 500,
  113: 500,
  114: 389,
  115: 389,
  116: 278,
  117: 500,
  118: 444,
  119: 667,
  120: 444,
  121: 444,
  122: 389,
  123: 400,
  124: 275,
  125: 400,
  126: 541,
};
const METRICS: Record<FontKey, Record<number, number>> = {
  regular: HELVETICA,
  bold: HELVETICA_BOLD,
  italic: TIMES_ITALIC,
  boldItalic: HELVETICA_BOLD,
};

function charWidth(font: FontKey, code: number): number {
  if (code >= 48 && code <= 57) return 556;
  return METRICS[font][code] ?? 556;
}

export function measureText(text: string, font: FontKey, size: number): number {
  let width = 0;
  for (const char of text) width += charWidth(font, char.charCodeAt(0));
  return (width / 1000) * size;
}

function sanitizePdfText(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
}

function pdfString(text: string): string {
  return `(${sanitizePdfText(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`;
}

export function wrapText(text: string, font: FontKey, size: number, maxWidth: number): string[] {
  const clean = sanitizePdfText(text).trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureText(candidate, font, size) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  // Break an over-long single token so no text can clip outside its cell.
  const result: string[] = [];
  for (const line of lines) {
    if (measureText(line, font, size) <= maxWidth) {
      result.push(line);
      continue;
    }
    let piece = '';
    for (const char of line) {
      if (measureText(piece + char, font, size) > maxWidth && piece) {
        result.push(piece);
        piece = char;
      } else {
        piece += char;
      }
    }
    if (piece) result.push(piece);
  }
  return result.length ? result : [''];
}

function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export interface PdfRgbImage {
  width: number;
  height: number;
  /** Tightly packed RGB bytes, row-major from the top row. */
  rgb: Uint8Array;
}

interface PdfImageRef {
  name: string;
  id: number;
  width: number;
  height: number;
}

interface TextOptions {
  font?: FontKey;
  size?: number;
  color?: number;
}

class PdfBuilder {
  private objects: (Uint8Array | null)[] = [];
  private fontIds: Record<FontKey, number> = {
    regular: 0,
    bold: 0,
    italic: 0,
    boldItalic: 0,
  };
  private images: PdfImageRef[] = [];
  private pages: { contentId: number }[] = [];
  private pageBuffer = '';
  private pageTop = MARGIN_TOP;

  constructor() {
    this.objects.push(null); // 1 catalog
    this.objects.push(null); // 2 pages
    for (const key of Object.keys(FONT_NAMES) as FontKey[]) {
      this.fontIds[key] = this.addObject(
        latin1Bytes(
          `<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_NAMES[key]} /Encoding /WinAnsiEncoding >>`,
        ),
      );
    }
    this.startPage();
  }

  private addObject(bytes: Uint8Array): number {
    this.objects.push(bytes);
    return this.objects.length;
  }

  private setObject(id: number, bytes: Uint8Array): void {
    this.objects[id - 1] = bytes;
  }

  addImage(image: PdfRgbImage): string {
    const name = `Im${this.images.length + 1}`;
    const header = latin1Bytes(
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${image.rgb.length} >>\nstream\n`,
    );
    const footer = latin1Bytes('\nendstream');
    const id = this.addObject(concatBytes([header, image.rgb, footer]));
    this.images.push({ name, id, width: image.width, height: image.height });
    return name;
  }

  startPage(): void {
    this.pageBuffer = '';
    this.pageTop = MARGIN_TOP;
  }

  get top(): number {
    return this.pageTop;
  }

  set top(value: number) {
    this.pageTop = value;
  }

  get remaining(): number {
    return A4_HEIGHT - MARGIN_BOTTOM - this.pageTop;
  }

  private y(top: number): number {
    return A4_HEIGHT - top;
  }

  textWidth(text: string, font: FontKey, size: number): number {
    return measureText(text, font, size);
  }

  drawText(text: string, x: number, topBaseline: number, options: TextOptions = {}): void {
    const font = options.font ?? 'regular';
    const size = options.size ?? 8;
    this.pageBuffer += `BT /${this.fontIdName(font)} ${size} Tf ${options.color ?? 0} g 1 0 0 1 ${x.toFixed(2)} ${this.y(topBaseline).toFixed(2)} Tm ${pdfString(text)} Tj ET\n`;
  }

  drawCenteredText(
    text: string,
    centerX: number,
    topBaseline: number,
    options: TextOptions = {},
  ): void {
    const width = this.textWidth(text, options.font ?? 'regular', options.size ?? 8);
    this.drawText(text, centerX - width / 2, topBaseline, options);
  }

  private fontIdName(font: FontKey): string {
    return `F${Object.keys(FONT_NAMES).indexOf(font) + 1}`;
  }

  line(x1: number, top1: number, x2: number, top2: number, width = 0.6): void {
    this.pageBuffer += `${width} w 0 0 0 RG ${x1.toFixed(2)} ${this.y(top1).toFixed(2)} m ${x2.toFixed(2)} ${this.y(top2).toFixed(2)} l S\n`;
  }

  rect(x: number, top: number, width: number, height: number, lineWidth = 0.6): void {
    this.pageBuffer += `${lineWidth} w 0 0 0 RG ${x.toFixed(2)} ${this.y(top + height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re S\n`;
  }

  fillRect(x: number, top: number, width: number, height: number, gray = 0.92): void {
    this.pageBuffer += `${gray} g ${x.toFixed(2)} ${this.y(top + height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f 0 g\n`;
  }

  drawImage(imageName: string, x: number, top: number, width: number, height: number): void {
    this.pageBuffer += `q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${this.y(top + height).toFixed(2)} cm /${imageName} Do Q\n`;
  }

  finishPage(): void {
    const contentId = this.addObject(
      latin1Bytes(`<< /Length ${this.pageBuffer.length} >>\nstream\n${this.pageBuffer}\nendstream`),
    );
    this.pages.push({ contentId });
  }

  newPage(): void {
    this.finishPage();
    this.startPage();
  }

  toBytes(): Uint8Array {
    this.finishPage();
    const pageIds: number[] = [];
    for (const page of this.pages) {
      const resources = [
        ...Object.keys(FONT_NAMES).map(
          (key, index) => `/F${index + 1} ${this.fontIds[key as FontKey]} 0 R`,
        ),
        ...this.images.map((image) => `/${image.name} ${image.id} 0 R`),
      ].join(' ');
      const pageId = this.addObject(
        latin1Bytes(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH} ${A4_HEIGHT}] ` +
            `/Resources << /Font << ${Object.keys(FONT_NAMES)
              .map((key, index) => `/F${index + 1} ${this.fontIds[key as FontKey]} 0 R`)
              .join(' ')} >> /XObject << ${this.images
              .map((image) => `/${image.name} ${image.id} 0 R`)
              .join(' ')} >> >> /Contents ${page.contentId} 0 R >>`,
        ),
      );
      void resources;
      pageIds.push(pageId);
    }
    this.setObject(1, latin1Bytes('<< /Type /Catalog /Pages 2 0 R >>'));
    this.setObject(
      2,
      latin1Bytes(
        `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
      ),
    );
    const parts: Uint8Array[] = [latin1Bytes('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')];
    const offsets: number[] = [0];
    let offset = parts[0]!.length;
    this.objects.forEach((bytes, index) => {
      if (!bytes) throw new Error(`PDF object ${index + 1} was not written.`);
      offsets.push(offset);
      const prefix = latin1Bytes(`${index + 1} 0 obj\n`);
      const suffix = latin1Bytes('\nendobj\n');
      parts.push(prefix, bytes, suffix);
      offset += prefix.length + bytes.length + suffix.length;
    });
    const xrefOffset = offset;
    let xref = `xref\n0 ${this.objects.length + 1}\n`;
    xref += '0000000000 65535 f \n';
    for (let index = 1; index < offsets.length; index += 1) {
      xref += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${this.objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    parts.push(latin1Bytes(xref));
    return concatBytes(parts);
  }
}

function formatScore(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

interface TableLayout {
  headerHeight: number;
  rowHeights: number[];
}

const TABLE_HEADERS = [
  'SUBJECTS',
  'EXAMS SCORE (50%)',
  'CLASS & HOME WORK SCORE (50%)',
  'TOTAL SCORE (100%)',
  'GRADE',
  'POSITION IN THE SUBJECT',
  'REMARKS',
] as const;

function headerHeightFor(lineHeight: number): number {
  let headerLines = 1;
  TABLE_HEADERS.forEach((header, index) => {
    const lines = wrapText(header, 'bold', 7, COL_WIDTHS[index]! - 6);
    headerLines = Math.max(headerLines, lines.length);
  });
  return Math.max(42, headerLines * lineHeight + 8);
}

function computeTableLayout(
  subjects: ReportSubjectRow[],
  totalLabel: string,
  totalRemark: string | null,
): TableLayout {
  const headerHeight = headerHeightFor(8.4);
  const rowHeights = subjects.map((row) => {
    const subjectLines = wrapText(row.name, 'regular', 7.6, COL_WIDTHS[0]! - 6).length;
    const remarkLines = wrapText(row.remark ?? '', 'regular', 7, COL_WIDTHS[6]! - 6).length;
    return Math.max(15, Math.max(subjectLines, remarkLines) * 9 + 5);
  });
  const totalRemarkLines = wrapText(totalRemark ?? '', 'bold', 7, COL_WIDTHS[6]! - 6).length;
  rowHeights.push(Math.max(15, Math.max(1, totalRemarkLines) * 9 + 5));
  void totalLabel;
  return { headerHeight, rowHeights };
}

function calculateRubricHeight(): number {
  const widths = [34, 48, 84, CONTENT_WIDTH - 166];
  let height = 15;
  for (const band of PERFORMANCE_BANDS) {
    const lines = Math.max(
      wrapText(`${band.grade}`, 'regular', 7, widths[0]! - 6).length,
      wrapText(band.mark, 'regular', 7, widths[1]! - 6).length,
      wrapText(band.meaning, 'bold', 7, widths[2]! - 6).length,
      wrapText(band.description, 'regular', 7, widths[3]! - 6).length,
    );
    height += Math.max(13, lines * 8.5 + 5);
  }
  return height;
}

function drawRubric(pdf: PdfBuilder): void {
  const widths = [34, 48, 84, CONTENT_WIDTH - 166];
  const headers = ['GRADE', 'MARK', 'MEANING', 'DESCRIPTION'];
  const top = pdf.top;
  const headerHeight = 14;
  let x = MARGIN_X;
  pdf.rect(MARGIN_X, top, CONTENT_WIDTH, headerHeight, 0.7);
  headers.forEach((header, index) => {
    pdf.drawText(header, x + 3, top + 9.5, { font: 'bold', size: 7 });
    if (index > 0) pdf.line(x, top, x, top + headerHeight, 0.5);
    x += widths[index]!;
  });
  let cursor = top + headerHeight;
  for (const band of PERFORMANCE_BANDS) {
    const cells = [String(band.grade), band.mark, band.meaning, band.description];
    const cellLines = cells.map((cell, index) =>
      wrapText(cell, index === 2 ? 'bold' : 'regular', 7, widths[index]! - 6),
    );
    const lines = Math.max(...cellLines.map((row) => row.length));
    const rowHeight = Math.max(13, lines * 8.5 + 5);
    pdf.rect(MARGIN_X, cursor, CONTENT_WIDTH, rowHeight, 0.5);
    let cellX = MARGIN_X;
    cells.forEach((_cell, index) => {
      cellLines[index]!.forEach((line, lineIndex) => {
        pdf.drawText(line, cellX + 3, cursor + 9.5 + lineIndex * 8.5, {
          font: index === 2 ? 'bold' : 'regular',
          size: 7,
        });
      });
      if (index > 0) pdf.line(cellX, cursor, cellX, cursor + rowHeight, 0.4);
      cellX += widths[index]!;
    });
    cursor += rowHeight;
  }
}

interface RenderImages {
  badge: PdfRgbImage | null;
  signature: PdfRgbImage | null;
}

function startNewPage(pdf: PdfBuilder, images: RenderImages): void {
  pdf.newPage();
  pdf.top = MARGIN_TOP;
  void images;
}

export function renderReportPdf(data: ReportSheetData, images: RenderImages): Uint8Array {
  const pdf = new PdfBuilder();
  const badgeName = images.badge ? pdf.addImage(images.badge) : null;
  const signatureName = images.signature ? pdf.addImage(images.signature) : null;

  // Header: badge top-left beside the school heading, as in the source form.
  const badgeWidth = 55.84; // 19.7 mm
  const badgeHeight = 51.87; // 18.3 mm
  if (badgeName) {
    pdf.drawImage(badgeName, MARGIN_X + 2, MARGIN_TOP, badgeWidth, badgeHeight);
  }
  const headingLeft = badgeName ? MARGIN_X + 2 + badgeWidth + 6 : MARGIN_X;
  const headingWidth = MARGIN_X + CONTENT_WIDTH - headingLeft;
  const headingCenter = headingLeft + headingWidth / 2;
  let cursor = MARGIN_TOP + 4;
  const schoolLines = [`${data.school.name}. ${data.school.address}`, data.school.location];
  const schoolFontSize = 9.6;
  for (const paragraph of schoolLines) {
    for (const line of wrapText(paragraph, 'italic', schoolFontSize, headingWidth)) {
      pdf.drawCenteredText(line, headingCenter, cursor + schoolFontSize, {
        font: 'italic',
        size: schoolFontSize,
      });
      cursor += schoolFontSize + 3.5;
    }
  }
  cursor += 1;
  const levelLines = wrapText(data.level, 'bold', 10.5, headingWidth);
  for (const line of levelLines) {
    pdf.drawCenteredText(line, headingCenter, cursor + 11, {
      font: 'bold',
      size: 10.5,
    });
    const levelWidth = pdf.textWidth(line, 'bold', 10.5);
    pdf.line(
      headingCenter - levelWidth / 2,
      cursor + 12.5,
      headingCenter + levelWidth / 2,
      cursor + 12.5,
      0.7,
    );
    cursor += 14;
  }
  cursor = Math.max(cursor, MARGIN_TOP + (badgeName ? badgeHeight : 0)) + 4;

  // Learner identity. Long names wrap instead of running into the class or
  // past the page margin.
  const identityFont = 8.6;
  const nameText = `NAME: ${data.learner.fullName}`;
  const classText = `CLASS: ${data.className}`;
  const classNameMax = CONTENT_WIDTH * 0.34;
  const classLines = wrapText(classText, 'regular', identityFont, classNameMax);
  const classWidth = Math.max(
    ...classLines.map((line) => pdf.textWidth(line, 'regular', identityFont)),
  );
  const nameLines = wrapText(nameText, 'regular', identityFont, CONTENT_WIDTH - classWidth - 10);
  const identityRendered = Math.max(nameLines.length, classLines.length, 1);
  nameLines.forEach((line, index) => {
    pdf.drawText(line, MARGIN_X, cursor + 9 + index * 11, { size: identityFont });
  });
  classLines.forEach((line, index) => {
    pdf.drawText(line, MARGIN_X + CONTENT_WIDTH - classWidth, cursor + 9 + index * 11, {
      size: identityFont,
    });
  });
  cursor += identityRendered * 11 + 4;
  const termLabel = data.term?.sequence ? String(data.term.sequence) : (data.term?.name ?? '');
  const termText = `TERM ${termLabel} OF ${data.academicYear} ACADEMIC YEAR.`;
  const nextText = `NEXT TERM BEGINS: ${data.nextTermBegins || '..............................'}`;
  const rollText = `NUMBER ON ROLL: ${data.numberOnRoll}`;
  const termLine = `${termText}  ${nextText}  ${rollText}`;
  let termLines = wrapText(termLine, 'regular', 8.2, CONTENT_WIDTH);
  if (termLines.length === 1) {
    pdf.drawText(termLine, MARGIN_X, cursor + 9, { size: 8.2 });
    cursor += 15;
  } else {
    termLines = wrapText(`${termText}  ${nextText}`, 'regular', 8.2, CONTENT_WIDTH);
    for (const line of termLines) {
      pdf.drawText(line, MARGIN_X, cursor + 9, { size: 8.2 });
      cursor += 11.5;
    }
    pdf.drawText(rollText, MARGIN_X, cursor + 9, { size: 8.2 });
    cursor += 15;
  }
  cursor += 2;

  const pageBottom = A4_HEIGHT - MARGIN_BOTTOM;
  // Subject table. At least one row must fit with its header on a page.
  let tableTop = cursor;
  const tableRows: ReportSubjectRow[] = data.subjects;
  const totalLabel = 'TOTAL';
  const totalRemark = data.totals.remark ?? null;
  const layout = computeTableLayout(tableRows, totalLabel, totalRemark);
  const minimumTableStart = MARGIN_TOP + 80;
  if (pageBottom - cursor < layout.headerHeight + (layout.rowHeights[0] ?? 15)) {
    startNewPage(pdf, images);
    tableTop = MARGIN_TOP;
  }
  const drawTableHeader = (top: number): number => {
    let x = MARGIN_X;
    const headerHeight = headerHeightFor(8.4);
    pdf.rect(MARGIN_X, top, CONTENT_WIDTH, headerHeight, 0.7);
    TABLE_HEADERS.forEach((header, index) => {
      const lines = wrapText(header, 'bold', 7, COL_WIDTHS[index]! - 6);
      const startY = top + (headerHeight - lines.length * 8.4) / 2 + 7;
      lines.forEach((line, lineIndex) => {
        pdf.drawText(line, x + 3, startY + lineIndex * 8.4, { font: 'bold', size: 7 });
      });
      if (index > 0) {
        pdf.line(x, top, x, top + headerHeight, 0.5);
      }
      x += COL_WIDTHS[index]!;
    });
    return top + headerHeight;
  };
  let yCursor = drawTableHeader(tableTop);
  const drawRow = (
    cells: string[],
    height: number,
    options: { bold?: boolean; remarkIndex?: number } = {},
  ) => {
    let x = MARGIN_X;
    pdf.rect(MARGIN_X, yCursor, CONTENT_WIDTH, height, 0.5);
    cells.forEach((cell, index) => {
      const font: FontKey = options.bold ? 'bold' : 'regular';
      const lines =
        index === 6
          ? wrapText(cell, font, 7, COL_WIDTHS[index]! - 6)
          : index === 0
            ? wrapText(cell, font, 7.6, COL_WIDTHS[index]! - 6)
            : wrapText(cell, font, 8, COL_WIDTHS[index]! - 6);
      const lineHeight = index === 6 ? 9 : 9.5;
      const startY = yCursor + (height - lines.length * lineHeight) / 2 + 8;
      lines.forEach((line, lineIndex) => {
        if (index === 0 || index === 6) {
          pdf.drawText(line, x + 3, startY + lineIndex * lineHeight, {
            font,
            size: index === 6 ? 7 : 7.6,
          });
        } else {
          const width = pdf.textWidth(line, font, 8);
          pdf.drawText(
            line,
            x + (COL_WIDTHS[index]! - width) / 2,
            startY + lineIndex * lineHeight,
            {
              font,
              size: 8,
            },
          );
        }
      });
      if (index > 0) pdf.line(x, yCursor, x, yCursor + height, 0.4);
      x += COL_WIDTHS[index]!;
    });
    yCursor += height;
  };
  tableRows.forEach((row, index) => {
    const height = layout.rowHeights[index] ?? 15;
    if (pageBottom - yCursor < height + 20 && yCursor > tableTop + layout.headerHeight) {
      startNewPage(pdf, images);
      yCursor = drawTableHeader(MARGIN_TOP);
    }
    drawRow(
      [
        row.name,
        formatScore(row.exam),
        formatScore(row.classHomework),
        formatScore(row.total),
        row.grade === null ? '' : String(row.grade),
        row.position === null ? '' : String(row.position),
        row.remark ?? '',
      ],
      height,
    );
  });
  const totalHeight = layout.rowHeights[tableRows.length] ?? 15;
  if (pageBottom - yCursor < totalHeight + 20) {
    startNewPage(pdf, images);
    yCursor = drawTableHeader(MARGIN_TOP);
  }
  drawRow(
    [
      totalLabel,
      '',
      '',
      formatScore(data.totals.total),
      data.totals.grade === null ? '' : String(data.totals.grade),
      '',
      totalRemark ?? '',
    ],
    totalHeight,
    { bold: true },
  );
  void minimumTableStart;
  cursor = yCursor + 16;

  // Manual report fields, flowing with wrapped text and dotted extension.
  const manualFont = 8.6;
  const drawManualParagraph = (label: string, value: string) => {
    const full = `${label} ${value || '............................................................'}`;
    const lines = wrapText(full, 'regular', manualFont, CONTENT_WIDTH);
    for (const line of lines) {
      if (pageBottom - cursor < 20) {
        startNewPage(pdf, images);
        cursor = MARGIN_TOP;
      }
      pdf.drawText(line, MARGIN_X, cursor + 9, { size: manualFont });
      cursor += 13;
    }
    cursor += 3;
  };
  const attendanceLine = `ATTENDANCE: ${data.manual.attendance || '............'}    OUT OF: ${data.manual.outOf || '............'}    PROMOTED TO: ${data.manual.promotedTo || '............................'}`;
  for (const line of wrapText(attendanceLine, 'regular', manualFont, CONTENT_WIDTH)) {
    if (pageBottom - cursor < 20) {
      startNewPage(pdf, images);
      cursor = MARGIN_TOP;
    }
    pdf.drawText(line, MARGIN_X, cursor + 9, { size: manualFont });
    cursor += 13;
  }
  cursor += 3;
  drawManualParagraph('ATTITUDE/CONDUCT:', data.manual.attitudeConduct);
  drawManualParagraph('INTEREST:', data.manual.interest);
  drawManualParagraph("CLASS TEACHER'S REMARKS:", data.manual.classTeacherRemarks);

  // Signature line, with the frozen signature image.
  if (pageBottom - cursor < 66) {
    startNewPage(pdf, images);
    cursor = MARGIN_TOP;
  }
  const signatureLabel = "HEAD TEACHER'S SIGNATURE:";
  pdf.drawText(signatureLabel, MARGIN_X, cursor + 12, { font: 'bold', size: 8.6 });
  const labelWidth = pdf.textWidth(signatureLabel, 'bold', 8.6);
  const lineStart = MARGIN_X + labelWidth + 8;
  const lineEnd = MARGIN_X + CONTENT_WIDTH;
  if (signatureName && images.signature) {
    const maxWidth = 125;
    const maxHeight = 38;
    const scale = Math.min(maxWidth / images.signature.width, maxHeight / images.signature.height);
    const drawWidth = Math.max(30, images.signature.width * scale);
    const drawHeight = Math.max(12, images.signature.height * scale);
    const imageTop = cursor + 12 - drawHeight;
    pdf.drawImage(signatureName, lineStart, imageTop, drawWidth, drawHeight);
  } else {
    pdf.drawText('No signature configured', lineStart, cursor + 12, {
      font: 'italic',
      size: 8,
    });
  }
  pdf.line(lineStart, cursor + 14, lineEnd, cursor + 14, 0.5);
  cursor += 26;

  // Rubric. Start a new A4 page if it cannot fit without clipping.
  const rubricHeight = calculateRubricHeight();
  if (pageBottom - cursor < rubricHeight + 4) {
    startNewPage(pdf, images);
    cursor = MARGIN_TOP;
  }
  pdf.top = cursor;
  drawRubric(pdf);
  return pdf.toBytes();
}

/** Decode a PNG data URL to RGB on white, bounded in size for deterministic output. */
export async function decodePngOnWhite(
  dataUrl: string,
  maxWidth: number,
  maxHeight: number,
): Promise<PdfRgbImage | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  try {
    const image = new Image();
    image.decoding = 'sync';
    image.src = dataUrl;
    await new Promise<void>((resolve, reject) => {
      if (image.complete && image.naturalWidth) {
        resolve();
        return;
      }
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Image decode failed.'));
    });
    const scale = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const rgb = new Uint8Array(width * height * 3);
    for (let pixel = 0, out = 0; pixel < pixels.length; pixel += 4, out += 3) {
      rgb[out] = pixels[pixel]!;
      rgb[out + 1] = pixels[pixel + 1]!;
      rgb[out + 2] = pixels[pixel + 2]!;
    }
    return { width, height, rgb };
  } catch {
    return null;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export interface GeneratedReportPdf {
  bytes: Uint8Array;
  base64: string;
  checksum: string;
}

export async function generateReportPdf(
  data: ReportSheetData,
  options: {
    resolveImage?: (dataUrl: string) => Promise<PdfRgbImage | null>;
    badgeDataUrl?: string | null;
  } = {},
): Promise<GeneratedReportPdf> {
  const resolver = options.resolveImage ?? ((url: string) => decodePngOnWhite(url, 600, 260));
  let badgeDataUrl = options.badgeDataUrl ?? null;
  if (badgeDataUrl === null) {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}badge-transparent.png`);
      if (response.ok) {
        const blob = await response.blob();
        badgeDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Badge read failed.'));
          reader.readAsDataURL(blob);
        });
      }
    } catch {
      badgeDataUrl = null;
    }
  }
  const badge = badgeDataUrl ? await resolver(badgeDataUrl) : null;
  const signature = data.signature ? await resolver(data.signature) : null;
  const bytes = renderReportPdf(data, { badge, signature });
  const checksum = await sha256Hex(bytes);
  return { bytes, base64: bytesToBase64(bytes), checksum };
}
