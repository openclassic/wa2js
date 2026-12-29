export function delay(ms: number, run: () => void) {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}
export const scheduler = { delay, controller: () => new AbortController() };
