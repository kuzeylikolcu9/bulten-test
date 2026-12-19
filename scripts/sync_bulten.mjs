import fs from "node:fs";

const SOURCE_URL = "https://cdnbulten.nesine.com/api/bulten/getprebultenfull";
const OUTPUT_FILE = "maclar.json";

const OUTRIGHT_KEYWORDS = [
  "şampiyon",
  "champion",
  "kazanır",
  "küme",
  "gol kral",
  "tur atlar",
  "grup birincisi",
  "sezon sonu",
  "toplam puan",
  "kim olur",
  "kim bitirir",
  "lider bitirir",
  "finalist",
  "derece"
];

function normText(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u")
    .replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
    .replace(/\b(fc|sc|cf|fk|sk|afc|u19|u21|u23|reserves|bld|belediyespor|spor)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseTeams(name) {
  const clean = String(name || "").trim();
  if (!clean) return { home: null, away: null };
  for (const sep of [" - ", " vs ", " – ", " — ", " v "]) {
    if (clean.includes(sep)) {
      const [h, a] = clean.split(sep).map((s) => s.trim());
      if (h && a) return { home: h, away: a };
    }
  }
  return { home: null, away: null };
}

function isOutrightEvent(item) {
  if (!item || typeof item !== "object") return true;
  if (item.TYPE === -1 || item.GT === -1) return true;

  const rawName = String(item.ENN ?? item.N ?? "").trim();
  const lower = rawName.toLowerCase();
  if (rawName.includes("?") || OUTRIGHT_KEYWORDS.some((kw) => lower.includes(kw))) {
    return true;
  }

  const msa = Array.isArray(item.MSA) ? item.MSA : [];
  const hasOutrightMarket = msa.some((m) => {
    const mn = String(m?.MN ?? "").toLowerCase();
    return mn.includes("şampiyon") || mn.includes("kim olur");
  });
  if (hasOutrightMarket && !parseTeams(rawName).home) return true;

  return false;
}

function toTrDate(ts, rawDate) {
  if (typeof ts === "number" && Number.isFinite(ts)) {
    const d = new Date(ts > 1e12 ? ts : ts * 1000);
    const parts = new Intl.DateTimeFormat("tr-TR", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value;
    return {
      tarih_tr: `${get("year")}-${get("month")}-${get("day")}`,
      saat_tr: `${get("hour")}:${get("minute")}`
    };
  }
  const m = String(rawDate || "").trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return { tarih_tr: m ? `${m[3]}-${m[2]}-${m[1]}` : null, saat_tr: null };
}

function extractMarkets(item) {
  const markets = [];

  const pushMarketList = (arr, source) => {
    if (!Array.isArray(arr)) return;
    for (const m of arr) {
      if (!m || typeof m !== "object") continue;
      const secenekler = Array.isArray(m.OCA)
        ? m.OCA.map((o) => ({
            no: o?.N ?? null,
            ad: o?.ON ?? null,
            oran: o?.O ?? null
          }))
        : [];

      markets.push({
        kaynak: source,
        id: m.ID ?? null,
        pazar_no: m.NO ?? null,
        pazar: m.MN ?? null,
        tur: m.MT ?? null,
        mbs: m.MBS ?? null,
        secenekler
      });
    }
  };

  pushMarketList(item.MSA, "MSA");
  pushMarketList(item.MA, "MA");

  return markets;
}

function buildLeagueMap(sg) {
  const map = new Map();
  const la = Array.isArray(sg.LA) ? sg.LA : [];
  for (const row of la) {
    if (!row || typeof row !== "object") continue;
    const lid = row.LID ?? row.ID;
    const name = row.N ?? row.NAME;
    if (lid != null && name) {
      map.set(String(lid), String(name).trim());
    }
  }
  return map;
}

async function run() {
  const res = await fetch(SOURCE_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Accept": "application/json, text/plain, */*",
      "Referer": "https://www.nesine.com/",
      "Origin": "https://www.nesine.com"
    }
  });
  if (!res.ok) throw new Error(`HTTP error: ${res.status}`);

  const data = await res.json();
  const sg = data?.sg ?? {};
  const rawEvents = Array.isArray(sg.EA) ? sg.EA : [];
  const leagueMap = buildLeagueMap(sg);

  const matches = rawEvents
    .filter((item) => !isOutrightEvent(item))
    .map((item) => {
      const rawName = String(item.ENN ?? item.N ?? "").trim();
      const teams = parseTeams(rawName);
      const ev_sahibi = item.HN ?? item.HOME ?? teams.home ?? null;
      const deplasman = item.AN ?? item.AWAY ?? teams.away ?? null;
      const dt = toTrDate(item.ESD, item.D);
      const saat_tr = dt.saat_tr ?? (item.T ? String(item.T).trim() : null);

      const lc = item.LC ?? null;
      const lig = (lc != null ? leagueMap.get(String(lc)) : null) ?? item.LN ?? null;
      const pazarlar = extractMarkets(item);

      return {
        id: item.EV ?? item.C ?? null,
        kod: item.C ?? null,
        lig_kodu: lc,
        lig,
        tarih_tr: dt.tarih_tr,
        saat_tr,
        ev_sahibi,
        deplasman,
        anahtar:
          dt.tarih_tr && ev_sahibi && deplasman
            ? `${dt.tarih_tr}|${normText(ev_sahibi)}|${normText(deplasman)}`
            : null,
        pazar_sayisi: pazarlar.length,
        oranlar: pazarlar
      };
    })
    .filter((m) => m.ev_sahibi && m.deplasman);

  const oranli = matches.filter((m) => m.pazar_sayisi > 0).length;
  const output = {
    updatedAt: new Date().toISOString(),
    drawNo: sg.drawNo ?? null,
    count: matches.length,
    oranli_mac_sayisi: oranli,
    matches
  };

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2), "utf8");
  console.log("Maç sayısı:", matches.length, "| Oranlı maç:", oranli);
}

run().catch((err) => {
  console.error("Hata:", err);
  process.exit(1);
});
