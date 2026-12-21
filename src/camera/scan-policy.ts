export type ScanState = {
  setup: boolean;
  confirm: boolean;
  free: boolean;
  fast: boolean;
  ready: boolean;
  browserOnly: boolean;
  registered: boolean;
};

function settled({ fast, ready, browserOnly, registered }: ScanState) {
  if (registered) return fast || ready;
  return !fast && ready && browserOnly;
}

export function scanWanted(state: ScanState) {
  if (state.setup || state.confirm || state.free) return true;
  return !settled(state);
}
