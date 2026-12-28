require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const compression = require("compression");
const rateLimit = require("express-rate-limit");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { MODEL_FEATURES, PLATFORMS, buildProfile } = require("./features");

// --- ENV & VALIDATION ---
const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PROD = NODE_ENV === "production";
const PORT = Number(process.env.PORT || 3000);
const ML_URL = (process.env.ML_URL || "http://localhost:5001").replace(/\/+$/, "");
const JWT_SECRET = process.env.JWT_SECRET || (IS_PROD ? null : "dev-secret-change-in-prod-risk-guard-2026");
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";
const CORS_ORIGIN = process.env.CORS_ORIGIN || (IS_PROD ? "" : "*");
const INITIAL_ADMIN_USERNAME = process.env.INITIAL_ADMIN_USERNAME;
const INITIAL_ADMIN_EMAIL = process.env.INITIAL_ADMIN_EMAIL;
const INITIAL_ADMIN_PASSWORD = process.env.INITIAL_ADMIN_PASSWORD;
const AUTO_REPORT_THRESHOLD = 75;
const MAX_BATCH = 500;
const REPORT_STATUSES = ["Pending", "Under Review", "Verified Fake", "Dismissed", "Action Taken"];
const LEVEL_RANK = { Critical: 4, High: 3, Medium: 2, Low: 1 };

if (IS_PROD && !process.env.JWT_SECRET) {
    console.error("FATAL: JWT_SECRET must be set in production");
    process.exit(1);
}
if (IS_PROD && JWT_SECRET && JWT_SECRET.length < 32) {
    console.warn("WARN: JWT_SECRET should be >= 32 chars in production");
}

const app = express();
app.set("trust proxy", 1);

// --- SECURITY / MIDDLEWARE ---
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(compression());
app.use(morgan(IS_PROD ? "combined" : "dev"));
if (CORS_ORIGIN) {
    app.use(cors({ origin: CORS_ORIGIN === "*" ? true : CORS_ORIGIN.split(",").map(s => s.trim()), credentials: false }));
}
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false, message: { error: "Too many requests, try again later" } });
const analyzeLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: "Too many analyses, slow down" } });
app.use("/api/auth/", authLimiter);
app.use("/api/analyze", analyzeLimiter);

const FRONTEND_DIR = path.join(__dirname, "..", "frontend");
app.use(express.static(FRONTEND_DIR, {
    maxAge: IS_PROD ? "1d" : 0,
    etag: true,
    setHeaders: (res, p) => { if (p.endsWith(".html")) res.setHeader("Cache-Control", "no-cache"); }
}));

const DATA_FILE = process.env.DATA_FILE ? path.resolve(process.env.DATA_FILE) : path.join(__dirname, "data.json");

// --- DATA HELPERS (atomic write) ---
function migrate(raw) {
    let mutated = false;
    // Profiles from the earliest prototype used a different feature schema; keep them aside.
    const legacy = raw.profiles.filter(p => MODEL_FEATURES.some(f => p[f] === undefined));
    if (legacy.length) {
        const legacyIds = new Set(legacy.map(p => p.id));
        raw.legacy_profiles = [...(raw.legacy_profiles || []), ...legacy];
        raw.profiles = raw.profiles.filter(p => !legacyIds.has(p.id));
        raw.reports.forEach(r => { if (legacyIds.has(r.profile_id)) r.legacy = true; });
        mutated = true;
    }
    for (const p of raw.profiles) if (!p.platform) { p.platform = "Instagram"; mutated = true; }
    for (const p of raw.profiles) {
        if (!p.case_status) { p.case_status = "Open"; mutated = true; }
        if (!p.account_status) { p.account_status = "Active"; mutated = true; }
    }
    return mutated;
}
function loadData() {
    if (!fs.existsSync(DATA_FILE)) saveData({ profiles: [], reports: [], users: [] });
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    raw.users ||= []; raw.profiles ||= []; raw.reports ||= [];
    let mutated = migrate(raw);
    if (raw.users.length === 0 && !IS_PROD) {
        const now = new Date().toISOString();
        raw.users.push(
            { id: 1, username: "admin", email: "admin@riskguard.local", passwordHash: bcrypt.hashSync("admin123", 10), role: "admin", created_at: now },
            { id: 2, username: "analyst", email: "analyst@riskguard.local", passwordHash: bcrypt.hashSync("demo123", 10), role: "analyst", created_at: now }
        );
        mutated = true;
    }
    if (raw.users.length === 0 && IS_PROD && INITIAL_ADMIN_USERNAME && INITIAL_ADMIN_EMAIL && INITIAL_ADMIN_PASSWORD) {
        if (INITIAL_ADMIN_PASSWORD.length < 12) throw new Error("INITIAL_ADMIN_PASSWORD must be at least 12 characters");
        raw.users.push({ id: 1, username: INITIAL_ADMIN_USERNAME.trim(), email: INITIAL_ADMIN_EMAIL.trim().toLowerCase(), passwordHash: bcrypt.hashSync(INITIAL_ADMIN_PASSWORD, 12), role: "admin", created_at: new Date().toISOString() });
        mutated = true;
    }
    if (mutated) saveData(raw);
    return raw;
}
function saveData(data) {
    const tmp = DATA_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, DATA_FILE);
}
const getNextId = items => items.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1;
const sanitizeUser = ({ passwordHash, ...safe }) => safe;
const signToken = user => jwt.sign({ id: user.id, username: user.username, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
// Highest risk first; ties broken by newest first.
const byRiskDesc = (a, b) => (b.risk_score ?? -1) - (a.risk_score ?? -1) || String(b.created_at).localeCompare(String(a.created_at));
const byNewest = (a, b) => String(b.created_at).localeCompare(String(a.created_at));
const canSeeAll = user => user.role === "admin" || user.role === "analyst";

// --- AUTH MIDDLEWARE ---
function authenticate(req, res, next) {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Authentication required. Please login." });
    try {
        const payload = jwt.verify(token, JWT_SECRET);
        const user = loadData().users.find(u => u.id === payload.id);
        if (!user) return res.status(401).json({ error: "User not found" });
        req.user = sanitizeUser(user);
        next();
    } catch { return res.status(401).json({ error: "Invalid or expired token" }); }
}
const authorize = (...roles) => (req, res, next) => roles.includes(req.user?.role) ? next() : res.status(403).json({ error: "Forbidden: insufficient permissions" });

// --- ML CLIENT ---
async function mlRequest(pathname, body, timeoutMs) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const r = await fetch(`${ML_URL}${pathname}`, {
            method: body ? "POST" : "GET",
            headers: body ? { "Content-Type": "application/json" } : undefined,
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal
        });
        const text = await r.text();
        let json; try { json = JSON.parse(text); } catch { json = null; }
        if (!r.ok) { const e = new Error(json?.error || "ML service error"); e.status = 502; e.details = text.slice(0, 2000); throw e; }
        return json;
    } catch (e) {
        if (e.name === "AbortError") { const err = new Error("ML service timeout"); err.status = 504; throw err; }
        if (e instanceof TypeError) { const err = new Error(`ML service unavailable at ${ML_URL} — is it running?`); err.status = 502; throw err; }
        throw e;
    } finally { clearTimeout(t); }
}
const validResult = r => r && Number.isFinite(r.risk_score) && r.risk_level && r.prediction && Array.isArray(r.explanation);

function storeResult(data, input, result, user, batchId) {
    const profile = {
        id: getNextId(data.profiles), username: input.username, full_name: input.full_name, platform: input.platform,
        ...input.features,
        risk_score: result.risk_score, risk_level: result.risk_level, prediction: result.prediction, explanation: result.explanation,
        batch_id: batchId || null,
        created_by: user.id, created_by_username: user.username, created_at: new Date().toISOString()
    };
    data.profiles.push(profile);
    let automatedReport = null;
    if (result.risk_score >= AUTO_REPORT_THRESHOLD) {
        const report = {
            id: getNextId(data.reports), profile_id: profile.id, username: profile.username, platform: profile.platform,
            reason: `Automatically generated: risk score ${result.risk_score} is at or above the ${AUTO_REPORT_THRESHOLD} threshold.`,
            risk_score: result.risk_score, risk_level: result.risk_level, evidence: result.explanation, status: "Pending",
            source: "auto", created_by: user.id, created_by_username: user.username, created_at: new Date().toISOString()
        };
        data.reports.push(report);
        automatedReport = { id: report.id, status: report.status };
    }
    return { profile, automatedReport };
}

function summarise(profiles, reports) {
    const byLevel = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    const byPlatform = {};
    for (const p of profiles) {
        if (p.risk_level in byLevel) byLevel[p.risk_level]++;
        const k = p.platform || "Instagram";
        byPlatform[k] ||= { platform: k, total: 0, fake: 0, highRisk: 0, avgScore: 0 };
        const b = byPlatform[k];
        b.total++; b.avgScore += p.risk_score;
        if (p.risk_score >= 50) b.fake++;
        if (p.risk_score >= AUTO_REPORT_THRESHOLD) b.highRisk++;
    }
    const platforms = Object.values(byPlatform).map(b => ({ ...b, avgScore: Math.round((b.avgScore / b.total) * 10) / 10 })).sort((a, b) => b.total - a.total);
    const byStatus = Object.fromEntries(REPORT_STATUSES.map(s => [s, reports.filter(r => r.status === s).length]));
    return {
        totalProfiles: profiles.length,
        flaggedFake: profiles.filter(p => p.risk_score >= 50).length,
        highRisk: profiles.filter(p => p.risk_score >= AUTO_REPORT_THRESHOLD).length,
        reports: reports.length,
        pending: byStatus.Pending,
        byLevel, byStatus, platforms,
        threshold: AUTO_REPORT_THRESHOLD
    };
}

// --- HEALTH / META ---
app.get("/api/health", (req, res) => res.json({ ok: true, service: "backend", env: NODE_ENV, uptime: process.uptime(), version: require("./package.json").version }));
app.get("/api/meta", (req, res) => res.json({ platforms: PLATFORMS, features: MODEL_FEATURES, threshold: AUTO_REPORT_THRESHOLD, maxBatch: MAX_BATCH, statuses: REPORT_STATUSES }));
app.get("/api/model-info", authenticate, async (req, res) => {
    try { res.json(await mlRequest("/model-info", null, 5000)); }
    catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// --- AUTH ROUTES ---
app.post("/api/auth/register", async (req, res) => {
    try {
        const { username, email, password, role } = req.body || {};
        if (!username || !email || !password) return res.status(400).json({ error: "username, email and password are required" });
        const safeUsername = String(username).trim();
        const safeEmail = String(email).trim().toLowerCase();
        const minLen = IS_PROD ? 12 : 8;
        if (!/^[A-Za-z0-9_.-]{3,50}$/.test(safeUsername)) return res.status(400).json({ error: "Username must be 3-50 characters (letters, numbers, _, . or -)" });
        if (typeof password !== "string" || password.length < minLen) return res.status(400).json({ error: `Password must be at least ${minLen} characters` });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail) || safeEmail.length > 254) return res.status(400).json({ error: "Invalid email format" });
        const data = loadData();
        if (data.users.some(u => u.username.toLowerCase() === safeUsername.toLowerCase() || u.email.toLowerCase() === safeEmail)) return res.status(409).json({ error: "Username or email already exists" });
        let assignedRole = "analyst";
        const requestedRole = String(role || "").toLowerCase();
        if (["analyst", "user"].includes(requestedRole)) assignedRole = requestedRole;
        if (requestedRole === "admin") return res.status(403).json({ error: "Admin accounts can only be created from the admin dashboard" });
        const newUser = { id: getNextId(data.users), username: safeUsername, email: safeEmail, passwordHash: await bcrypt.hash(password, 10), role: assignedRole, created_at: new Date().toISOString() };
        data.users.push(newUser);
        saveData(data);
        res.status(201).json({ token: signToken(newUser), user: sanitizeUser(newUser) });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

async function login(req, res, { adminOnly }) {
    try {
        const { username, email, usernameOrEmail, password } = req.body || {};
        const identifier = String(usernameOrEmail || username || email || "").trim().toLowerCase();
        if (!identifier || !password) return res.status(400).json({ error: "Username/email and password required" });
        const user = loadData().users.find(u => u.username.toLowerCase() === identifier || u.email.toLowerCase() === identifier);
        if (!user || !(await bcrypt.compare(String(password), user.passwordHash))) return res.status(401).json({ error: "Invalid credentials" });
        if (adminOnly && user.role !== "admin") return res.status(403).json({ error: "This portal is for administrators only" });
        res.json({ token: signToken(user), user: sanitizeUser(user) });
    } catch (e) { res.status(500).json({ error: e.message }); }
}
app.post("/api/auth/login", (req, res) => login(req, res, { adminOnly: false }));
app.post("/api/auth/admin/login", (req, res) => login(req, res, { adminOnly: true }));
app.get("/api/auth/me", authenticate, (req, res) => res.json({ user: req.user }));

// --- ANALYZE ---
app.post("/api/analyze", authenticate, async (req, res) => {
    try {
        let input;
        try { input = buildProfile(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
        const result = await mlRequest("/predict", input.features, 8000);
        if (!validResult(result)) return res.status(502).json({ error: "ML service returned an invalid response" });
        const data = loadData();
        const { profile, automatedReport } = storeResult(data, input, result, req.user);
        saveData(data);
        res.json({ profile_id: profile.id, platform: profile.platform, features: input.features, prediction: result.prediction, risk_score: result.risk_score, risk_level: result.risk_level, explanation: result.explanation, automated_report: automatedReport });
    } catch (e) {
        if (!e.status) console.error(e);
        res.status(e.status || 500).json({ error: e.message, details: e.details });
    }
});

app.post("/api/analyze/batch", authenticate, async (req, res) => {
    try {
        const list = Array.isArray(req.body) ? req.body : req.body?.profiles;
        if (!Array.isArray(list) || list.length === 0) return res.status(400).json({ error: "Send { profiles: [...] } with at least one profile" });
        if (list.length > MAX_BATCH) return res.status(400).json({ error: `At most ${MAX_BATCH} profiles per batch` });
        const inputs = [], errors = [];
        list.forEach((p, i) => {
            try { inputs.push({ row: i + 1, expected: p?.expected, ...buildProfile(p, { fallbackUsername: `row_${i + 1}` }) }); }
            catch (e) { errors.push({ row: i + 1, username: p?.username || null, error: e.message }); }
        });
        if (inputs.length === 0) return res.status(400).json({ error: "No valid profiles in batch", errors });
        const out = await mlRequest("/predict/batch", { profiles: inputs.map(i => i.features) }, 30000);
        if (!Array.isArray(out?.results) || out.results.length !== inputs.length || !out.results.every(validResult)) {
            return res.status(502).json({ error: "ML service returned an invalid response" });
        }
        const data = loadData();
        const batchId = `B${Date.now().toString(36).toUpperCase()}`;
        const results = inputs.map((input, idx) => {
            const r = out.results[idx];
            const { profile, automatedReport } = storeResult(data, input, r, req.user, batchId);
            return { row: input.row, profile_id: profile.id, username: profile.username, platform: profile.platform, expected: input.expected ?? null, prediction: r.prediction, risk_score: r.risk_score, risk_level: r.risk_level, top_factor: r.explanation[0]?.factor, automated_report: automatedReport?.id ?? null };
        });
        saveData(data);
        results.sort(byRiskDesc);
        res.json({ batch_id: batchId, analysed: results.length, rejected: errors.length, summary: summarise(results, []), results, errors });
    } catch (e) {
        if (!e.status) console.error(e);
        res.status(e.status || 500).json({ error: e.message, details: e.details });
    }
});

// --- REPORTS ---
app.post("/api/reports", authenticate, (req, res) => {
    const { profile_id, username, reason, platform } = req.body || {};
    if (!username || !reason || typeof reason !== "string") return res.status(400).json({ error: "Username and reason are required" });
    if (String(username).length > 100) return res.status(400).json({ error: "Username too long (max 100)" });
    if (reason.length > 500) return res.status(400).json({ error: "Reason too long (max 500)" });
    const data = loadData();
    const profile = profile_id ? data.profiles.find(p => p.id === Number(profile_id)) : null;
    const report = {
        id: getNextId(data.reports), profile_id: profile ? profile.id : null, username: String(username).trim(),
        platform: profile?.platform || (platform ? String(platform) : null), reason: reason.trim(),
        risk_score: profile ? profile.risk_score : null, risk_level: profile ? profile.risk_level : "Unknown", evidence: profile ? profile.explanation : [],
        status: "Pending", source: "manual", created_by: req.user.id, created_by_username: req.user.username, created_at: new Date().toISOString()
    };
    data.reports.push(report);
    saveData(data);
    res.status(201).json({ id: report.id, message: "Report submitted successfully" });
});
app.get("/api/reports", authenticate, (req, res) => {
    const data = loadData();
    const reports = canSeeAll(req.user) ? data.reports : data.reports.filter(r => r.created_by === req.user.id);
    res.json(reports.slice().sort(byNewest));
});
app.get("/api/profiles", authenticate, (req, res) => {
    const data = loadData();
    const profiles = canSeeAll(req.user) ? data.profiles : data.profiles.filter(p => p.created_by === req.user.id);
    res.json(profiles.slice().sort(byNewest).slice(0, 200));
});
app.get("/api/stats", authenticate, (req, res) => {
    const data = loadData();
    let { profiles, reports } = data;
    if (!canSeeAll(req.user)) {
        profiles = profiles.filter(p => p.created_by === req.user.id);
        reports = reports.filter(r => r.created_by === req.user.id);
    }
    res.json(summarise(profiles, reports));
});

// --- ADMIN ---
const admin = express.Router();
admin.use(authenticate, authorize("admin"));

admin.get("/overview", (req, res) => {
    const data = loadData();
    const s = summarise(data.profiles, data.reports);
    s.users = data.users.length;
    s.topRisk = data.profiles.slice().sort(byRiskDesc).slice(0, 5).map(p => ({ id: p.id, username: p.username, platform: p.platform, risk_score: p.risk_score, risk_level: p.risk_level }));
    res.json(s);
});

// Profiles: highest risk first by default; filter + paginate.
admin.get("/profiles", (req, res) => {
    const { level, platform, q, sort = "risk" } = req.query;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 500);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    let rows = loadData().profiles;
    if (level) { const set = new Set(String(level).split(",")); rows = rows.filter(p => set.has(p.risk_level)); }
    if (platform) rows = rows.filter(p => p.platform === platform);
    if (q) { const s = String(q).toLowerCase(); rows = rows.filter(p => p.username.toLowerCase().includes(s) || String(p.full_name || "").toLowerCase().includes(s)); }
    rows = rows.slice().sort(sort === "newest" ? byNewest : byRiskDesc);
    res.json({ total: rows.length, offset, limit, items: rows.slice(offset, offset + limit) });
});
admin.delete("/profiles/:id", (req, res) => {
    const data = loadData();
    const id = Number(req.params.id);
    const before = data.profiles.length;
    data.profiles = data.profiles.filter(p => p.id !== id);
    if (data.profiles.length === before) return res.status(404).json({ error: "Profile not found" });
    saveData(data);
    res.json({ message: `Profile #${id} deleted` });
});

admin.patch("/profiles/:id/moderate", (req, res) => {
    const { action, note } = req.body || {};
    const allowed = ["confirm_fake", "dismiss", "block", "suspend", "restore"];
    if (!allowed.includes(action)) return res.status(400).json({ error: "Invalid moderation action" });
    if (typeof note === "string" && note.length > 500) return res.status(400).json({ error: "Note too long (max 500)" });

    const data = loadData();
    const profile = data.profiles.find(p => p.id === Number(req.params.id));
    if (!profile) return res.status(404).json({ error: "Profile not found" });

    const now = new Date().toISOString();
    if (action === "confirm_fake") profile.case_status = "Confirmed Fake";
    if (action === "dismiss") profile.case_status = "Dismissed";
    if (action === "restore") {
        profile.account_status = "Active";
        profile.case_status = "Open";
    }
    if (action === "block") profile.account_status = "Blocked";
    if (action === "suspend") profile.account_status = "Suspended";

    profile.moderation = {
        action,
        note: typeof note === "string" ? note.trim() : "",
        updated_at: now,
        updated_by: req.user.username
    };
    profile.updated_at = now;
    profile.updated_by = req.user.username;

    for (const report of data.reports.filter(r => r.profile_id === profile.id)) {
        if (action === "confirm_fake") report.status = "Verified Fake";
        if (action === "dismiss") report.status = "Dismissed";
        if (action === "block" || action === "suspend") report.status = "Action Taken";
        if (action === "restore") report.status = "Under Review";
        if (typeof note === "string" && note.trim()) report.admin_note = note.trim();
        report.updated_at = now;
        report.updated_by = req.user.username;
    }

    saveData(data);
    res.json({ message: `Moderation action applied: ${action}`, profile });
});

// Reports: open (non-closed) reports first, then highest risk.
admin.get("/reports", (req, res) => {
    const { status } = req.query;
    let rows = loadData().reports;
    if (status) rows = rows.filter(r => r.status === status);
    const closed = s => s === "Dismissed" || s === "Action Taken";
    res.json(rows.slice().sort((a, b) => closed(a.status) - closed(b.status) || byRiskDesc(a, b)));
});
const updateReport = (req, res) => {
    const { status, note } = req.body || {};
    if (!REPORT_STATUSES.includes(status)) return res.status(400).json({ error: "Invalid status" });
    const data = loadData();
    const report = data.reports.find(r => r.id === Number(req.params.id));
    if (!report) return res.status(404).json({ error: "Report not found" });
    report.status = status;
    if (typeof note === "string" && note.trim()) report.admin_note = note.trim().slice(0, 500);
    report.updated_at = new Date().toISOString();
    report.updated_by = req.user.username;
    saveData(data);
    res.json({ message: "Report status updated", report });
};
admin.patch("/reports/:id", updateReport);

admin.get("/users", (req, res) => {
    const data = loadData();
    res.json(data.users.map(u => ({ ...sanitizeUser(u), analyses: data.profiles.filter(p => p.created_by === u.id).length })));
});
admin.post("/users", async (req, res) => {
    const { username, email, password, role } = req.body || {};
    const safeUsername = String(username || "").trim(), safeEmail = String(email || "").trim().toLowerCase();
    if (!/^[A-Za-z0-9_.-]{3,50}$/.test(safeUsername)) return res.status(400).json({ error: "Username must be 3-50 characters (letters, numbers, _, . or -)" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) return res.status(400).json({ error: "Invalid email format" });
    if (typeof password !== "string" || password.length < (IS_PROD ? 12 : 8)) return res.status(400).json({ error: `Password must be at least ${IS_PROD ? 12 : 8} characters` });
    if (!["admin", "analyst", "user"].includes(role)) return res.status(400).json({ error: "Invalid role" });
    const data = loadData();
    if (data.users.some(u => u.username.toLowerCase() === safeUsername.toLowerCase() || u.email === safeEmail)) return res.status(409).json({ error: "Username or email already exists" });
    const user = { id: getNextId(data.users), username: safeUsername, email: safeEmail, passwordHash: await bcrypt.hash(password, 10), role, created_at: new Date().toISOString() };
    data.users.push(user);
    saveData(data);
    res.status(201).json(sanitizeUser(user));
});
admin.patch("/users/:id", (req, res) => {
    const { role } = req.body || {};
    if (!["admin", "analyst", "user"].includes(role)) return res.status(400).json({ error: "Invalid role" });
    const data = loadData();
    const user = data.users.find(u => u.id === Number(req.params.id));
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.id === req.user.id && role !== "admin") return res.status(400).json({ error: "You cannot remove your own admin role" });
    user.role = role;
    saveData(data);
    res.json(sanitizeUser(user));
});
admin.delete("/users/:id", (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user.id) return res.status(400).json({ error: "You cannot delete your own account" });
    const data = loadData();
    if (!data.users.some(u => u.id === id)) return res.status(404).json({ error: "User not found" });
    data.users = data.users.filter(u => u.id !== id);
    saveData(data);
    res.json({ message: "User deleted" });
});
app.use("/api/admin", admin);

// Back-compat: older clients PATCH /api/reports/:id
app.patch("/api/reports/:id", authenticate, authorize("admin"), updateReport);

// --- 404 + PAGES + ERROR HANDLER ---
app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
app.get(["/admin", "/admin/*"], (req, res) => res.sendFile(path.join(FRONTEND_DIR, "admin.html")));
app.get("*", (req, res) => res.sendFile(path.join(FRONTEND_DIR, "index.html")));
app.use((err, req, res, next) => {
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Request too large" });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body" });
    console.error(err);
    res.status(err.status || 500).json({ error: IS_PROD ? "Internal server error" : err.message });
});

if (require.main === module) {
    loadData(); // run migrations / seeding at startup
    const server = app.listen(PORT, () => {
        console.log(`Backend running at http://localhost:${PORT}  (admin portal: http://localhost:${PORT}/admin)  env=${NODE_ENV}`);
        if (!IS_PROD) console.log("Demo logins -> admin / admin123 | analyst / demo123");
    });
    const shutdown = signal => {
        console.log(`Received ${signal}, shutting down...`);
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(1), 10000).unref();
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
}

module.exports = app;
