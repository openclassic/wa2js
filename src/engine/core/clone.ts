/** Session snapshots contain only plain records, arrays and scalar values. */
export function clone<T>(value: T): T {
  const seen = new Map<object, object>();
  function copy(item: unknown): unknown {
    if (typeof item === "function" || typeof item === "symbol") throw new TypeError("Invalid snapshot value");
    if (item === null || typeof item !== "object") return item;
    if (seen.has(item)) return seen.get(item);
    const proto = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && proto !== Object.prototype && proto !== null)
      throw new TypeError("Expected plain snapshot data");
    const result = Array.isArray(item) ? Array<unknown>(item.length) : {};
    seen.set(item, result);
    for (const [key, child] of Object.entries(item)) {
      Object.defineProperty(result, key, {
        value: copy(child), enumerable: true, writable: true, configurable: true,
      });
    }
    return result;
  }
  return copy(value) as T;
}
