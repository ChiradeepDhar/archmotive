import { AcademyProvider } from "./state";
import { AcademyContentProvider } from "./ContentProvider";
import AcademyShell from "./AcademyShell";
import "./academy.css";
import "./academy-shell.css";
import "./pilot.css";
export default function Academy() {
  return (
    <AcademyProvider>
      <AcademyContentProvider>
        <AcademyShell />
      </AcademyContentProvider>
    </AcademyProvider>
  );
}
