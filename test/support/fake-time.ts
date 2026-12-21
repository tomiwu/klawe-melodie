export interface FakeTime {
  now: () => number;
  schedule: (run: () => void, ms: number) => () => void;
  advance: (ms: number) => void;
  pending: () => number;
}

interface Timer {
  at: number;
  run: () => void;
}

export function fakeTime(): FakeTime {
  let time = 0;
  let timers: Timer[] = [];
  const next = (limit: number): Timer | undefined =>
    timers.filter((timer) => timer.at <= limit).sort((a, b) => a.at - b.at)[0];
  return {
    now: () => time,
    schedule: (run, ms) => {
      const timer = { at: time + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((item) => item !== timer);
      };
    },
    advance: (ms) => {
      const limit = time + ms;
      for (let due = next(limit); due; due = next(limit)) {
        timers = timers.filter((item) => item !== due);
        time = due.at;
        due.run();
      }
      time = limit;
    },
    pending: () => timers.length,
  };
}
