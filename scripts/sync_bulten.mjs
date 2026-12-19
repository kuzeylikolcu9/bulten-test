import fs from "node:fs";

const SOURCE_URL = "https://cdnbulten.nesine.com/api/bulten/getprebultenfull";

async function run() {
  const res = await fetch(SOURCE_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Accept": "application/json, text/plain, */*",
      "Referer": "https://www.nesine.com/",
      "Origin": "https://www.nesine.com"
    }
  });

  if (!res.ok) {
    throw new Error(`HTTP error: ${res.status}`);
  }

  const data = await res.json();
  const sg = data?.sg ?? {};
  const rawEvents = Array.isArray(sg.EA) ? sg.EA : [];

  const matches = rawEvents.map((item) => ({
    id: item.EV ?? null,
    code: item.C ?? null,
    name: item.ENN ?? "",
    date: item.D ?? "",
    time: item.T ?? "",
    day: item.DAY ?? "",
    type: item.TYPE ?? null,
    gt: item.GT ?? null,
    startTimestamp: item.ESD ?? null,
    endTimestamp: item.ED ?? null
  }));

  const output = {
    updatedAt: new Date().toISOString(),
    drawNo: sg.drawNo ?? null,
    eventVersion: sg.eventVersion ?? null,
    marketVersion: sg.marketVersion ?? null,
    count: matches.length,
    matches
  };

  fs.writeFileSync("maclar.json", JSON.stringify(output, null, 2), "utf8");
  console.log("HTTP Status:", res.status);
  console.log("Bulunan kayıt sayısı:", matches.length);
}

run().catch((err) => {
  console.error("Hata:", err);
  process.exit(1);
});
