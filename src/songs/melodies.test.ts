import { describe, expect, it } from "vitest";
import { SONGS } from "../../test/support/songs";
import type { Song } from "./types";

function find(id: string): Song {
  const song = SONGS.find((s) => s.id === id);
  if (song === undefined) throw new Error("missing song " + id);
  return song;
}

type Step = readonly [number, number];
interface Score {
  beatsPerBar: number;
  bpm: number;
  steps: Step[];
}

function repeat(parts: Step[][], form: number[]): Step[] {
  return form.flatMap((index) => parts[index] ?? []);
}

const DZISIAJ: Step[][] = [
  [
    [72, 1],
    [72, 0.5],
    [67, 0.5],
    [72, 0.5],
    [74, 0.5],
  ],
  [
    [76, 1],
    [76, 0.5],
    [74, 0.5],
    [76, 0.5],
    [77, 0.5],
  ],
  [
    [79, 0.5],
    [81, 0.5],
    [79, 1],
    [77, 1],
  ],
  [
    [76, 1],
    [74, 2],
  ],
  [
    [79, 1],
    [79, 0.5],
    [77, 0.5],
    [76, 0.5],
    [74, 0.5],
  ],
  [
    [72, 1],
    [72, 0.5],
    [67, 0.5],
    [72, 0.5],
    [76, 0.5],
  ],
];
const PRZYBIEZELI: Step[][] = [
  [
    [72, 0.5],
    [71, 0.5],
    [72, 0.5],
    [74, 0.5],
    [76, 0.5],
    [74, 0.5],
    [76, 0.5],
    [77, 0.5],
  ],
  [
    [79, 1],
    [81, 1],
    [79, 2],
  ],
  [
    [84, 1],
    [79, 0.5],
    [79, 0.5],
    [81, 0.5],
    [79, 0.5],
    [77, 0.5],
    [76, 0.5],
  ],
  [
    [77, 1],
    [77, 0.5],
    [81, 0.5],
    [79, 0.5],
    [77, 0.5],
    [76, 0.5],
    [74, 0.5],
  ],
  [
    [76, 1],
    [77, 1],
    [79, 2],
  ],
  [
    [76, 1],
    [74, 1],
    [72, 2],
  ],
];
const GDY: Step[][] = [
  [
    [67, 2],
    [69, 1],
    [71, 1],
  ],
  [
    [72, 2],
    [72, 2],
  ],
  [
    [74, 1],
    [77, 1],
    [76, 1],
    [74, 1],
  ],
  [
    [74, 2],
    [72, 2],
  ],
  [
    [76, 1],
    [74, 1],
    [76, 1],
    [72, 1],
  ],
  [[74, 4]],
  [
    [71, 1],
    [74, 1],
    [72, 1],
    [71, 1],
  ],
  [
    [69, 2],
    [67, 2],
  ],
];
const CICHA: Step[][] = [
  [
    [67, 1.5],
    [69, 0.5],
    [67, 1],
  ],
  [[64, 3]],
  [
    [74, 2],
    [74, 1],
    [71, 2],
    [71, 1],
    [72, 2],
    [72, 1],
    [67, 3],
  ],
  [
    [69, 2],
    [69, 1],
    [72, 1],
    [71, 1],
    [69, 1],
    [67, 1.5],
    [69, 0.5],
    [67, 1],
    [64, 2],
    [64, 1],
  ],
  [
    [74, 2],
    [74, 1],
    [77, 1],
    [74, 1],
    [71, 1],
    [72, 3],
    [76, 3],
  ],
];
const LULAJZE: Step[][] = [
  [
    [64, 1],
    [64, 1],
    [64, 1],
    [67, 1],
    [65, 0.5],
    [64, 0.5],
    [65, 1],
    [62, 1],
    [62, 1],
    [65, 1],
    [69, 1],
    [67, 2],
  ],
  [
    [64, 1],
    [64, 1],
    [64, 1],
    [67, 1],
    [65, 0.5],
    [64, 0.5],
    [65, 1],
    [62, 1],
    [67, 1.5],
    [65, 0.5],
    [65, 1],
    [64, 2],
  ],
  [
    [67, 1],
    [67, 1],
    [72, 0.5],
    [71, 0.5],
    [69, 1],
    [69, 1.5],
    [67, 0.5],
    [65, 1],
    [65, 1],
    [69, 1],
    [69, 1],
    [67, 2],
  ],
];

// The note lists are written again here from the scores on prostenuty.pl.
const SCORES: Record<string, Score> = {
  "dzisiaj-w-betlejem": {
    beatsPerBar: 3,
    bpm: 96,
    steps: repeat(DZISIAJ, [0, 1, 2, 3, 0, 1, 2, 3, 4, 5, 4, 5]),
  },
  "przybiezeli-do-betlejem": {
    beatsPerBar: 4,
    bpm: 112,
    steps: repeat(PRZYBIEZELI, [0, 1, 0, 1, 2, 3, 4, 5, 2, 3]),
  },
  "gdy-sliczna-panna": {
    beatsPerBar: 4,
    bpm: 72,
    steps: repeat(GDY, [0, 1, 2, 3, 0, 1, 2, 3, 4, 5, 6, 7]),
  },
  "cicha-noc": {
    beatsPerBar: 3,
    bpm: 80,
    steps: repeat(CICHA, [0, 1, 0, 1, 2, 3, 3, 4]),
  },
  "lulajze-jezuniu": {
    beatsPerBar: 3,
    bpm: 84,
    steps: repeat(LULAJZE, [0, 1, 2, 1, 2]),
  },
};

describe("song melodies", () => {
  it("plays Wśród nocnej ciszy as in the supplied score", () => {
    const pitches = find("wsrod-nocnej-ciszy").notes.map((n) => n.pitch);
    const phrase = [72, 74, 71, 72, 67, 76, 76, 77, 74, 76];
    const refrain = [
      72, 76, 72, 76, 77, 74, 71, 67, 72, 76, 72, 76, 77, 74, 71, 67, 72, 72,
      74, 74, 76, 72, 72, 74, 74, 72,
    ];
    expect(pitches).toEqual([...phrase, ...phrase, ...refrain, ...refrain]);
  });

  it("keeps the lengths of Wśród nocnej ciszy in the first refrain line", () => {
    const notes = find("wsrod-nocnej-ciszy").notes;
    const lengths = notes.slice(20, 28).map((n) => n.length);
    expect(lengths).toEqual([1, 1, 1, 1, 1.5, 0.5, 1, 1]);
  });

  it.each([
    ["wsrod-nocnej-ciszy", 24],
    ["cicha-noc", 20],
    ["lulajze-jezuniu", 20],
    ["dzisiaj-w-betlejem", 12],
    ["przybiezeli-do-betlejem", 10],
    ["gdy-sliczna-panna", 12],
  ] as const)("song %s has %i bars", (id, bars) => {
    const song = find(id);
    const last = song.notes[song.notes.length - 1];
    if (last === undefined) throw new Error("no notes");
    expect(Math.ceil((last.start + last.length) / song.beatsPerBar)).toBe(bars);
  });

  it.each([
    ["dzisiaj-w-betlejem", "Dzisiaj w Betlejem"],
    ["przybiezeli-do-betlejem", "Przybieżeli do Betlejem"],
    ["gdy-sliczna-panna", "Gdy śliczna Panna"],
  ] as const)("song %s has the title %s", (id, title) => {
    expect(find(id).title).toBe(title);
  });

  it.each([
    "dzisiaj-w-betlejem",
    "przybiezeli-do-betlejem",
    "gdy-sliczna-panna",
    "cicha-noc",
    "lulajze-jezuniu",
  ])("song %s uses white keys only", (id) => {
    const white = new Set([0, 2, 4, 5, 7, 9, 11]);
    expect(find(id).notes.every((n) => white.has(n.pitch % 12))).toBe(true);
  });

  it.each(Object.entries(SCORES))(
    "song %s matches the prostenuty.pl score",
    (id, score) => {
      const song = find(id);
      expect(song.beatsPerBar).toBe(score.beatsPerBar);
      expect(song.bpm).toBe(score.bpm);
      expect(song.notes.map((n) => [n.pitch, n.length])).toEqual(score.steps);
      expect(song.notes.length).toBe(score.steps.length);
    },
  );

  it.each(Object.entries(SCORES))(
    "song %s has no gap and no rest",
    (id, score) => {
      const song = find(id);
      const beats = score.steps.reduce((sum, [, length]) => sum + length, 0);
      const last = song.notes[song.notes.length - 1];
      expect(last === undefined ? 0 : last.start + last.length).toBe(beats);
      expect(song.notes.map((n) => n.start)).toEqual(
        score.steps.map((_, i) =>
          score.steps.slice(0, i).reduce((sum, [, length]) => sum + length, 0),
        ),
      );
    },
  );
});
