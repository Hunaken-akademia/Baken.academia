// 文字の大きさ（☰メニュー）。この端末だけに覚える。Tailwind の大きさは rem なので、html の文字サイズを変えると全体が変わる。
export const FONT_SCALES = [{ key: "normal", label: "標準", size: "100%" }, { key: "large", label: "大", size: "112.5%" }, { key: "xlarge", label: "特大", size: "125%" }] as const;
export type FontScale = (typeof FONT_SCALES)[number]["key"];
const KEY = "rein-font-scale";
export function readFontScale(): FontScale {
  try { const saved = window.localStorage.getItem(KEY); return FONT_SCALES.some(scale => scale.key === saved) ? saved as FontScale : "normal"; } catch { return "normal"; }
}
export function applyFontScale(scale: FontScale, save = false) {
  document.documentElement.style.fontSize = FONT_SCALES.find(item => item.key === scale)?.size ?? "100%";
  if (save) try { window.localStorage.setItem(KEY, scale); } catch { /* 保存できない端末では、開いている間だけ */ }
}
