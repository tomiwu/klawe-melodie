import { expect, it } from "vitest";
import { encodeBinaryPly, parsePly, type PlyProperty } from "./room-ply";

const pointProperties: PlyProperty[] = [
  { name: "x", type: "float" },
  { name: "y", type: "float" },
  { name: "z", type: "float" },
  { name: "red", type: "uchar" },
  { name: "green", type: "uchar" },
  { name: "blue", type: "uchar" },
];

const splatProperties: PlyProperty[] = [
  { name: "x", type: "float" },
  { name: "y", type: "float" },
  { name: "z", type: "float" },
  { name: "f_dc_0", type: "float" },
  { name: "f_dc_1", type: "float" },
  { name: "f_dc_2", type: "float" },
  { name: "opacity", type: "float" },
  { name: "scale_0", type: "float" },
  { name: "scale_1", type: "float" },
  { name: "scale_2", type: "float" },
];

function ascii(lines: string[]) {
  return new TextEncoder().encode(lines.join("\n")).buffer;
}

const asciiHeader = [
  "ply",
  "format ascii 1.0",
  "comment sample",
  "element vertex 2",
  "property float x",
  "property float y",
  "property float z",
  "property uchar red",
  "property uchar green",
  "property uchar blue",
  "element face 0",
  "property list uchar int vertex_indices",
  "end_header",
];

it("reads a binary RGB point cloud", () => {
  const buffer = encodeBinaryPly(pointProperties, [
    [1, 2, 3, 10, 20, 30],
    [-1, -2, -3, 255, 0, 128],
  ]);
  const ply = parsePly(buffer);
  expect(ply?.kind).toBe("points");
  expect(ply?.count).toBe(2);
  expect(Array.from(ply?.positions ?? [])).toEqual([1, 2, 3, -1, -2, -3]);
  expect(Array.from(ply?.rgb ?? [])).toEqual([10, 20, 30, 255, 0, 128]);
  expect(ply?.opacity).toBeUndefined();
  expect(ply?.scale).toBeUndefined();
});

it("scales float colours from 0..1 to bytes", () => {
  const properties = pointProperties.map((p) =>
    p.type === "uchar" ? { ...p, type: "float" } : p,
  );
  const ply = parsePly(encodeBinaryPly(properties, [[0, 0, 0, 1, 0.5, 2]]));
  expect(Array.from(ply?.rgb ?? [])).toEqual([255, 128, 255]);
});

it("reads every supported integer and float type", () => {
  const types = [
    "char",
    "int8",
    "uchar",
    "uint8",
    "short",
    "int16",
    "ushort",
    "uint16",
    "int",
    "int32",
    "uint",
    "uint32",
    "float32",
    "float",
    "double",
    "float64",
  ];
  for (const type of types) {
    const properties = pointProperties.map((p) =>
      p.name === "x" ? { ...p, type } : p,
    );
    const ply = parsePly(encodeBinaryPly(properties, [[3, 5, 6, 7, 8, 9]]));
    expect(Array.from(ply?.positions ?? [])).toEqual([3, 5, 6]);
    expect(Array.from(ply?.rgb ?? [])).toEqual([7, 8, 9]);
  }
});

it("reads a binary Gaussian splat file", () => {
  const buffer = encodeBinaryPly(splatProperties, [
    [0, 1, 2, 0, 0, 0, 0, Math.log(2), Math.log(4), Math.log(6)],
    [1, 1, 1, 10, -10, 1, 20, 0, 0, 0],
  ]);
  const ply = parsePly(buffer);
  expect(ply?.kind).toBe("splat");
  expect(Array.from(ply?.rgb ?? [])).toEqual([128, 128, 128, 255, 0, 199]);
  expect(ply?.opacity?.[0]).toBeCloseTo(0.5, 6);
  expect(ply?.opacity?.[1]).toBeCloseTo(1, 6);
  expect(ply?.scale?.[0]).toBeCloseTo(4, 5);
  expect(ply?.scale?.[1]).toBeCloseTo(1, 6);
});

it("allows a splat file without opacity and scale", () => {
  const properties = splatProperties.slice(0, 6);
  const ply = parsePly(encodeBinaryPly(properties, [[1, 2, 3, 0, 0, 0]]));
  expect(ply?.kind).toBe("splat");
  expect(ply?.opacity).toBeUndefined();
  expect(ply?.scale).toBeUndefined();
});

it("reads an ASCII file and ignores later elements", () => {
  const ply = parsePly(
    ascii([...asciiHeader, "1 2 3 4 5 6", "7 8 9 10 11 12", ""]),
  );
  expect(ply?.count).toBe(2);
  expect(Array.from(ply?.positions ?? [])).toEqual([1, 2, 3, 7, 8, 9]);
  expect(Array.from(ply?.rgb ?? [])).toEqual([4, 5, 6, 10, 11, 12]);
});

it("accepts Windows line endings in the header", () => {
  const text = [...asciiHeader, "1 2 3 4 5 6", "7 8 9 10 11 12"].join("\r\n");
  const ply = parsePly(new TextEncoder().encode(text).buffer);
  expect(ply?.count).toBe(2);
});

it("reads a big endian binary file", () => {
  const head = new TextEncoder().encode(
    [
      "ply",
      "format binary_big_endian 1.0",
      "element vertex 1",
      "property float x",
      "property float y",
      "property float z",
      "property uchar red",
      "property uchar green",
      "property uchar blue",
      "end_header",
      "",
    ].join("\n"),
  );
  const bytes = new Uint8Array(head.length + 15);
  bytes.set(head);
  const view = new DataView(bytes.buffer);
  view.setFloat32(head.length, 1.5);
  view.setFloat32(head.length + 4, 2.5);
  view.setFloat32(head.length + 8, 3.5);
  bytes.set([1, 2, 3], head.length + 12);
  const ply = parsePly(bytes.buffer);
  expect(Array.from(ply?.positions ?? [])).toEqual([1.5, 2.5, 3.5]);
  expect(Array.from(ply?.rgb ?? [])).toEqual([1, 2, 3]);
});

it("returns an empty cloud for zero vertices", () => {
  const ply = parsePly(encodeBinaryPly(pointProperties, []));
  expect(ply?.count).toBe(0);
  expect(ply?.positions).toHaveLength(0);
});

it("rejects a truncated binary file", () => {
  const buffer = encodeBinaryPly(pointProperties, [
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 4, 5, 6],
  ]);
  expect(parsePly(buffer.slice(0, buffer.byteLength - 1))).toBeUndefined();
});

it("rejects truncated or broken ASCII data", () => {
  expect(parsePly(ascii([...asciiHeader, "1 2 3 4 5 6"]))).toBeUndefined();
  expect(
    parsePly(ascii([...asciiHeader, "1 2 3 4 5 6", "7 8 9 10 11"])),
  ).toBeUndefined();
  expect(
    parsePly(ascii([...asciiHeader, "1 2 3 4 5 6", "7 8 9 a b c"])),
  ).toBeUndefined();
});

function withHeader(lines: string[], body = "") {
  return ascii([...lines, "end_header", body]);
}

it("rejects malformed headers", () => {
  expect(parsePly(new ArrayBuffer(0))).toBeUndefined();
  expect(parsePly(ascii(["ply", "format ascii 1.0"]))).toBeUndefined();
  expect(parsePly(ascii(["ply", "end_header"]))).toBeUndefined();
  expect(parsePly(withHeader(["plx", "format ascii 1.0"]))).toBeUndefined();
  expect(
    parsePly(
      withHeader([
        "ply",
        "format ascii 1.0",
        "element face 1",
        "property float x",
      ]),
    ),
  ).toBeUndefined();
  expect(
    parsePly(withHeader(["ply", "element vertex 1", "property float x"], "1")),
  ).toBeUndefined();
  expect(
    parsePly(
      withHeader(
        ["ply", "format xml 1.0", "element vertex 1", "property float x"],
        "1",
      ),
    ),
  ).toBeUndefined();
  expect(
    parsePly(withHeader(["ply", "format ascii 1.0", "element vertex -1"])),
  ).toBeUndefined();
  expect(
    parsePly(withHeader(["ply", "format ascii 1.0", "element vertex x"])),
  ).toBeUndefined();
});

it("rejects list properties and unknown types", () => {
  const list = [
    "ply",
    "format ascii 1.0",
    "element vertex 1",
    "property list uchar int x",
  ];
  expect(parsePly(withHeader(list, "1"))).toBeUndefined();
  const unknown = [
    "ply",
    "format ascii 1.0",
    "element vertex 1",
    "property quad x",
  ];
  expect(parsePly(withHeader(unknown, "1"))).toBeUndefined();
});

it("rejects files without position or colour columns", () => {
  const noColour = pointProperties.slice(0, 3);
  expect(parsePly(encodeBinaryPly(noColour, [[1, 2, 3]]))).toBeUndefined();
  const noPosition = pointProperties.slice(1);
  expect(
    parsePly(encodeBinaryPly(noPosition, [[1, 2, 3, 4, 5]])),
  ).toBeUndefined();
});

it("throws for an unknown type when encoding", () => {
  expect(() => encodeBinaryPly([{ name: "x", type: "quad" }], [[1]])).toThrow(
    RangeError,
  );
});

it("pads missing row values with zero when encoding", () => {
  const ply = parsePly(encodeBinaryPly(pointProperties, [[1, 2, 3]]));
  expect(Array.from(ply?.rgb ?? [])).toEqual([0, 0, 0]);
});
