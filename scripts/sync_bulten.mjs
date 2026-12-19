import fs from "node:fs";

const SOURCE_URL = "https://cdnbulten.nesine.com/api/bulten/getprebultenfull";
const OUTPUT_PATH = "maclar.json";

function findMatchArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  for (const key of ["data", "events", "matches", "bulten", "items", "sg", "SG"]) {
    const val = payload[key];
    if (Array.isArray(val) && val.length > 0) return val;
    if (val && typeof val === "object") {
      for (const sub of ["events", "matches", "list", "items"]) {
        if (Array.isArray(val[sub]) && val[sub].length > 0) return val[sub];
      }
    }
  }
  return [];
}

async function run() {
  const res = await fetch(SOURCE_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      "Accept": "application/json, text/plain, */*"
    }
  });

  console.log("HTTP Status:", res.status);
  const rawText = await res.text();
  console.log("Body length:", rawText.length);
  console.log("Body preview:", rawText.slice(0, 300));

  if (!res.ok) return;

  let json;
  try {
    json = JSON.parse(rawText);
  } catch {
    console.log("JSON parse edilemedi (muhtemel HTML/WAF/engel).");
    return;
  }

  const rows = findMatchArray(json);
  console.log("Bulunan kayıt sayısı:", rows.length);

  if (rows.length === 0) return;

  const sample = rows.slice(0, 50).map((item, idx) => ({
    id: String(item?.id ?? item?.eventId ?? item?.code ?? idx),
    raw_keys: Object.keys(item || {}).slice(0, 12),
    sample_item: item
  }));

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(sample, null, 2), "utf8");
  console.log("maclar.json test verisiyle güncellendi.");
}

run().catch(err => {
  console.error("Test hatası:", err.message);
});
