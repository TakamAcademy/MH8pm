/**
 * Shared helper to resolve raw class IDs (including legacy demo_class_* IDs)
 * to clean, human-readable Bengali class names across all panels.
 */

export const LEGACY_CLASS_NAME_FALLBACK = Object.freeze({
  "01": "ইবতেদায়ী ১ম",
  "02": "ইবতেদায়ী ২য়",
  "03": "ইবতেদায়ী ৩য়",
  "04": "ইবতেদায়ী ৪র্থ",
  "05": "ইবতেদায়ী ৫ম",
  "06": "মিযান",
  "07": "নাহবেমীর",
  "08": "হেদায়াতুন্নাহু",
  "09": "কাফিয়া",
  "10": "শরহে বেকায়া",
  "11": "মেশকাত",
  "12": "দাওরায়ে হাদিস",
  "13": "মক্তব কায়দা",
  "14": "মক্তব আমপারা",
  "15": "মক্তব নাজেরা",
  "16": "মক্তব মাসনুনাহ",
  "17": "নাজেরা ১ম",
  "18": "নাজেরা ২য়",
  "19": "নাজেরা ৩য়",
  "20": "হিফজ ১ম গ্রুপ",
  "21": "হিফজ ২য় গ্রুপ",
  "22": "হিফজ ৩য় গ্রুপ",
  "23": "দাখিল ৬ষ্ঠ",
  "24": "দাখিল ৭ম",
  "25": "দাখিল ৮ম",
  "26": "দাখিল ৯ম",
});

export function isDemoId(id) {
  return /^demo_/i.test(String(id || "").trim());
}

export function isDemoRecord(rec) {
  if (!rec || typeof rec !== "object") return false;
  if (rec.isDemo === true || rec.isDemoRoutine === true) return true;
  if (isDemoId(rec.id)) return true;
  if (/^DEMO-/i.test(String(rec.studentCode || "").trim())) return true;
  return false;
}

export function isRealActiveStudent(s) {
  if (!s || typeof s !== "object") return false;
  if (s.isDeleted === true) return false;
  const st = String(s.status || "active").toLowerCase();
  if (st === "archived" || st === "deleted" || st === "inactive") return false;
  if (isDemoRecord(s)) return false;
  return true;
}

export function resolveClassDisplayName(classId, className = "", classNameById = null) {
  const cid = String(classId || "").trim();
  const cname = String(className || "").trim();

  if (cname && cname !== cid && !isDemoId(cname)) {
    return cname;
  }
  if (cid && classNameById && typeof classNameById.get === "function" && classNameById.has(cid)) {
    const mapped = String(classNameById.get(cid) || "").trim();
    if (mapped && !isDemoId(mapped)) return mapped;
  }
  if (cid) {
    const m = cid.match(/^demo_class_.*_(\d{2})$/i);
    if (m && LEGACY_CLASS_NAME_FALLBACK[m[1]]) {
      return LEGACY_CLASS_NAME_FALLBACK[m[1]];
    }
    if (!isDemoId(cid)) {
      return cid;
    }
  }
  return cname && !isDemoId(cname) ? cname : "শ্রেণি অনির্ধারিত";
}
