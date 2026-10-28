import { useEffect, useRef, useState } from "react";
import { COPY_NOTICE, InAppClipboard, isPrintOrSaveShortcut, isPrintScreen, watermarkText } from "@/app/protect";
import { Button } from "@/ui/kit";
import { pasteIntoFocusedEditor } from "./CodeEditor";

type Cover = "blur" | "hidden" | "printscreen" | null;

/**
 * Workspace content protection while mounted (src/app/protect.ts explains its limits):
 * copying stays inside the workspace, printing comes out blank, Print Screen and leaving the
 * window cover the screen, and a faint watermark names the account.
 */
export function Protection({ userId, announce }: { userId: string | null; announce: (message: string) => void }) {
  const [cover, setCover] = useState<Cover>(() => (document.visibilityState === "hidden" ? "hidden" : null));
  const clip = useRef(new InAppClipboard());
  const announceRef = useRef(announce);
  announceRef.current = announce;
  useWatermark(watermarkText(userId, new Date(), safeLocalStorage()));

  useEffect(() => {
    const kept = clip.current;
    const root = document.documentElement;
    root.classList.add("am-protecting");

    // Copy and cut: whoever filled the clipboard (Monaco does, for the editor), keep the text here.
    const onCopy = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      const el = document.activeElement;
      const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null;
      const text = e.defaultPrevented
        ? e.clipboardData.getData("text/plain")
        : field
          ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)
          : (window.getSelection()?.toString() ?? "");
      e.clipboardData.clearData();
      e.clipboardData.setData("text/plain", kept.copy(text));
      e.preventDefault();
    };
    // A paste of our notice inserts the kept text instead. Anything else pastes normally.
    const onPaste = (e: ClipboardEvent) => {
      const text = kept.paste(e.clipboardData?.getData("text/plain") ?? "");
      if (text === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const el = document.activeElement;
      if (pasteIntoFocusedEditor(text)) return;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) document.execCommand("insertText", false, text);
    };
    const outsideEditor = (e: Event) => !(e.target instanceof Element && e.target.closest(".monaco-editor"));
    const onContextMenu = (e: MouseEvent) => outsideEditor(e) && e.preventDefault();
    const onDragStart = (e: DragEvent) => outsideEditor(e) && e.preventDefault();
    let printTimer = 0;
    const onKeyUp = (e: KeyboardEvent) => {
      if (!isPrintScreen(e)) return;
      void navigator.clipboard?.writeText(COPY_NOTICE).catch(() => undefined);
      setCover("printscreen");
      window.clearTimeout(printTimer);
      printTimer = window.setTimeout(() => setCover((c) => (c === "printscreen" ? null : c)), 1500);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPrintOrSaveShortcut(e)) return;
      e.preventDefault();
      announceRef.current(e.key.toLowerCase() === "p" ? "Printing is disabled in workspaces." : "Your work saves automatically.");
    };
    const onBlur = () => setCover((c) => c ?? "blur");
    const onFocus = () => setCover((c) => (c === "blur" || c === "hidden" ? null : c));
    const onVisibility = () => {
      if (document.visibilityState === "hidden") setCover("hidden");
      else if (document.hasFocus()) setCover((c) => (c === "hidden" ? null : c));
    };

    // Monaco's context-menu Copy and Paste can go through the async Clipboard API instead of events.
    const cb = navigator.clipboard as Clipboard | undefined;
    const write = cb?.writeText?.bind(cb);
    const read = cb?.readText?.bind(cb);
    if (cb && write) cb.writeText = (text: string) => write(kept.copy(text));
    if (cb && read) cb.readText = async () => kept.paste(await read()) ?? (await read());

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("dragstart", onDragStart);
    document.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      root.classList.remove("am-protecting");
      kept.clear();
      window.clearTimeout(printTimer);
      // The originals live on Clipboard.prototype; removing the overrides restores them.
      if (cb) delete (cb as { writeText?: unknown }).writeText;
      if (cb) delete (cb as { readText?: unknown }).readText;
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("dragstart", onDragStart);
      document.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  return cover ? <Shield onContinue={() => setCover(null)} /> : null;
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const TILES = 48;

/**
 * Faint, tiled, never interactive. It lives outside React's tree so that, if it is removed or
 * altered in the page, it can simply be put back.
 */
function useWatermark(text: string) {
  useEffect(() => {
    let el: HTMLDivElement | null = null;
    const make = () => {
      watch.disconnect();
      el = document.createElement("div");
      el.className = "am-watermark";
      el.setAttribute("aria-hidden", "true");
      for (let i = 0; i < TILES; i++) el.appendChild(document.createElement("span")).textContent = text;
      document.body.appendChild(el);
      watch.observe(document.body, { childList: true });
      watch.observe(el, { attributes: true, childList: true, subtree: true, characterData: true });
    };
    const watch = new MutationObserver(() => {
      if (el?.isConnected && !el.getAttribute("style") && el.className === "am-watermark" && el.childElementCount === TILES) return;
      el?.remove();
      make();
    });
    make();
    return () => {
      watch.disconnect();
      el?.remove();
    };
  }, [text]);
}

function Shield({ onContinue }: { onContinue: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.querySelector("button")?.focus();
  }, []);
  return (
    <div ref={panel} className="am-shield fixed inset-0 z-[45] flex items-center justify-center bg-panel p-6" role="dialog" aria-modal="true" aria-labelledby="am-shield-title">
      <div className="max-w-sm text-center">
        <h2 id="am-shield-title" className="text-base font-semibold">
          Workspace paused
        </h2>
        <p className="mt-2 text-sm text-muted">The workspace is hidden while this window isn't in focus. Your work is saved.</p>
        <Button variant="primary" className="mt-4" onClick={onContinue}>
          Continue
        </Button>
      </div>
    </div>
  );
}
