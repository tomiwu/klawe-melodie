export type DepthPid = {
  offsetMm: number;
  velocity: number;
  integral: number;
};

export const neutral: DepthPid = { offsetMm: 0, velocity: 0, integral: 0 };

const kp = 256;
const ki = 180;
const kd = 32;

function clamp(value: number, limit: number) {
  return Math.max(-limit, Math.min(limit, value));
}

function step(state: DepthPid, targetMm: number, dt: number): DepthPid {
  const error = targetMm - state.offsetMm;
  const integral = clamp(state.integral + error * dt, 4);
  const acceleration = kp * error + ki * integral - kd * state.velocity;
  const velocity = clamp(state.velocity + acceleration * dt, 180);
  const travel = velocity * dt;
  if (travel * error >= error * error)
    return { ...neutral, offsetMm: targetMm };
  return { offsetMm: state.offsetMm + travel, velocity, integral };
}

export function depthPid(state: DepthPid, targetMm: number, elapsedMs: number) {
  const seconds = Math.min(100, elapsedMs) / 1000;
  const steps = Math.ceil(seconds * 120);
  let next = state;
  for (let i = 0; i < steps; i++) next = step(next, targetMm, seconds / steps);
  return next;
}
