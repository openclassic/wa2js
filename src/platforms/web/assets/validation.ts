import type { OpenValidation } from "../../../engine/ports/assets.ts";
import { fetchData, scriptBanks } from "./manifest.ts";
export const openValidation: OpenValidation = () => {
  const batch = new AbortController();
  async function read<T>(path: string, decode: (r: Response) => Promise<T>) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (batch.signal.aborted) throw new Error("校验已取消");
    batch.signal.addEventListener("abort", abort);
    const timer = setTimeout(abort, 12000);
    try {
      const response = await fetchData(path, controller.signal, undefined, "low");
      if (!response.ok) throw new Error("无法读取剧本");
      return await decode(response);
    } finally {
      clearTimeout(timer);
      batch.signal.removeEventListener("abort", abort);
    }
  }

  return {
    locales: scriptBanks(),
    cancel: () => batch.abort(),
    readProgram: (path) => read(path, (r) => r.json()),
    readScript: (path) => read(path, (r) => r.text()),
  };
};
