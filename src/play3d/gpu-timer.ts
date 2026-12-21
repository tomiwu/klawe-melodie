import type { RenderTiming } from "../tracking/telemetry";

export type TimerExtension = {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
};
type Context = Pick<
  WebGL2RenderingContext,
  | "deleteQuery"
  | "beginQuery"
  | "endQuery"
  | "getParameter"
  | "getQueryParameter"
  | "QUERY_RESULT_AVAILABLE"
  | "QUERY_RESULT"
> & { createQuery: () => WebGLQuery | null };

export function gpuTimer(gl: Context, extension: TimerExtension | null) {
  let pending: { query: WebGLQuery; sample: RenderTiming } | undefined;
  function clear() {
    if (pending) gl.deleteQuery(pending.query);
    pending = undefined;
  }
  function poll(ext: TimerExtension) {
    if (!pending) return;
    const { query, sample } = pending;
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    sample.gpuDisjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
    if (!sample.gpuDisjoint)
      sample.gpuFrameMs =
        Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
    clear();
  }
  function begin() {
    if (!extension) return;
    poll(extension);
    if (pending) return;
    const query = gl.createQuery();
    if (!query) return;
    gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
    return (sample: RenderTiming) => {
      gl.endQuery(extension.TIME_ELAPSED_EXT);
      pending = { query, sample };
    };
  }
  return { begin, clear };
}
