import { mkdir, cp, writeFile, rm, readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
try {
  process.loadEnvFile(".env.local");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const defaults = JSON.parse(await readFile("public/config.json", "utf8"));
const supabaseUrl = process.env.SUPABASE_URL ?? defaults.supabaseUrl;
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? defaults.supabaseKey;
if (!supabaseUrl || !supabaseKey)
  throw Error("Cần cấu hình cả SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY.");
if (supabaseKey && !supabaseKey.startsWith("sb_publishable_"))
  throw Error("Chỉ sử dụng publishable key trong bản frontend.");
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl))
  throw Error("SUPABASE_URL không hợp lệ.");
const output = resolve(root, "dist");
if (dirname(output) !== root) throw Error("Thư mục build không hợp lệ.");
await rm(output, { recursive: true, force: true });
await mkdir("dist/vendor", { recursive: true });
await cp("public", "dist", {
  recursive: true,
  filter: (source) => resolve(source) !== resolve(root, "public/data"),
});
await cp("node_modules/leaflet/dist", "dist/vendor/leaflet", {
  recursive: true,
});
await cp("node_modules/@supabase/supabase-js/dist/umd/supabase.js", "dist/vendor/supabase.js");
await cp("node_modules/qrcode-generator/dist/qrcode.mjs", "dist/vendor/qrcode.js");
await writeFile(
  "dist/config.json",
  JSON.stringify({ supabaseUrl, supabaseKey }),
);
for (const page of ["index", "admin"]) {
  const path = `dist/${page}.html`;
  const html = await readFile(path, "utf8");
  const config = JSON.stringify({ supabaseUrl, supabaseKey }).replaceAll("<", "\\u003c");
  const modules = page === "index"
    ? ["routing", "data-service", "live-sync", "entrances", "location", "simulation", "directions", "route-explanation", "motion"]
    : ["routing", "data-service", "live-sync"];
  const preload = modules.map(name => `<link rel="modulepreload" href="js/${name}.js" />`).join("\n    ");
  const startup = `<script>
      window.mapConfig = ${config};
      window.initialCampus = fetch(window.mapConfig.supabaseUrl + "/rest/v1/map_settings?id=eq.campus&select=data,updated_at", {
        headers: { apikey: window.mapConfig.supabaseKey },
        cache: "no-store", signal: AbortSignal.timeout(15000)
      }).catch(() => null);
    </script>
    ${preload}`;
  await writeFile(path, html.replace("</title>", "</title>\n    " + startup)
    .replace('<script defer src="vendor/supabase.js"></script>', ""));
}
console.log("Built dist. Map dataset is loaded from Supabase.");
