// Advance the deadline rather than rounding the interval up to a whole
// display refresh. Drop missed samples after a stall, never replay them.
export function nextPresentation(now: number, deadline: number, interval = 1000 / 60) {
  if (now < deadline - 0.5) return;
  return (!deadline || now - deadline >= interval ? now : deadline) + interval;
}
