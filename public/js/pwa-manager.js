/**
 * PWA Manager (Phase 13)
 * Handles: Service Worker registration, user-controlled update banner,
 * deferred Android Chrome install prompt, honest online/offline status bar,
 * and opt-in Notification permission helper.
 */
let deferredInstallPrompt = null;
let waitingWorker = null;

function createBanner(id, bg, text, btnText, onClick) {
  let el = document.getElementById(id);
  if (el) el.remove();
  el = document.createElement("div");
  el.id = id;
  el.setAttribute("role", "status");
  el.style.cssText = `position:fixed;left:12px;right:12px;bottom:12px;z-index:9998;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:${bg};color:#fff;padding:10px 14px;border-radius:10px;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.22);`;
  const span = document.createElement("span");
  span.textContent = text;
  el.appendChild(span);
  if (btnText && onClick) {
    const actions = document.createElement("div");
    const btn = document.createElement("button");
    btn.textContent = btnText;
    btn.style.cssText = "background:#c9972c;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;margin-right:6px;";
    btn.onclick = onClick;
    const close = document.createElement("button");
    close.textContent = "পরে";
    close.style.cssText = "background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5);border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer;";
    close.onclick = () => el.remove();
    actions.appendChild(btn);
    actions.appendChild(close);
    el.appendChild(actions);
  }
  document.body.appendChild(el);
  return el;
}

function updateNetworkStatus() {
  const existing = document.getElementById("pwaOfflineBanner");
  if (navigator.onLine) {
    if (existing) existing.remove();
  } else {
    createBanner(
      "pwaOfflineBanner",
      "#7a271a",
      "অফলাইন মোড: আর্থিক পেমেন্ট ও অনুমোদনমূলক কাজ সংযোগ ফিরে না আসা পর্যন্ত স্থগিত।"
    );
  }
}

window.addEventListener("online", updateNetworkStatus);
window.addEventListener("offline", updateNetworkStatus);

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  createBanner(
    "pwaInstallBanner",
    "#0b6e4f",
    "মাদ্রাসা ERP অ্যাপটি আপনার মোবাইলে ইনস্টল করুন।",
    "Install App",
    async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      document.getElementById("pwaInstallBanner")?.remove();
    }
  );
});

export async function requestNotificationPermissionOptIn() {
  if (!("Notification" in window)) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  return await Notification.requestPermission();
}

export function initPwa() {
  updateNetworkStatus();
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("./service-worker.js");
      if (reg.waiting) {
        waitingWorker = reg.waiting;
        showUpdateBanner();
      }
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", () => {
          if (nw.state === "installed" && navigator.serviceWorker.controller) {
            waitingWorker = nw;
            showUpdateBanner();
          }
        });
      });
    } catch {
      // Service worker registration skipped (e.g., non-HTTPS local file mode)
    }
  });
}

function showUpdateBanner() {
  createBanner(
    "pwaUpdateBanner",
    "#124532",
    "ERP-এর নতুন ভার্সন পাওয়া গেছে। আপডেট করতে ক্লিক করুন।",
    "Update Now",
    () => {
      if (waitingWorker) waitingWorker.postMessage({ type: "SKIP_WAITING" });
      window.location.reload();
    }
  );
}

initPwa();
