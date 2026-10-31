// Pre-deploy check of the published academy (production only, run by ci.yml), and the live
// regression test for lesson privacy:
//   1. the public catalog is reachable, compatible and contains the required lessons;
//   2. lesson and template bodies are NOT anonymously readable from the content site. They are
//      private (migration 0013) and reach signed-in learners only through academy_asset().
const configured = process.env.VITE_ACADEMY_CONTENT_URL;
if (!configured)
  throw new Error(
    "Set ACADEMY_CONTENT_URL to the published course catalog before deploying this frontend.",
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
const get = (path) =>
  fetch(new URL(path, base), {
    signal: AbortSignal.timeout(15000),
    redirect: "error",
    credentials: "omit",
  });

const response = await get("catalog.json");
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
if (!Array.isArray(catalog.problems) || catalog.problems.filter((p) => p.status === "reference").length < 4)
  throw new Error("Publish the academy pilot content before this frontend.");
const withPreview = catalog.lessons.filter((l) => l.preview && Array.isArray(l.preview.paragraphs)).length;
if (withPreview !== catalog.lessons.length)
  throw new Error(`Only ${withPreview} of ${catalog.lessons.length} lessons have a public preview; publish the current academy build.`);

// Every body path in the catalog must fail anonymously (404 from the catalog-only site).
const exposed = [];
for (const entry of [...catalog.lessons, ...(catalog.templates ?? [])]) {
  if (!/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error("Invalid course asset reference");
  const r = await get(entry.path);
  if (r.ok) exposed.push(entry.slug ?? entry.id);
  await r.body?.cancel();
}
if (exposed.length)
  throw new Error(`Lesson bodies are publicly readable from ${base.origin}: ${exposed.slice(0, 5).join(", ")}${exposed.length > 5 ? "…" : ""}. Deploy the catalog-only academy build first.`);
console.log(`Verified the public academy catalog (${catalog.lessons.length} lessons with previews); no lesson body is publicly readable.`);
