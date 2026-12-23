type Matrix = readonly (readonly boolean[])[];

interface Edge {
  x: number;
  fromY: number;
  toY: number;
}

export interface DrawnQr {
  modules: Matrix;
  border: { left: number; top: number; right: number; bottom: number };
}

const DATA_CODEWORDS_AND_BLOCKS: Record<
  string,
  readonly [number, number] | undefined
> = {
  "2L": [34, 1],
  "2M": [28, 1],
  "2Q": [22, 1],
  "2H": [16, 1],
  "3L": [55, 1],
  "3M": [44, 1],
  "3Q": [34, 2],
  "3H": [26, 2],
  "4L": [80, 1],
  "4M": [64, 2],
  "4Q": [48, 2],
  "4H": [36, 4],
  "5L": [108, 1],
  "5M": [86, 2],
  "5Q": [62, 4],
  "5H": [46, 4],
  "6L": [136, 2],
  "6M": [108, 4],
  "6Q": [76, 4],
  "6H": [60, 4],
};

const LEVEL_OF_FORMAT_BITS = ["M", "L", "H", "Q"] as const;
const FORMAT_MASK = 0b10101;

const MASKS: readonly ((row: number, column: number) => boolean)[] = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (_row, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

function numberOf(bits: readonly boolean[]): number {
  return bits.reduce((value, bit) => value * 2 + (bit ? 1 : 0), 0);
}

function verticalEdges(path: string): Edge[] {
  const edges: Edge[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  const close = (): void => {
    goTo(startX, y);
    goTo(startX, startY);
  };
  const goTo = (nextX: number, nextY: number): void => {
    if (nextX !== x && nextY !== y) {
      throw new Error("The path of the QR code has a slanted line");
    }
    if (nextY !== y) {
      edges.push({ x, fromY: y, toY: nextY });
    }
    [x, y] = [nextX, nextY];
  };
  for (const [, command = "", rest = ""] of path.matchAll(
    /([a-zA-Z])([^a-zA-Z]*)/g,
  )) {
    const values = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    const relative = command === command.toLowerCase();
    const baseX = relative ? x : 0;
    const baseY = relative ? y : 0;
    const [first = 0, second = 0] = values;
    switch (command.toUpperCase()) {
      case "M":
        close();
        [x, y] = [baseX + first, baseY + second];
        [startX, startY] = [x, y];
        break;
      case "H":
        goTo(baseX + first, y);
        break;
      case "V":
        goTo(x, baseY + first);
        break;
      case "L":
        goTo(baseX + first, baseY + second);
        break;
      case "Z":
        close();
        break;
      default:
        throw new Error(`The QR code reader does not know ${command}`);
    }
  }
  close();
  return edges;
}

function isFilled(edges: readonly Edge[], x: number, y: number): boolean {
  const winding = edges
    .filter(
      (edge) =>
        edge.x < x &&
        Math.min(edge.fromY, edge.toY) < y &&
        Math.max(edge.fromY, edge.toY) > y,
    )
    .reduce((sum, edge) => sum + Math.sign(edge.toY - edge.fromY), 0);
  return winding !== 0;
}

export function drawnQr(svg: Element): DrawnQr {
  const [left = 0, top = 0, width = 0, height = 0] = (
    svg.getAttribute("viewBox") ?? ""
  )
    .split(/[\s,]+/)
    .map(Number);
  const edges = verticalEdges(
    svg.querySelector("path")?.getAttribute("d") ?? "",
  );
  const cells = Array.from({ length: height }, (_row, row) =>
    Array.from({ length: width }, (_column, column) =>
      isFilled(edges, left + column + 0.5, top + row + 0.5),
    ),
  );
  const rows = cells.flatMap((row, index) =>
    row.includes(true) ? [index] : [],
  );
  const columns = cells.flatMap((row) =>
    row.flatMap((dark, index) => (dark ? [index] : [])),
  );
  if (rows.length === 0) {
    throw new Error("The QR code has no dark modules");
  }
  const border = {
    left: Math.min(...columns),
    top: Math.min(...rows),
    right: width - 1 - Math.max(...columns),
    bottom: height - 1 - Math.max(...rows),
  };
  return {
    border,
    modules: cells
      .slice(border.top, height - border.bottom)
      .map((row) => row.slice(border.left, width - border.right)),
  };
}

function isFunctionModule(size: number, row: number, column: number): boolean {
  const besideFinder =
    (row < 9 && column < 9) ||
    (row < 9 && column >= size - 8) ||
    (row >= size - 8 && column < 9);
  const timing = row === 6 || column === 6;
  const alignment =
    Math.abs(row - (size - 7)) <= 2 && Math.abs(column - (size - 7)) <= 2;
  return besideFinder || timing || alignment;
}

function codewords(modules: Matrix, mask: number): number[] {
  const size = modules.length;
  const isMasked = MASKS[mask];
  if (isMasked === undefined) {
    throw new Error("Unknown QR mask");
  }
  const bits: boolean[] = [];
  let upwards = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) {
      right -= 1;
    }
    for (let step = 0; step < size; step += 1) {
      const row = upwards ? size - 1 - step : step;
      for (const column of [right, right - 1]) {
        if (!isFunctionModule(size, row, column)) {
          bits.push(
            (modules[row]?.[column] ?? false) !== isMasked(row, column),
          );
        }
      }
    }
    upwards = !upwards;
  }
  return Array.from({ length: Math.floor(bits.length / 8) }, (_byte, index) =>
    numberOf(bits.slice(index * 8, index * 8 + 8)),
  );
}

function inBlockOrder(
  words: readonly number[],
  total: number,
  blockCount: number,
): number[] {
  const shortLength = Math.floor(total / blockCount);
  const shortBlocks = blockCount - (total % blockCount);
  const blocks = Array.from({ length: blockCount }, (): number[] => []);
  let next = 0;
  for (let index = 0; index <= shortLength; index += 1) {
    for (const [block, collected] of blocks.entries()) {
      if (index < shortLength || block >= shortBlocks) {
        collected.push(words[next] ?? 0);
        next += 1;
      }
    }
  }
  return blocks.flat();
}

export function readQr(modules: Matrix): string {
  const size = modules.length;
  const version = (size - 17) / 4;
  const formatBits = numberOf(
    [0, 1, 2, 3, 4].map((column) => modules[8]?.[column] ?? false),
  );
  const format = formatBits ^ FORMAT_MASK;
  const level = LEVEL_OF_FORMAT_BITS[format >> 3] ?? "";
  const layout = DATA_CODEWORDS_AND_BLOCKS[`${version}${level}`];
  if (layout === undefined) {
    throw new Error(`The QR code reader does not know ${version}${level}`);
  }
  const data = inBlockOrder(codewords(modules, format & 0b111), ...layout);
  const bits = data.flatMap((word) =>
    [7, 6, 5, 4, 3, 2, 1, 0].map((shift) => ((word >> shift) & 1) === 1),
  );
  if (numberOf(bits.slice(0, 4)) !== 0b0100) {
    throw new Error("The QR code reader reads only the byte mode");
  }
  const length = numberOf(bits.slice(4, 12));
  const bytes = Array.from({ length }, (_byte, index) =>
    numberOf(bits.slice(12 + index * 8, 20 + index * 8)),
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(bytes),
  );
}

export function readDrawnQr(svg: Element): string {
  return readQr(drawnQr(svg).modules);
}
