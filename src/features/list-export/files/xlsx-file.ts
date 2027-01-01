import { zipSync, type Zippable } from "fflate";
import { normalizeDecimal } from "@/shared/lib/numbers";
import type { Cell } from "./export-cells";
import { shownMoment } from "./shown-moment";
import { xlsxSheetName, xlsxText } from "./xlsx-text";

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const RELATIONS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CONTENT = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const STYLE = { plain: 0, header: 1, amount: 2, day: 3, moment: 4 } as const;

const FIXED_PARTS = {
  "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CONTENT}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CONTENT}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${CONTENT}.styles+xml"/></Types>`,
  "_rels/.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
  "xl/styles.xml": `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/><numFmt numFmtId="166" formatCode="yyyy-mm-dd hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_BEFORE_1970 = 25_569;
const FIRST_DAY_COUNTED_RIGHT = 61;
const MAX_NUMBER_DIGITS = 15;

const NARROWEST_COLUMN = 10;
const WIDEST_COLUMN = 60;
const SPACE_IN_A_COLUMN = 2;
const ROWS_FOR_THE_WIDTH = 100;

function columnName(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26
    ? letter
    : `${columnName(Math.floor(index / 26) - 1)}${letter}`;
}

function textCell(place: string, text: string, style: number): string {
  return `<c r="${place}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xlsxText(text)}</t></is></c>`;
}

function numberCell(place: string, value: string, style: number): string {
  const number = normalizeDecimal(value);
  const digits = number.replace(/[-.]/g, "").replace(/^0+/, "").length;
  return digits > MAX_NUMBER_DIGITS
    ? textCell(place, value, STYLE.plain)
    : `<c r="${place}" s="${style}"><v>${number}</v></c>`;
}

function dateCell(
  place: string,
  moment: string,
  shown: string,
  style: number,
): string {
  const days = Date.parse(moment) / DAY_MS + DAYS_BEFORE_1970;
  // WHY: Excel counts a 29 February 1900 that never was, so earlier days would show one day off.
  return days < FIRST_DAY_COUNTED_RIGHT
    ? textCell(place, shown, STYLE.plain)
    : `<c r="${place}" s="${style}"><v>${days}</v></c>`;
}

function cellXml(cell: NonNullable<Cell>, place: string): string {
  switch (cell.type) {
    case "text":
      return textCell(place, cell.value, STYLE.plain);
    case "number":
      return numberCell(place, cell.value, STYLE.plain);
    case "amount":
      return numberCell(place, cell.value, STYLE.amount);
    case "day":
      return dateCell(place, `${cell.value}T00:00:00Z`, cell.value, STYLE.day);
    case "moment":
      return dateCell(
        place,
        `${cell.value}Z`,
        shownMoment(cell.value),
        STYLE.moment,
      );
  }
}

function columnWidth(
  header: string,
  index: number,
  rows: readonly Cell[][],
): number {
  const lengths = rows.map((row) => row[index]?.value.length ?? 0);
  const longest = Math.max(header.length, ...lengths);
  return Math.min(
    Math.max(longest + SPACE_IN_A_COLUMN, NARROWEST_COLUMN),
    WIDEST_COLUMN,
  );
}

function sheetXml(headers: readonly string[], rows: readonly Cell[][]): string {
  const names = headers.map((_, index) => columnName(index));
  const firstRows = rows.slice(0, ROWS_FOR_THE_WIDTH);
  const columns = headers.map((header, index) => {
    const width = columnWidth(header, index, firstRows);
    return `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`;
  });
  const headerCells = headers.map((header, index) =>
    textCell(`${names[index]}1`, header, STYLE.header),
  );
  const lines = rows.map((row, index) => {
    const line = index + 2;
    const cells = row.flatMap((cell, column) =>
      cell === null ? [] : [cellXml(cell, `${names[column]}${line}`)],
    );
    return `<row r="${line}">${cells.join("")}</row>`;
  });

  return `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.join("")}</cols><sheetData><row r="1">${headerCells.join("")}</row>${lines.join("")}</sheetData></worksheet>`;
}

function workbookXml(sheetName: string): string {
  return `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets><sheet name="${xlsxSheetName(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
}

function zipped(parts: Record<string, string>): Uint8Array {
  const encoder = new TextEncoder();
  const files: Zippable = Object.fromEntries(
    Object.entries(parts).map(([path, xml]) => [path, encoder.encode(xml)]),
  );
  // WHY: a ZIP holds the time of each file, so the current time would change the bytes. ZIP has
  // no time zone and starts in 1980, so this is the local time.
  return zipSync(files, { mtime: new Date(1980, 0, 1) });
}

export function xlsxFile(
  sheetName: string,
  headers: readonly string[],
  rows: readonly Cell[][],
): Uint8Array {
  return zipped({
    ...FIXED_PARTS,
    "xl/workbook.xml": workbookXml(sheetName),
    "xl/worksheets/sheet1.xml": sheetXml(headers, rows),
  });
}
