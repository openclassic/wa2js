import {
  cursorAt,
  resumeIndex,
  resumeSpeaker,
  validateReturnStack,
  type SaveBlob,
  type HistoryLine,
} from "../core/save.ts";
import { available, type Scenario } from "../core/flow.ts";
import { cleanText, dialogue, paragraphAt } from "../core/text.ts";
import { choiceLabel } from "../core/runner.ts";
import { isSave } from "./saveSchema.ts";
import type { OpenValidation, ValidationPort } from "../ports/assets.ts";
function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("存档字段或历史记录无效");
}
function fields(value: unknown, names: string) {
  const keys = names.split(" ");
  check(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).every((k) => keys.includes(k)),
  );
}
function validateFields(value: SaveBlob) {
  fields(
    value,
    "scene scope idx label at note version cursor paragraph readOffset history sound clockMs layerTimes route speaker bgStems tod chroma sprites positions spriteStyle zoom exposure offsetY camera weather bg filter",
  );
  if (value.camera) {
    fields(value.camera, "x y zoom pan scale paused holdFrames");
    if (value.camera.pan) fields(value.camera.pan, "x y frames");
    if (value.camera.scale) fields(value.camera.scale, "zoom frames");
  }
  if (value.cursor) fields(value.cursor, "kind token");
  if (value.weather)
    fields(value.weather, "kind sx sy count enabled persistent filled depth layer live rainTick flight");
  if (value.route) {
    fields(value.route, "g pick flags stack trail preview");
    if (value.route.trail) fields(value.route.trail, "id value");
    for (const frame of value.route.stack) fields(frame, "scene idx pick");
  }
  for (const line of value.history ?? []) fields(line, "speaker text voice stop");
  for (const [key, cue] of Object.entries(value.sound ?? {}))
    fields(
      cue,
      key === "bgm"
        ? "url tail loop vol position"
        : key.startsWith("voice")
          ? "url loop vol position chr savedVolume"
          : "url loop vol position",
    );
  for (const item of [value.bg, value.filter, ...(value.bgStems ?? []), ...Object.values(value.sprites)])
    check(!item || !/[\\/:]/.test(item));
}

// Concurrent checks can reference the same scenario or history text.
// Keep in-flight requests scoped to one import, including response decoding.

export class SaveReads {
  private pending = new Map<string, Promise<unknown>>();
  private source: ValidationPort;
  constructor(open: OpenValidation) {
    this.source = open();
  }
  scriptBanks() {
    return new Set(["scripts/root", ...Object.values(this.source.locales ?? {})]);
  }
  cancel() {
    this.source.cancel();
  }
  read<T>(path: string, decode: (source: ValidationPort) => Promise<T>) {
    let task = this.pending.get(path);
    if (!task) {
      task = decode(this.source);
      this.pending.set(path, task);
    }
    return task as Promise<T>;
  }
}
export function createValidation(open: OpenValidation) {
  async function importSave(
    raw: string,
    scenes: string[],
    cache = new Map<string, Scenario>(),
    scripts = new Map<string, string[]>(),
    reads = new SaveReads(open),
  ): Promise<SaveBlob> {
    check(raw.length <= 1024 * 1024);
    const file = JSON.parse(raw);
    if (file?.format !== "wa2-web" || file.version !== 1 || !isSave(file.save))
      throw new Error("存档格式无效或版本不兼容");
    const save: SaveBlob = file.save;
    fields(file, "format version save");
    const getProgram = async (scene: string): Promise<Scenario> => {
      if (!scenes.includes(scene)) throw new Error("未知场景");
      const hit = cache.get(scene);
      if (hit) return hit;
      const path = "data/scenario/" + scene + ".json";
      const program = await reads.read(path, (r) => r.readProgram(path));
      cache.set(scene, program);
      return program;
    };
    const validateStop = async (point: SaveBlob, row?: HistoryLine) => {
      if ("lang" in point) delete point.lang;
      const legacy = point.scope !== "root";
      if (legacy) {
        point.scope = "root";
        delete point.readOffset;
      }
      validateFields(point);
      const program = await getProgram(point.scene);
      const route = point.route;
      if (!route) return;
      point.idx = resumeIndex(point, program);
      const op = program.ops[point.idx];
      point.cursor = cursorAt(op);
      if (op.t === "choice" && !op.options.some((option) => available(option, route)))
        throw new Error("分支状态与当前剧本不兼容");
      const oldSpeaker = point.speaker ?? 0;
      const speaker = resumeSpeaker(point, program, point.idx);
      if (speaker !== oldSpeaker) point.speaker = speaker;
      await validateReturnStack(point, route, program, point.idx, async (callee, scene) => {
        const caller = await getProgram(scene);
        return caller.ops.flatMap((op, i) =>
          op.t === "call" && op.scene === callee ? [{ scene, idx: i + 1, label: op.label }] : [],
        );
      });
      if (!row && point.paragraph === undefined && point.readOffset === undefined) return;
      if (op.t === "choice" && legacy && row) {
        // The old history stored only the displayed answer, not its option ID.
        delete row.stop;
        return;
      }
      // History can span language changes. Match the complete row in one
      // bank and only fetch alternate text if the primary did not match.
      let validParagraph = false;
      let matchedClampedRow = false;
      for (const bank of reads.scriptBanks()) {
        const path = "data/" + bank + "/" + point.scene + ".txt";
        let tokens = scripts.get(path);
        if (!tokens) {
          tokens = await reads.read(path, async (r) => (await r.readScript(path)).split(","));
          scripts.set(path, tokens);
        }
        if (op.t === "choice") {
          check(row);
          if (
            op.options.some(
              (o) => available(o, route) && row.text === "▶ " + choiceLabel(tokens[o.token]).text,
            )
          )
            return;
          continue;
        }
        check(op.t === "line");
        const page = program.pages?.[point.idx];
        const index = point.paragraph ?? 0;
        const { parts, paragraph, current } = paragraphAt(tokens[op.token], page?.novel, index);
        const clamped = index !== paragraph;
        if (!clamped) validParagraph = true;
        if (point.readOffset !== undefined) {
          check(page?.novel);
          const before = page.before.map((t) => tokens[t]).join("");
          if (point.readOffset > dialogue(before + parts.slice(0, paragraph + 1).join(""), true).text.length)
            continue;
        }
        if (!row) {
          if (!clamped) return;
          continue;
        }
        const text = cleanText(current);
        if (legacy) {
          check(!clamped);
          row.text = text;
          row.speaker = cleanText(tokens[speaker]) || null;
          point.label = text.slice(0, 48);
          return;
        }
        if (row.speaker !== (cleanText(tokens[oldSpeaker]) || null)) continue;
        // The old Chinese patch substituted 隙 for 罅 in this one narration.
        // Match the entire previous line, never a substring of imported text.
        if (
          point.scene === "3103" &&
          op.token === 473 &&
          paragraph === 0 &&
          oldSpeaker === 0 &&
          row.text !== text &&
          row.text === text.replace("之间的罅隙", "之间的隙隙")
        ) {
          if (point.label === row.text.slice(0, 48)) point.label = text.slice(0, 48);
          row.text = text;
        }
        if (row.text !== text) continue;
        if (speaker !== oldSpeaker) row.speaker = cleanText(tokens[speaker]) || null;
        if (!clamped) return;
        // A translated row may keep the original rewind cursor. That
        // cursor must still exist in at least one installed bank.
        matchedClampedRow = true;
      }
      check(validParagraph && matchedClampedRow);
    };
    await validateStop(save);
    for (const row of save.history ?? []) if (row.stop) await validateStop(row.stop, row);
    check(isSave(save));
    return save;
  }

  return { importSave };
}
