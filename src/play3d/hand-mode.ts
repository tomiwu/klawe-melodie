export const handModes = ["mano", "procedural", "cloud"] as const;

export function comparisonMode(query: URLSearchParams) {
  return handModes.find((mode) => mode === query.get("hands"));
}

export type HandMode = (typeof handModes)[number];
