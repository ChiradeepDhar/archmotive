import { createHash } from "node:crypto";
const configured = process.env.VITE_ACADEMY_CONTENT_URL;
if (!configured)
  throw new Error(
    "Set ACADEMY_CONTENT_URL to the published course CDN before deploying this frontend.",
  );
const base = new URL(configured.replace(/\/+$/, "") + "/");
if (
  base.protocol !== "https:" ||
  base.username ||
  base.password ||
  base.search ||
  base.hash
)
  throw new Error("Invalid academy content URL");
const response = await fetch(new URL("catalog.json", base), {
  signal: AbortSignal.timeout(15000),
  redirect: "error",
});
if (!response.ok) throw new Error("Academy catalog is unavailable");
const catalog = await response.json();
if (
  catalog.schemaVersion !== 1 ||
  !Array.isArray(catalog.lessons) ||
  !catalog.lessons.length
)
  throw new Error("Academy catalog is incompatible or empty");
for (const slug of ["request-journey", "url-shortener", "parking-lot", "ticket-booking", "distributed-messaging"])
  if (!catalog.lessons.some((l) => l.slug === slug))
    throw new Error(`Required lesson missing: ${slug}`);
if(!Array.isArray(catalog.problems)||catalog.problems.filter(p=>p.status==='reference').length<4)throw new Error('Publish the academy pilot content before this frontend.');
const pending = [...catalog.lessons,...(catalog.templates??[])];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (pending.length) {
      const lesson = pending.shift();
      if (!lesson) break;
      if (
        !/^[a-f0-9]{64}$/.test(lesson.sha256) ||
        lesson.path !== `assets/${lesson.sha256}.json`
      )
        throw new Error("Invalid course asset reference");
      const asset = await fetch(new URL(lesson.path, base), {
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      });
      if (!asset.ok) throw new Error(`Lesson unavailable: ${lesson.slug}`);
      const body = await asset.text();
      if (createHash("sha256").update(body).digest("hex") !== lesson.sha256)
        throw new Error(`Lesson hash mismatch: ${lesson.slug}`);
    }
  }),
);
console.log(`Verified ${catalog.lessons.length} published academy lessons.`);
