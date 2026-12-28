// Turns a raw profile (username, full name, bio, counts, flags) into the 11
// model features defined by the Kaggle "Fake Instagram Profile Dataset".
// Callers may also send the 11 features directly (dataset-format rows).

const MODEL_FEATURES = ["profile_pic", "nums_length_username", "fullname_words", "nums_length_fullname", "name_eq_username", "description_length", "external_url", "private", "posts", "followers", "follows"];
const BINARY_FEATURES = new Set(["profile_pic", "name_eq_username", "external_url", "private"]);
const RATIO_FEATURES = new Set(["nums_length_username", "nums_length_fullname"]);
const INTEGER_FEATURES = new Set(["fullname_words", "description_length", "posts", "followers", "follows"]);
const PLATFORMS = ["Instagram", "Facebook", "X (Twitter)", "TikTok", "LinkedIn", "YouTube", "Threads", "Snapchat", "Other"];

const FEATURE_LABELS = {
    profile_pic: "Profile picture",
    nums_length_username: "Username digit ratio",
    fullname_words: "Full-name words",
    nums_length_fullname: "Full-name digit ratio",
    name_eq_username: "Name equals username",
    description_length: "Bio length",
    external_url: "External URL",
    private: "Private account",
    posts: "Posts",
    followers: "Followers",
    follows: "Following"
};

const digitRatio = s => {
    const t = String(s || "").trim();
    if (!t) return 0;
    const digits = [...t].filter(c => c >= "0" && c <= "9").length;
    return Math.round((digits / [...t].length) * 100) / 100;
};

const BOOL_WORDS = { yes: 1, y: 1, true: 1, present: 1, private: 1, no: 0, n: 0, false: 0, none: 0, absent: 0, public: 0 };
function toNumber(v) {
    if (typeof v === "string") {
        const s = v.trim().toLowerCase().replace(/,/g, "");
        if (s in BOOL_WORDS) return BOOL_WORDS[s];
        if (s === "") return NaN;
        // Accept 1.2k / 3.4m style counts
        const m = s.match(/^(\d+(?:\.\d+)?)([km])$/);
        if (m) return Math.round(Number(m[1]) * (m[2] === "k" ? 1e3 : 1e6));
        return Number(s);
    }
    if (typeof v === "boolean") return v ? 1 : 0;
    return Number(v);
}

function normalisePlatform(p) {
    const s = String(p || "").trim().toLowerCase();
    if (!s) return "Instagram";
    if (s === "x" || s.includes("twitter")) return "X (Twitter)";
    const hit = PLATFORMS.find(x => x.toLowerCase() === s);
    return hit || "Other";
}

/**
 * Validate and derive. Throws Error with a readable message on bad input.
 * Returns { username, full_name, platform, features }.
 */
function buildProfile(p, { fallbackUsername } = {}) {
    if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("Profile must be a JSON object");
    const username = String(p.username ?? "").trim() || fallbackUsername || "";
    if (!username || username.length > 100) throw new Error("username must be 1-100 characters");
    const fullName = String(p.full_name ?? p.fullname ?? p.name ?? "").trim();
    if (fullName.length > 200) throw new Error("full_name must be at most 200 characters");
    const bio = p.bio ?? p.description;
    if (bio !== undefined && String(bio).length > 2000) throw new Error("bio must be at most 2000 characters");

    // Derived values are used only when the caller did not send the feature explicitly.
    const hasRawName = p.username !== undefined && String(p.username).trim() !== "";
    const derived = {
        nums_length_username: digitRatio(username),
        fullname_words: fullName ? fullName.split(/\s+/).length : 0,
        nums_length_fullname: digitRatio(fullName),
        name_eq_username: Number(!!fullName && fullName.toLowerCase() === username.toLowerCase()),
        description_length: bio !== undefined ? String(bio).trim().length : undefined
    };
    if (!hasRawName) delete derived.nums_length_username; // dataset rows without a username

    const features = {};
    for (const field of MODEL_FEATURES) {
        const given = p[field];
        let value = given === undefined || given === null || given === "" ? derived[field] : toNumber(given);
        if (value === undefined) throw new Error(`Missing field: ${field}`);
        if (!Number.isFinite(value)) throw new Error(`${field} must be a number`);
        if (BINARY_FEATURES.has(field) && ![0, 1].includes(value)) throw new Error(`${field} must be 0 or 1`);
        if (RATIO_FEATURES.has(field) && (value < 0 || value > 1)) throw new Error(`${field} must be between 0 and 1`);
        if (INTEGER_FEATURES.has(field) && (!Number.isInteger(value) || value < 0)) throw new Error(`${field} must be a non-negative whole number`);
        if (["followers", "follows", "posts"].includes(field) && value > 1_000_000_000) throw new Error(`${field} exceeds the supported maximum`);
        if (field === "fullname_words" && value > 100) throw new Error("fullname_words exceeds the supported maximum");
        if (field === "description_length" && value > 2000) throw new Error("description_length exceeds the supported maximum");
        features[field] = value;
    }
    return { username, full_name: fullName, platform: normalisePlatform(p.platform), features };
}

module.exports = { MODEL_FEATURES, FEATURE_LABELS, PLATFORMS, buildProfile, digitRatio };
