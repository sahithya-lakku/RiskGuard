#!/usr/bin/env node
// Runs many profiles through the live API and prints accuracy per platform.
//
//   npm run test:batch                                   (multi-platform sample, 240 profiles)
//   npm run test:batch -- --file ../ml-service/data/holdout_test.csv
//
// Env: API_URL (default http://localhost:3000), API_USER / API_PASS (default admin / admin123)
// Results are stored like any other analysis, so they appear in the admin dashboard.
const fs = require("fs");
const path = require("path");

const API = (process.env.API_URL || "http://localhost:3000").replace(/\/+$/, "");
const USER = process.env.API_USER || "admin";
const PASS = process.env.API_PASS || "admin123";
const argFile = process.argv.indexOf("--file");
const FILE = path.resolve(argFile > -1 ? process.argv[argFile + 1] : path.join(__dirname, "..", "..", "ml-service", "data", "sample_multi_platform_profiles.csv"));
const CHUNK = 500;

// Map Kaggle dataset column names onto the API's feature keys.
const DATASET_COLUMNS = {
    "profile pic": "profile_pic", "nums/length username": "nums_length_username", "fullname words": "fullname_words",
    "nums/length fullname": "nums_length_fullname", "name==username": "name_eq_username", "description length": "description_length",
    "external URL": "external_url", "#posts": "posts", "#followers": "followers", "#follows": "follows",
};

function parseCsv(text) {
    const rows = []; let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
            if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (c === '"') q = false;
            else field += c;
        } else if (c === '"') q = true;
        else if (c === ",") { row.push(field); field = ""; }
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") i++;
            row.push(field); field = "";
            if (row.some(v => v !== "")) rows.push(row);
            row = [];
        } else field += c;
    }
    row.push(field); if (row.some(v => v !== "")) rows.push(row);
    const [header, ...body] = rows;
    const keys = header.map(h => DATASET_COLUMNS[h.trim()] || h.trim());
    return body.map(r => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

const expectedLabel = p => {
    const v = String(p.expected ?? p.fake ?? "").toLowerCase();
    return v === "fake" || v === "1" ? "fake" : v === "genuine" || v === "0" ? "genuine" : null;
};

async function main() {
    const profiles = parseCsv(fs.readFileSync(FILE, "utf8"));
    console.log(`Loaded ${profiles.length} profiles from ${FILE}`);

    const login = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ usernameOrEmail: USER, password: PASS }) });
    const auth = await login.json();
    if (!login.ok) throw new Error(`Login failed: ${auth.error}`);

    const results = [];
    for (let i = 0; i < profiles.length; i += CHUNK) {
        const chunk = profiles.slice(i, i + CHUNK).map(p => ({ ...p, expected: expectedLabel(p) }));
        const r = await fetch(`${API}/api/analyze/batch`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.token}` }, body: JSON.stringify({ profiles: chunk }) });
        const j = await r.json();
        if (!r.ok) throw new Error(`Batch failed: ${j.error}`);
        if (j.errors.length) console.warn(`  ${j.errors.length} rows rejected, e.g. row ${j.errors[0].row}: ${j.errors[0].error}`);
        results.push(...j.results);
    }

    const table = {};
    for (const r of results) {
        const t = table[r.platform] ||= { platform: r.platform, profiles: 0, flagged: 0, high_risk: 0, labelled: 0, correct: 0, tp: 0, fp: 0, fn: 0 };
        t.profiles++;
        const predictedFake = r.risk_score >= 50;
        if (predictedFake) t.flagged++;
        if (r.risk_score >= 75) t.high_risk++;
        if (r.expected) {
            const isFake = r.expected === "fake";
            t.labelled++;
            if (isFake === predictedFake) t.correct++;
            if (isFake && predictedFake) t.tp++;
            if (!isFake && predictedFake) t.fp++;
            if (isFake && !predictedFake) t.fn++;
        }
    }
    const rows = Object.values(table);
    const total = rows.reduce((a, t) => { for (const k of ["profiles", "flagged", "high_risk", "labelled", "correct", "tp", "fp", "fn"]) a[k] += t[k]; return a; },
        { platform: "ALL", profiles: 0, flagged: 0, high_risk: 0, labelled: 0, correct: 0, tp: 0, fp: 0, fn: 0 });
    const pct = (n, d) => d ? `${((100 * n) / d).toFixed(1)}%` : "—";
    console.table([...rows, total].map(t => ({
        platform: t.platform, profiles: t.profiles, "flagged fake": t.flagged, "high risk (>=75)": t.high_risk,
        accuracy: pct(t.correct, t.labelled), precision: pct(t.tp, t.tp + t.fp), recall: pct(t.tp, t.tp + t.fn),
    })));
    console.log("Top 5 highest-risk profiles:");
    results.slice().sort((a, b) => b.risk_score - a.risk_score).slice(0, 5)
        .forEach(r => console.log(`  ${String(r.risk_score).padStart(5)}  ${r.risk_level.padEnd(8)} ${r.platform.padEnd(12)} @${r.username}  (${r.top_factor})`));
}

main().catch(e => { console.error(e.message); process.exit(1); });
