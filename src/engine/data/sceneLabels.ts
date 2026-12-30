import { extraChapter } from "../core/extras.ts";

// IC has no calendar opcodes. Keep the precision of its time cues.
const introductory: Record<string, string> = {
  "1001": "序章",
  "1002": "10月",
  "1003": "10月",
  "1004": "10月",
  "1005": "10月下旬",
  "1006": "11月中旬",
  "1007": "11月 · 学园祭前",
  "1008": "11月 · 学园祭",
  "1009": "11月末",
  "1010": "12月",
  "1010_020": "12月 · 寒假前",
  "1010_030": "12月24日",
  "1010_040": "12月下旬",
  "1010_050": "12月下旬",
  "1010_060": "12月下旬",
  "1010_070": "12月下旬",
  "1011": "1月",
  "1011_020": "2月",
  "1011_030": "2月",
  "1012": "2月14日",
  "1012_020": "2月下旬",
  "1012_030": "毕业季",
  "1012_030_2": "毕业季",
  "1013": "终章",
};

// First calendar cue (MMDD) indexed from scene xx01. Zero denotes an
// undated chapter. 2501 and 3901 continue directly from 2019 and 3016.
const calendars: Record<string, readonly number[]> = {
  20: [
    1124, 1126, 1201, 1203, 1205, 1206, 1208, 1210, 1211, 1213, 1214, 1215, 1217, 1218, 1219, 1220, 1221,
    1222, 1224, 1226, 1228, 1229, 1230, 1231, 227, 113, 121, 124, 125, 211, 214, 228, 1224,
  ],
  23: [
    1225, 1226, 1231, 110, 111, 115, 121, 122, 124, 127, 131, 204, 210, 214, 216, 218, 219, 221, 222, 301,
    314, 0,
  ],
  24: [1225, 1225, 104, 111, 122, 124, 126, 210, 223, 226, 228, 0, 111],
  25: [1225, 1227, 1231, 105, 107, 112, 115, 116, 121, 124, 130, 210, 214, 215, 218, 227, 0],
  30: [
    1207, 1214, 1223, 1228, 1231, 104, 106, 107, 111, 114, 115, 116, 120, 126, 128, 128, 130, 131, 202, 204,
    206, 208, 209, 0,
  ],
  31: [209, 214, 216, 217, 218, 222, 223, 226, 229, 323, 0],
  32: [214, 215, 217, 218, 220, 221, 222, 223, 224, 229, 308],
  39: [129, 201, 206, 214, 215, 219, 222, 229, 0],
};
const routes: Record<string, string> = {
  23: "小春线",
  24: "千晶线",
  25: "麻理线",
  31: "和纱线",
  32: "雪菜线",
  39: "浮气线",
};

export function sceneLabel(id: string) {
  const base = id.slice(0, 4);
  if (id.startsWith("1")) return introductory[id] ?? introductory[base] ?? "本篇";
  if (id.startsWith("5")) return extraChapter(id)?.chapter ?? "短篇";
  const prefix = id.slice(0, 2);
  const route = routes[prefix] ?? (base >= "2026" && base <= "2033" ? "雪菜线" : "");
  // Both subroutines run after the second calendar card in 3014.
  const date = id.startsWith("3014_") ? 127 : calendars[prefix]?.[Number(base.slice(2)) - 1];
  const label = date ? Math.floor(date / 100) + "月" + (date % 100) + "日" : date === 0 ? "终章" : "本篇";
  return route ? route + " · " + label : label;
}
