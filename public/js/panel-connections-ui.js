import { ADMIN_MODULE_DEFS } from "./admin/admin-modules.config.js";
const LABELS={developer:"ডেভেলপার",president:"সভাপতি",secretary:"সাধারণ সম্পাদক",treasurer:"কোষাধ্যক্ষ",admin:"অ্যাডমিন",teacher:"শিক্ষক",accountant:"হিসাবরক্ষক",guardian:"অভিভাবক",mushref:"মুশরেফ",gatekeeper:"গেটকিপার"};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;", "'":"&#39;"}[c]));
export function renderPanelConnections(container, role){
 const rows=Object.values(ADMIN_MODULE_DEFS).filter(m=>(m.linkedPanels||[]).includes(role));
 container.innerHTML=`<div class="page-head"><div><h1>মডিউল সংযোগ ও সংশ্লিষ্ট প্যানেল</h1><p>আপনার প্যানেলের সাথে কোন কোন মডিউল এবং অন্য কোন কোন প্যানেল যুক্ত আছে</p></div></div><div class="section-card"><div class="table-wrap"><table><thead><tr><th>মডিউল</th><th>সংযুক্ত প্যানেল</th></tr></thead><tbody>${rows.map(m=>`<tr><td><strong>${esc(m.title||m.key)}</strong></td><td>${(m.linkedPanels||[]).map(x=>`<span class="status-tag">${esc(LABELS[x]||x)}</span>`).join(" ")}</td></tr>`).join("")||`<tr><td colspan="2">এই প্যানেলের জন্য কোনো মডিউল ম্যাপ করা নেই।</td></tr>`}</tbody></table></div></div>`;
}
