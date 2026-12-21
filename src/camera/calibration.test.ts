import { describe, expect, it } from "vitest";
import { frameOf, handWith } from "../../test/support/hand-frames";
import {
  calibrate,
  startCalibration,
  type CalibrationState,
} from "./calibration";

const range = { low: 60, high: 84 };
const lowSpot = { x: 0.1, y: 0.7 };
const highSpot = { x: 0.9, y: 0.5 };

function press(
  state: CalibrationState,
  pitch: number,
  ...hands: ReturnType<typeof handWith>[]
): CalibrationState {
  return calibrate(state, range, pitch, frameOf(0, ...hands));
}

describe("calibrate", () => {
  it("starts by asking for the lowest key", () => {
    expect(startCalibration()).toEqual({ step: "low" });
  });

  it("takes the index fingertip at the lowest key, then at the highest", () => {
    const low = press(startCalibration(), 60, handWith("R", 2, lowSpot));
    expect(low.step).toBe("high");
    const done = press(low, 84, handWith("R", 2, highSpot));
    expect(done.step).toBe("ready");
    if (done.step !== "ready") return;
    expect(done.calibration.low.pitch).toBe(60);
    expect(done.calibration.low.point).toEqual(lowSpot);
    expect(done.calibration.high.pitch).toBe(84);
    expect(done.calibration.high.point).toEqual(highSpot);
  });

  it("ignores a key that is not the one asked for", () => {
    const state = startCalibration();
    expect(press(state, 62, handWith("R", 2, lowSpot))).toBe(state);
    const high = press(state, 60, handWith("R", 2, lowSpot));
    expect(press(high, 60, handWith("R", 2, lowSpot))).toBe(high);
  });

  it("waits when there is no sure hand", () => {
    const state = startCalibration();
    expect(press(state, 60)).toBe(state);
    expect(press(state, 60, handWith("R", 2, lowSpot, 0.1))).toBe(state);
  });

  it("uses the leftmost hand for the lowest key and the rightmost for the highest", () => {
    const hands = [
      handWith("L", 2, { x: 0.3, y: 0.5 }),
      handWith("R", 2, { x: 0.6, y: 0.5 }),
    ];
    const high = press(startCalibration(), 60, ...hands);
    const done = press(high, 84, ...hands);
    if (high.step !== "high" || done.step !== "ready") {
      throw new Error("calibration did not finish");
    }
    expect(high.low.point.x).toBeCloseTo(0.3);
    expect(done.calibration.high.point.x).toBeCloseTo(0.6);
  });

  it("is ready after one key when the song has one pitch", () => {
    const one = { low: 64, high: 64 };
    const done = calibrate(
      startCalibration(),
      one,
      64,
      frameOf(0, handWith("R", 2, lowSpot)),
    );
    expect(done.step).toBe("ready");
  });
});
