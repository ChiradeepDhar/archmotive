// Workspace content protection: the decisions, without the DOM (src/workspace/Protection.tsx wires them).
//
// This deters copying and casual screenshots of exercises and solutions. It is not a security
// boundary: no web page can stop an OS screenshot shortcut, a phone camera or the browser's
// developer tools. The watermark makes such captures traceable to an account, and answer keys
// stay on the server (reveal_solution()).

export const COPY_NOTICE = "Copying is disabled in Archmotive workspaces.";
export const PRINT_NOTICE = "Printing is disabled in Archmotive workspaces.";

/**
 * Copy and paste inside the workspace keep working, but nothing leaves it: a copy keeps the text
 * here and puts a notice on the system clipboard; a paste of that notice inserts the kept text.
 * Text copied from elsewhere pastes normally.
 */
export class InAppClipboard {
  private text: string | null = null;

  /** Keeps the copied text and returns what the system clipboard gets instead. */
  copy(text: string): string {
    this.text = text;
    return COPY_NOTICE;
  }

  /** On paste: the kept text when the system clipboard holds the notice, or null to let the paste through. */
  paste(system: string): string | null {
    return system.trim() === COPY_NOTICE && this.text !== null ? this.text : null;
  }

  clear() {
    this.text = null;
  }
}

/** Print Screen arrives as keyup only on Windows; some keyboards report it by code. */
export const isPrintScreen = (e: { key?: string; code?: string }) => e.key === "PrintScreen" || e.code === "PrintScreen";

/** Ctrl/⌘+P (print) and Ctrl/⌘+S (save page): the workspace saves itself, and printing is blank. */
export const isPrintOrSaveShortcut = (e: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }) =>
  !!(e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "p" || e.key === "P" || e.key === "s" || e.key === "S");

const GUEST_KEY = "am.watermarkGuest";

/**
 * The watermark text: a short account code and the date, never the email, so a shared capture
 * is traceable without exposing the person's address. Guests get a random per-browser code.
 */
export function watermarkText(userId: string | null, now: Date, storage: Pick<Storage, "getItem" | "setItem"> | null): string {
  let code = userId ? userId.replace(/-/g, "").slice(0, 8) : null;
  if (!code) {
    try {
      code = storage?.getItem(GUEST_KEY) ?? null;
      if (!code) {
        code = `guest-${Math.random().toString(36).slice(2, 8)}`;
        storage?.setItem(GUEST_KEY, code);
      }
    } catch {
      code = "guest";
    }
  }
  return `Archmotive · ${code} · ${now.toISOString().slice(0, 10)}`;
}
