import { describe, expect, it } from "vitest";
import { COPY_NOTICE, InAppClipboard, isPrintOrSaveShortcut, isPrintScreen, watermarkText } from "@/app/protect";

describe("in-app clipboard", () => {
  it("keeps copied text inside the workspace and gives the system clipboard a notice", () => {
    const clip = new InAppClipboard();
    expect(clip.copy("const seats = 4;")).toBe(COPY_NOTICE);
    expect(clip.paste(COPY_NOTICE)).toBe("const seats = 4;");
    // Some platforms add a trailing newline.
    expect(clip.paste(`${COPY_NOTICE}\n`)).toBe("const seats = 4;");
  });

  it("lets text copied elsewhere paste normally", () => {
    const clip = new InAppClipboard();
    clip.copy("inside");
    expect(clip.paste("from another app")).toBeNull();
  });

  it("has nothing to paste before a copy, or after leaving the workspace", () => {
    const clip = new InAppClipboard();
    expect(clip.paste(COPY_NOTICE)).toBeNull();
    clip.copy("inside");
    clip.clear();
    expect(clip.paste(COPY_NOTICE)).toBeNull();
  });
});

describe("keys", () => {
  it("recognises Print Screen by key or code", () => {
    expect(isPrintScreen({ key: "PrintScreen" })).toBe(true);
    expect(isPrintScreen({ key: "Unidentified", code: "PrintScreen" })).toBe(true);
    expect(isPrintScreen({ key: "p" })).toBe(false);
  });

  it("intercepts print and save-page shortcuts only", () => {
    expect(isPrintOrSaveShortcut({ key: "p", ctrlKey: true })).toBe(true);
    expect(isPrintOrSaveShortcut({ key: "s", metaKey: true })).toBe(true);
    expect(isPrintOrSaveShortcut({ key: "p" })).toBe(false);
    expect(isPrintOrSaveShortcut({ key: "c", ctrlKey: true })).toBe(false);
    expect(isPrintOrSaveShortcut({ key: "p", ctrlKey: true, altKey: true })).toBe(false);
  });
});

describe("watermark", () => {
  const day = new Date(Date.UTC(2026, 9, 28, 12));
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it("shows a short account code and the date, never more of the id", () => {
    expect(watermarkText("3fa85f64-5717-4562-b3fc-2c963f66afa6", day, store())).toBe("Archmotive · 3fa85f64 · 2026-10-28");
  });

  it("gives a guest a stable per-browser code", () => {
    const s = store();
    const first = watermarkText(null, day, s);
    expect(first).toMatch(/^Archmotive · guest-[a-z0-9]{1,6} · 2026-10-28$/);
    expect(watermarkText(null, day, s)).toBe(first);
  });

  it("still renders when storage is unavailable", () => {
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => undefined };
    expect(watermarkText(null, day, broken)).toBe("Archmotive · guest · 2026-10-28");
  });
});
