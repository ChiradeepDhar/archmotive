import { useEffect, useState } from "react";
import { useApp } from "@/app/AppContext";

// Derive appearance from preferences directly, rather than reading a DOM attribute
// that AppProvider updates after rendering. This keeps the editor and toggle in sync.
export function useDarkTheme() {
  const { prefs } = useApp();
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return prefs.theme === "system" ? systemDark : prefs.theme === "dark";
}
