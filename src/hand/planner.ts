export interface PlanInput {
  readonly allowed: readonly (readonly number[])[];
  readonly count: number;
  readonly rank: (state: number) => number;
}

type Table = readonly (readonly number[])[];

function statesAt(input: PlanInput, index: number): readonly number[] {
  const own = input.allowed[index] ?? [];
  return own.length > 0
    ? own
    : Array.from({ length: input.count }, (_, s) => s);
}

function nextCost(
  input: PlanInput,
  table: Table,
  index: number,
  state: number,
): number {
  const later = table[index + 1];
  if (later === undefined) return 0;
  return Math.min(
    ...statesAt(input, index + 1).map(
      (next) => (next === state ? 0 : 1) + (later[next] ?? 0),
    ),
  );
}

function costTable(input: PlanInput): Table {
  const table: number[][] = input.allowed.map(() =>
    Array.from({ length: input.count }, () => 0),
  );
  for (let index = input.allowed.length - 2; index >= 0; index -= 1) {
    const row = table[index] ?? [];
    for (const state of statesAt(input, index)) {
      row[state] = nextCost(input, table, index, state);
    }
  }
  return table;
}

function best(
  states: readonly number[],
  key: (state: number) => readonly number[],
): number {
  const keys = new Map(states.map((state) => [state, key(state)] as const));
  return states.reduce((winner, state) => {
    const a = keys.get(state) ?? [];
    const b = keys.get(winner) ?? [];
    const at = a.findIndex((value, i) => value !== b[i]);
    return at !== -1 && (a[at] ?? 0) < (b[at] ?? 0) ? state : winner;
  });
}

export function planStates(input: PlanInput): number[] {
  if (input.allowed.length === 0) return [];
  const table = costTable(input);
  const cost = (index: number, state: number): number =>
    table[index]?.[state] ?? 0;
  const first = best(statesAt(input, 0), (state) => [
    cost(0, state),
    input.rank(state),
    state,
  ]);
  const plan = [first];
  for (let index = 1; index < input.allowed.length; index += 1) {
    const from = plan[index - 1] ?? 0;
    plan.push(
      best(statesAt(input, index), (state) => [
        cost(index, state) + (state === from ? 0 : 1),
        state === from ? 0 : 1,
        state,
      ]),
    );
  }
  return plan;
}
