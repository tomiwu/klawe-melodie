export interface ParsedPly {
  kind: "points" | "splat";
  count: number;
  positions: Float32Array;
  rgb: Uint8Array;
  opacity: Float32Array | undefined;
  scale: Float32Array | undefined;
}

export interface PlyProperty {
  name: string;
  type: string;
}

interface Kind {
  size: number;
  floating: boolean;
  read: (view: DataView, offset: number, little: boolean) => number;
  write: (
    view: DataView,
    offset: number,
    value: number,
    little: boolean,
  ) => void;
}

interface Header {
  format: string;
  count: number;
  properties: PlyProperty[];
  dataStart: number;
}

interface Table {
  count: number;
  properties: PlyProperty[];
  cell: (row: number, column: number) => number;
}

const SH_DC = 0.28209479177387814;
const MAX_HEADER = 65536;

const int8: Kind = {
  size: 1,
  floating: false,
  read: (v, o) => v.getInt8(o),
  write: (v, o, x) => {
    v.setInt8(o, x);
  },
};
const uint8: Kind = {
  size: 1,
  floating: false,
  read: (v, o) => v.getUint8(o),
  write: (v, o, x) => {
    v.setUint8(o, x);
  },
};
const int16: Kind = {
  size: 2,
  floating: false,
  read: (v, o, l) => v.getInt16(o, l),
  write: (v, o, x, l) => {
    v.setInt16(o, x, l);
  },
};
const uint16: Kind = {
  size: 2,
  floating: false,
  read: (v, o, l) => v.getUint16(o, l),
  write: (v, o, x, l) => {
    v.setUint16(o, x, l);
  },
};
const int32: Kind = {
  size: 4,
  floating: false,
  read: (v, o, l) => v.getInt32(o, l),
  write: (v, o, x, l) => {
    v.setInt32(o, x, l);
  },
};
const uint32: Kind = {
  size: 4,
  floating: false,
  read: (v, o, l) => v.getUint32(o, l),
  write: (v, o, x, l) => {
    v.setUint32(o, x, l);
  },
};
const float32: Kind = {
  size: 4,
  floating: true,
  read: (v, o, l) => v.getFloat32(o, l),
  write: (v, o, x, l) => {
    v.setFloat32(o, x, l);
  },
};
const float64: Kind = {
  size: 8,
  floating: true,
  read: (v, o, l) => v.getFloat64(o, l),
  write: (v, o, x, l) => {
    v.setFloat64(o, x, l);
  },
};

const kinds = new Map<string, Kind>([
  ["char", int8],
  ["int8", int8],
  ["uchar", uint8],
  ["uint8", uint8],
  ["short", int16],
  ["int16", int16],
  ["ushort", uint16],
  ["uint16", uint16],
  ["int", int32],
  ["int32", int32],
  ["uint", uint32],
  ["uint32", uint32],
  ["float", float32],
  ["float32", float32],
  ["double", float64],
  ["float64", float64],
]);

const formats = new Set(["ascii", "binary_little_endian", "binary_big_endian"]);

function kindOf(type: string) {
  const kind = kinds.get(type);
  if (!kind) throw new RangeError(`Invalid PLY type: ${type}`);
  return kind;
}

function splitHeader(bytes: Uint8Array) {
  const text = new TextDecoder("latin1").decode(bytes.subarray(0, MAX_HEADER));
  const end = text.indexOf("end_header");
  const newline = text.indexOf("\n", end);
  if (end < 0 || newline < 0) return;
  const lines = text.slice(0, end).split(/\r?\n/);
  return { lines, dataStart: newline + 1 };
}

function vertexRows(lines: string[]) {
  const rows = lines.map((line) => line.trim().split(/\s+/));
  const start = rows.findIndex((row) => row[0] === "element");
  const rest = rows.slice(start + 1);
  const next = rest.findIndex((row) => row[0] === "element");
  const own = next < 0 ? rest : rest.slice(0, next);
  return { rows, vertex: rows[start] ?? [], own };
}

function parseProperties(rows: string[][]) {
  const found = rows.filter((row) => row[0] === "property");
  if (found.some((row) => row.length !== 3 || !kinds.has(row[1] as string)))
    return;
  return found.map((row) => ({
    type: row[1] as string,
    name: row[2] as string,
  }));
}

function formatOf(rows: string[][]) {
  const format = rows.find((row) => row[0] === "format")?.[1];
  return format !== undefined && formats.has(format) ? format : undefined;
}

function vertexCount(vertex: string[]) {
  const count = Number(vertex[2]);
  const valid = vertex[1] === "vertex" && Number.isSafeInteger(count);
  return valid && count >= 0 ? count : undefined;
}

function headerFields(lines: string[]) {
  if (lines[0]?.trim() !== "ply") return;
  const { rows, vertex, own } = vertexRows(lines);
  const format = formatOf(rows);
  const count = vertexCount(vertex);
  const properties = parseProperties(own);
  if (!format || count === undefined || !properties) return;
  return { format, count, properties };
}

function parseHeader(bytes: Uint8Array): Header | undefined {
  const split = splitHeader(bytes);
  const fields = split && headerFields(split.lines);
  return fields && { ...fields, dataStart: split.dataStart };
}

function binaryTable(buffer: ArrayBuffer, header: Header): Table | undefined {
  const { count, properties, dataStart } = header;
  const little = header.format === "binary_little_endian";
  const sizes = properties.map((p) => kindOf(p.type).size);
  const stride = sizes.reduce((a, b) => a + b, 0);
  if (dataStart + count * stride > buffer.byteLength) return;
  const offsets = sizes.map((_, i) =>
    sizes.slice(0, i).reduce((a, b) => a + b, 0),
  );
  const view = new DataView(buffer);
  const readers = properties.map((p) => kindOf(p.type).read);
  const cell = (row: number, column: number) =>
    (readers[column] as Kind["read"])(
      view,
      dataStart + row * stride + (offsets[column] as number),
      little,
    );
  return { count, properties, cell };
}

function asciiTable(buffer: ArrayBuffer, header: Header): Table | undefined {
  const { count, properties, dataStart } = header;
  const text = new TextDecoder().decode(buffer.slice(dataStart));
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const values = lines
    .slice(0, count)
    .flatMap((line) => line.trim().split(/\s+/).map(Number));
  const width = properties.length;
  if (lines.length < count || values.length !== count * width) return;
  if (values.some(Number.isNaN)) return;
  return {
    count,
    properties,
    cell: (row, i) => values[row * width + i] as number,
  };
}

function readTable(buffer: ArrayBuffer) {
  const header = parseHeader(new Uint8Array(buffer));
  if (!header) return;
  return header.format === "ascii"
    ? asciiTable(buffer, header)
    : binaryTable(buffer, header);
}

function columns(table: Table, names: string[]) {
  const found = names.map((name) =>
    table.properties.findIndex((p) => p.name === name),
  );
  return found.every((i) => i >= 0) ? found : undefined;
}

function channels<T extends Float32Array | Uint8Array>(
  table: Table,
  indices: number[],
  out: T,
  convert: (value: number, channel: number) => number,
) {
  const width = indices.length;
  for (let row = 0; row < table.count; row++)
    for (let k = 0; k < width; k++)
      out[row * width + k] = convert(table.cell(row, indices[k] as number), k);
  return out;
}

const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));
const same = (v: number) => v;

function opacityOf(table: Table) {
  const index = columns(table, ["opacity"]);
  if (!index) return;
  return channels(table, index, new Float32Array(table.count), sigmoid);
}

function scaleOf(table: Table) {
  const index = columns(table, ["scale_0", "scale_1", "scale_2"]);
  if (!index) return;
  const sizes = channels(table, index, new Float32Array(3 * table.count), (v) =>
    Math.exp(v),
  );
  return Float32Array.from({ length: table.count }, (_, i) => {
    const sum = (sizes[3 * i] as number) + (sizes[3 * i + 1] as number);
    return (sum + (sizes[3 * i + 2] as number)) / 3;
  });
}

function build(
  table: Table,
  kind: ParsedPly["kind"],
  position: number[],
  rgb: Uint8Array,
): ParsedPly {
  const positions = channels(
    table,
    position,
    new Float32Array(3 * table.count),
    same,
  );
  const splat = kind === "splat";
  return {
    kind,
    count: table.count,
    positions,
    rgb,
    opacity: splat ? opacityOf(table) : undefined,
    scale: splat ? scaleOf(table) : undefined,
  };
}

function parseSplat(table: Table, position: number[]) {
  const dc = columns(table, ["f_dc_0", "f_dc_1", "f_dc_2"]);
  if (!dc) return;
  const rgb = channels(table, dc, new Uint8Array(3 * table.count), (v) =>
    clampByte((0.5 + SH_DC * v) * 255),
  );
  return build(table, "splat", position, rgb);
}

function parsePoints(table: Table, position: number[]) {
  const color = columns(table, ["red", "green", "blue"]);
  if (!color) return;
  const floating = color.map(
    (c) => kindOf((table.properties[c] as PlyProperty).type).floating,
  );
  const rgb = channels(table, color, new Uint8Array(3 * table.count), (v, k) =>
    clampByte(floating[k] ? v * 255 : v),
  );
  return build(table, "points", position, rgb);
}

export function parsePly(buffer: ArrayBuffer): ParsedPly | undefined {
  const table = readTable(buffer);
  const position = table && columns(table, ["x", "y", "z"]);
  if (!table || !position) return;
  return parseSplat(table, position) ?? parsePoints(table, position);
}

export function encodeBinaryPly(
  properties: readonly PlyProperty[],
  rows: readonly (readonly number[])[],
): ArrayBuffer {
  const lines = properties.map((p) => `property ${p.type} ${p.name}`);
  const header = [
    "ply",
    "format binary_little_endian 1.0",
    `element vertex ${String(rows.length)}`,
    ...lines,
    "end_header",
    "",
  ].join("\n");
  const head = new TextEncoder().encode(header);
  const stride = properties.reduce((sum, p) => sum + kindOf(p.type).size, 0);
  const out = new Uint8Array(head.length + stride * rows.length);
  out.set(head);
  const view = new DataView(out.buffer);
  rows.forEach((row, r) => {
    let offset = head.length + r * stride;
    properties.forEach((p, i) => {
      const kind = kindOf(p.type);
      kind.write(view, offset, row[i] ?? 0, true);
      offset += kind.size;
    });
  });
  return out.buffer;
}
