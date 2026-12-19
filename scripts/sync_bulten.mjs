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

function isMatchEvent(item) {
  if (!item || typeof item !== "object") return false;
  if (item.TYPE === -1 || item.GT === -1) return false;

  const rawName = String(item.ENN ?? item.N ?? "").trim();
  const lower = rawName.toLowerCase();
  if (rawName.includes("?") || OUTRIGHT_KEYWORDS.some((kw) => lower.includes(kw))) {
    return false;
  }

  const teams = parseTeams(rawName);
  const home = item.HN ?? item.HOME ?? teams.home;
  const away = item.AN ?? item.AWAY ?? teams.away;

  return Boolean(home && away);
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

function collectCandidateIdValues(row) {
  const ids = new Set();
  const walk = (obj, depth = 0) => {
    if (!obj || typeof obj !== "object" || depth > 2) return;
    for (const [k, v] of Object.entries(obj)) {
      if (["EV", "EVID", "EVENT_ID", "eventId", "MATCH_ID", "matchId", "C", "ID"].includes(k)) {
        if (typeof v === "string" || typeof v === "number") ids.add(String(v));
      } else if (v && typeof v === "object" && !Array.isArray(v)) {
        walk(v, depth + 1);
      }
    }
  };
  walk(row);
  return [...ids];
}

function buildAllMarketsIndex(sg) {
  const byEvent = new Map();
  const arraySummary = {};

  for (const [arrKey, val] of Object.entries(sg)) {
    if (!Array.isArray(val)) continue;
    arraySummary[arrKey] = {
      len: val.length,
      sampleKeys: val[0] && typeof val[0] === "object" ? Object.keys(val[0]).slice(0, 12) : []
    };
    if (arrKey === "EA" || val.length === 0) continue;

    for (const row of val) {
      if (!row || typeof row !== "object") continue;
      const ids = collectCandidateIdValues(row);
      if (ids.length === 0) continue;

      const marketCode = String(
        row.MKT ?? row.MT ?? row.MARKET_ID ?? row.MARKET ?? row.TYPE ?? row.GT ?? arrKey
      );

      for (const id of ids) {
        const bucket = byEvent.get(id) ?? {};
        bucket[marketCode] = bucket[marketCode] ?? [];
        bucket[marketCode].push({ kaynak_dizi: arrKey, ...row });
        byEvent.set(id, bucket);
      }
    }
  }

  return { byEvent, arraySummary };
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
  const { byEvent, arraySummary } = buildAllMarketsIndex(sg);

  console.log("SG dizileri:", JSON.stringify(arraySummary));

  const matches = rawEvents.filter(isMatchEvent).map((item) => {
    const id = item.EV ?? item.C ?? null;
    const rawName = String(item.ENN ?? item.N ?? "").trim();
    const teams = parseTeams(rawName);
    const ev_sahibi = item.HN ?? item.HOME ?? teams.home;
    const deplasman = item.AN ?? item.AWAY ?? teams.away;
    const dt = toTrDate(item.ESD, item.D);
    const saat_tr = dt.saat_tr ?? (item.T ? String(item.T).trim() : null);

    const keys = [item.EV, item.C, item.ID].filter((x) => x != null).map(String);
    let oranlar = null;
    for (const k of keys) {
      if (byEvent.has(k)) {
        oranlar = byEvent.get(k);
        break;
      }
    }

    return {
      id,
      tarih_tr: dt.tarih_tr,
      saat_tr,
      ev_sahibi,
      deplasman,
      anahtar: dt.tarih_tr ? `${dt.tarih_tr}|${normText(ev_sahibi)}|${normText(deplasman)}` : null,
      oranlar
    };
  });

  const oranli = matches.filter((m) => m.oranlar != null).length;
  const output = {
    updatedAt: new Date().toISOString(),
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
