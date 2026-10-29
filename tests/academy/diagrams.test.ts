// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import mermaid from "mermaid";
import { sanitizeDiagram } from "@/system-design/components/MermaidDiagram";
describe("academy diagrams", () => {
  it("supports the reader's sequence, class, state, ER and flow diagram formats", async () => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      htmlLabels: false,
    });
    for (const source of [
      "sequenceDiagram\n Client->>Service: request",
      "classDiagram\n class Ticket",
      "stateDiagram-v2\n [*] --> Active",
      "erDiagram\n CUSTOMER ||--o{ BOOKING : creates",
    ]) {
      expect(await mermaid.parse(source)).toBeTruthy();
    }
    expect(
      await mermaid.parse("flowchart LR\n Client --> Service --> Database"),
    ).toBeTruthy();
  });
  it("removes script, event handlers, links and foreign HTML from SVG exports", () => {
    const safe = sanitizeDiagram(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="evil()"><script>evil()</script><a href="https://evil.example"><text>Click</text></a><foreignObject><img src="x" onerror="evil()"/></foreignObject><path d="M0 0L10 10"/></svg>',
    );
    expect(safe).not.toMatch(/onload|onerror|<script|foreignObject|href|<a\b/);
    expect(safe).toContain("<path");
  });
});
