import type ExcelJS from "exceljs";

type WorksheetImageCell = ExcelJS.Cell & {
  address: string;
  master: ExcelJS.Cell;
};
type WorksheetImageColor = Partial<ExcelJS.Color> & { tint?: number };
type BorderSide = "top" | "right" | "bottom" | "left";
type HorizontalBorderSide = Extract<BorderSide, "top" | "bottom">;
interface WorksheetImageCellLayout {
  cell: WorksheetImageCell;
  x: number;
  y: number;
  width: number;
  height: number;
  columns: Array<{
    x: number;
    width: number;
    top?: Partial<ExcelJS.Border>;
    bottom?: Partial<ExcelJS.Border>;
  }>;
  left?: Partial<ExcelJS.Border>;
  right?: Partial<ExcelJS.Border>;
}

export interface WorksheetImageLayout {
  cells: WorksheetImageCellLayout[];
  pageWidth: number;
  logicalWidth: number;
  logicalHeight: number;
}

const COLUMN_WIDTH_MULTIPLIER = 7;
const COLUMN_WIDTH_PADDING = 5;
const POINT_TO_PIXEL = 4 / 3;
const IMAGE_SCALE = 2;
const CELL_PADDING = 3;
const CANVAS_MARGIN = 8;
const GRID_LINE_COLOR = "#bfbfbf";
const BORDER_LINE_COLOR = "#000000";
const PAGE_HEADER_END_ROW = 3;
const TABLE_START_COLUMN = 3;
const TABLE_END_COLUMN = 6;
const DATA_ROW_RANGES = [
  [10, 24],
  [26, 38],
  [40, 44],
] as const;

function getArgbColor(color?: WorksheetImageColor): string {
  let rgb = color?.theme === 0 ? [255, 255, 255] : [0, 0, 0];
  if (color?.argb) {
    rgb =
      color.argb
        .slice(-6)
        .match(/.{2}/g)
        ?.map((channel) => Number.parseInt(channel, 16)) ?? rgb;
  }

  if (color?.tint) {
    rgb = rgb.map((channel) => {
      if (color.tint && color.tint < 0) return Math.round(channel * (1 + color.tint));
      return Math.round(channel * (1 - (color.tint ?? 0)) + 255 * (color.tint ?? 0));
    });
  }

  return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function getBorderWidth(style?: string): number {
  if (!style) return 0;
  return style === "hair" ? 0.5 : 1;
}

function getColumnWidth(worksheet: ExcelJS.Worksheet, columnNumber: number): number {
  const width = worksheet.getColumn(columnNumber).width ?? worksheet.properties.defaultColWidth ?? 9;
  return width * COLUMN_WIDTH_MULTIPLIER + COLUMN_WIDTH_PADDING;
}

function getRowHeight(worksheet: ExcelJS.Worksheet, rowNumber: number): number {
  const height = worksheet.getRow(rowNumber).height ?? worksheet.properties.defaultRowHeight ?? 15;
  return height * POINT_TO_PIXEL;
}

function isTableColumn(columnNumber: number): boolean {
  return columnNumber >= TABLE_START_COLUMN && columnNumber <= TABLE_END_COLUMN;
}

function isDataRow(rowNumber: number): boolean {
  return DATA_ROW_RANGES.some(([start, end]) => rowNumber >= start && rowNumber <= end);
}

function getMergedSize(worksheet: ExcelJS.Worksheet, master: ExcelJS.Cell, columnCount: number, rowCount: number) {
  let columns = 1;
  let rows = 1;
  const { col, row } = master.fullAddress;

  while (columns < columnCount) {
    const next = worksheet.getCell(row, col + columns);
    if (!next.isMerged || next.master.address !== master.address) break;
    columns += 1;
  }

  while (rows < rowCount) {
    const next = worksheet.getCell(row + rows, col);
    if (!next.isMerged || next.master.address !== master.address) break;
    rows += 1;
  }

  let width = 0;
  let height = 0;
  for (let offset = 0; offset < columns; offset++) width += getColumnWidth(worksheet, col + offset);
  for (let offset = 0; offset < rows; offset++) height += getRowHeight(worksheet, row + offset);

  return { width, height, columns, rows };
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const result: string[] = [];

  for (const paragraph of text.split(/\r?\n/)) {
    if (!paragraph) {
      result.push("");
      continue;
    }

    const words = paragraph.split(/\s+/);
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        result.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    result.push(line);
  }

  return result;
}

function getDisplayText(cell: ExcelJS.Cell): string {
  let value = cell.value;
  if (typeof value === "object" && value && "result" in value) value = value.result;

  if (typeof value === "number" && cell.numFmt?.includes("#,##0")) {
    return value === 0 ? "-" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  }

  return cell.text;
}

function drawBorder(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  side: BorderSide,
  border?: Partial<ExcelJS.Border>,
) {
  const lineWidth = getBorderWidth(border?.style);
  if (lineWidth === 0) return;

  context.beginPath();
  context.strokeStyle = border?.style === "hair" ? GRID_LINE_COLOR : BORDER_LINE_COLOR;
  context.lineWidth = lineWidth;

  if (side === "top") {
    context.moveTo(x, y);
    context.lineTo(x + width, y);
  } else if (side === "right") {
    context.moveTo(x + width, y);
    context.lineTo(x + width, y + height);
  } else if (side === "bottom") {
    context.moveTo(x, y + height);
    context.lineTo(x + width, y + height);
  } else {
    context.moveTo(x, y);
    context.lineTo(x, y + height);
  }

  context.stroke();
}

function getOuterBorder(
  border: Partial<ExcelJS.Border> | undefined,
  side: BorderSide,
  rowNumber: number,
  columnNumber: number,
): Partial<ExcelJS.Border> | undefined {
  if (border?.style !== "medium") return border;
  if ((side === "top" && rowNumber === 1) || (side === "bottom" && rowNumber === 51)) return undefined;
  if ((side === "left" && columnNumber === 1) || (side === "right" && columnNumber === 7)) return undefined;
  return border;
}

function getHorizontalBorder(
  worksheet: ExcelJS.Worksheet,
  rowNumber: number,
  columnNumber: number,
  side: HorizontalBorderSide,
): Partial<ExcelJS.Border> | undefined {
  const border = worksheet.getCell(rowNumber, columnNumber).style.border?.[side];
  if (border) return border;

  for (let column = TABLE_START_COLUMN; column < TABLE_END_COLUMN; column++) {
    const neighboringBorder = worksheet.getCell(rowNumber, column).style.border?.[side];
    if (neighboringBorder) return neighboringBorder;
  }

  if (side === "bottom" && isDataRow(rowNumber) && isTableColumn(columnNumber)) {
    return { style: "hair" };
  }

  return undefined;
}

function drawCellText(
  context: CanvasRenderingContext2D,
  cell: WorksheetImageCell,
  x: number,
  y: number,
  width: number,
  height: number,
  pageWidth: number,
) {
  const text = getDisplayText(cell).trim();
  if (!text) return;

  const { alignment, font } = cell.style;
  const isPageHeader = cell.fullAddress.row <= PAGE_HEADER_END_ROW;
  const fontSize = (font?.size ?? 11) * POINT_TO_PIXEL;
  const fontStyle = font?.italic ? "italic" : "normal";
  const fontWeight = font?.bold ? 700 : 400;
  context.font = `${fontStyle} ${fontWeight} ${fontSize}px "${font?.name ?? "Calibri"}", sans-serif`;
  context.fillStyle = getArgbColor(font?.color);

  const horizontal = isPageHeader
    ? "center"
    : (alignment?.horizontal ?? (typeof cell.value === "number" ? "right" : "left"));
  const availableWidth = Math.max(0, (isPageHeader ? pageWidth : width) - CELL_PADDING * 2);
  const lines = alignment?.wrapText ? wrapText(context, text, availableWidth) : [text];
  const lineHeight = fontSize * 1.15;
  const contentHeight = lines.length * lineHeight;
  const vertical = alignment?.vertical ?? "middle";

  let startY = y + CELL_PADDING + fontSize;
  if (vertical === "middle") startY = y + (height - contentHeight) / 2 + fontSize;
  if (vertical === "bottom") startY = y + height - CELL_PADDING - contentHeight + fontSize;

  if (horizontal === "center") context.textAlign = "center";
  else if (horizontal === "right") context.textAlign = "right";
  else context.textAlign = "left";
  context.textBaseline = "alphabetic";

  let textX = x + CELL_PADDING;
  if (isPageHeader) textX = CANVAS_MARGIN + pageWidth / 2;
  else if (horizontal === "center") textX = x + width / 2;
  if (horizontal === "right") textX = x + width - CELL_PADDING;

  lines.forEach((line, index) => {
    context.fillText(line, textX, startY + index * lineHeight, availableWidth);
  });
}

function createCellLayout(
  worksheet: ExcelJS.Worksheet,
  cell: WorksheetImageCell,
  x: number,
  y: number,
  columnCount: number,
  rowCount: number,
): WorksheetImageCellLayout {
  const { width, height, columns, rows } = getMergedSize(worksheet, cell, columnCount, rowCount);
  const { col, row } = cell.fullAddress;
  const endColumn = col + columns - 1;
  const endRow = row + rows - 1;
  const columnLayouts: WorksheetImageCellLayout["columns"] = [];
  let columnX = x;

  for (let offset = 0; offset < columns; offset++) {
    const column = col + offset;
    const segmentWidth = getColumnWidth(worksheet, column);
    const ownTopBorder = worksheet.getCell(row, column).style.border?.top;
    const ownBottomBorder = worksheet.getCell(endRow, column).style.border?.bottom;
    const shouldDrawOuterColumn = column === 2 && Boolean(ownTopBorder || ownBottomBorder);

    if (isTableColumn(column) || shouldDrawOuterColumn) {
      columnLayouts.push({
        x: columnX,
        width: segmentWidth,
        top: getOuterBorder(
          column === 2 ? ownTopBorder : getHorizontalBorder(worksheet, row, column, "top"),
          "top",
          row,
          column,
        ),
        bottom: getOuterBorder(
          column === 2 ? ownBottomBorder : getHorizontalBorder(worksheet, endRow, column, "bottom"),
          "bottom",
          endRow,
          column,
        ),
      });
    }
    columnX += segmentWidth;
  }

  return {
    cell,
    x,
    y,
    width,
    height,
    columns: columnLayouts,
    left: getOuterBorder(cell.style.border?.left, "left", row, col),
    right: getOuterBorder(worksheet.getCell(row, endColumn).style.border?.right, "right", row, endColumn),
  };
}

function drawCell(context: CanvasRenderingContext2D, layout: WorksheetImageCellLayout, pageWidth: number) {
  const { cell, x, y, width, height, columns, left, right } = layout;
  const { fill } = cell.style;

  if (fill?.type === "pattern" && fill.pattern !== "none") {
    context.fillStyle = getArgbColor(fill.fgColor);
    context.fillRect(x, y, width, height);
  }

  for (const column of columns) {
    drawBorder(context, column.x, y, column.width, height, "top", column.top);
    drawBorder(context, column.x, y, column.width, height, "bottom", column.bottom);
  }

  drawBorder(context, x, y, width, height, "right", right);
  drawBorder(context, x, y, width, height, "left", left);

  drawCellText(context, cell, x, y, width, height, pageWidth);
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The browser could not create the payslip image."));
    }, "image/png");
  });
}

export function createWorksheetImageLayout(worksheet: ExcelJS.Worksheet): WorksheetImageLayout {
  const columnCount = worksheet.columnCount;
  const rowCount = worksheet.rowCount;
  const columnOffsets = [CANVAS_MARGIN];
  const rowOffsets = [CANVAS_MARGIN];

  for (let column = 1; column <= columnCount; column++) {
    columnOffsets.push(columnOffsets[column - 1] + getColumnWidth(worksheet, column));
  }
  for (let row = 1; row <= rowCount; row++) {
    rowOffsets.push(rowOffsets[row - 1] + getRowHeight(worksheet, row));
  }

  const logicalWidth = columnOffsets[columnCount] + CANVAS_MARGIN;
  const pageWidth = logicalWidth - CANVAS_MARGIN * 2;
  const logicalHeight = rowOffsets[rowCount] + CANVAS_MARGIN;
  const cells: WorksheetImageCellLayout[] = [];

  worksheet.eachRow({ includeEmpty: true }, (row) => {
    for (let columnNumber = 1; columnNumber <= columnCount; columnNumber++) {
      const cell = row.getCell(columnNumber) as WorksheetImageCell;
      if (cell.isMerged && cell.master.address !== cell.address) continue;
      cells.push(
        createCellLayout(
          worksheet,
          cell,
          columnOffsets[columnNumber - 1],
          rowOffsets[row.number - 1],
          columnCount,
          rowCount,
        ),
      );
    }
  });

  return { cells, pageWidth, logicalWidth, logicalHeight };
}

export async function renderWorksheetImage(layout: WorksheetImageLayout): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Payslip images can only be created in a browser.");
  }

  const { cells, pageWidth, logicalWidth, logicalHeight } = layout;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(logicalWidth * IMAGE_SCALE);
  canvas.height = Math.ceil(logicalHeight * IMAGE_SCALE);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas rendering is not supported by this browser.");

  context.scale(IMAGE_SCALE, IMAGE_SCALE);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, logicalWidth, logicalHeight);

  for (const cell of cells) drawCell(context, cell, pageWidth);

  return canvasToBlob(canvas);
}
