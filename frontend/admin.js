const loginBox = document.getElementById("loginBox");
const adminContent = document.getElementById("adminContent");
const loginBtn = document.getElementById("loginBtn");
const loginErr = document.getElementById("loginErr");
const userIn = document.getElementById("userIn");
const passIn = document.getElementById("passIn");
const listEl = document.getElementById("list");
const statusEl = document.getElementById("status");
const refreshBtn = document.getElementById("refreshBtn");
const themeBtn = document.getElementById("themeBtn");

const imgOverlay = document.getElementById("imgOverlay");
const imgPreview = document.getElementById("imgPreview");
const zoomOutBtn = document.getElementById("zoomOutBtn");
const zoomInBtn = document.getElementById("zoomInBtn");
const zoomResetBtn = document.getElementById("zoomResetBtn");
const imgCloseBtn = document.getElementById("imgCloseBtn");
const zoomLabel = document.getElementById("zoomLabel");
let zoomScale = 1;

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("pc_admin_theme", theme);
  const label = themeBtn.querySelector("span");
  if (label) label.textContent = theme === "light" ? "Terang" : "Gelap";
}

applyTheme(localStorage.getItem("pc_admin_theme") || "dark");
themeBtn.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") || "dark";
  applyTheme(cur === "dark" ? "light" : "dark");
});

function setZoom(scale) {
  zoomScale = Math.min(4, Math.max(0.5, scale));
  imgPreview.style.transform = `scale(${zoomScale})`;
  zoomLabel.textContent = `${Math.round(zoomScale * 100)}%`;
}

window.openImg = function (src) {
  imgPreview.src = src;
  setZoom(1);
  imgOverlay.style.display = "flex";
};

zoomInBtn.addEventListener("click", () => setZoom(zoomScale + 0.25));
zoomOutBtn.addEventListener("click", () => setZoom(zoomScale - 0.25));
zoomResetBtn.addEventListener("click", () => setZoom(1));
imgCloseBtn.addEventListener("click", () => { imgOverlay.style.display = "none"; });
imgOverlay.addEventListener("click", (e) => {
  if (e.target === imgOverlay) imgOverlay.style.display = "none";
});

const modalOverlay = document.getElementById("modalOverlay");
const modalStatus = document.getElementById("modalStatus");
const modalNote = document.getElementById("modalNote");
const modalCancel = document.getElementById("modalCancel");
const modalSave = document.getElementById("modalSave");

let allItems = [];
let currentTab = "all";
let editingId = null;

function esc(s) {
  return String(s ?? "-").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function showAdmin() {
  loginBox.style.display = "none";
  adminContent.style.display = "block";
  loadFeedback();
}

loginBtn.addEventListener("click", async () => {
  loginErr.style.display = "none";
  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: userIn.value.trim(),
        password: passIn.value,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.token) {
      loginErr.style.display = "block";
      return;
    }
    sessionStorage.setItem("pc_admin_token", data.token);
    showAdmin();
  } catch {
    loginErr.style.display = "block";
  }
});

passIn.addEventListener("keydown", (e) => {
  if (e.key === "Enter") loginBtn.click();
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentTab = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.toggle("sec", b !== btn);
    });
    renderItems();
  });
});

function renderItems() {
  const filtered = allItems.filter((item) => {
    let payload = {};
    try {
      payload = typeof item.payload === "string" ? JSON.parse(item.payload) : (item.payload || {});
    } catch {}
    const jenis = payload.jenis || (item.actual_label ? "banding" : "pesan");
    if (currentTab === "all") return true;
    return jenis === currentTab;
  });

  statusEl.textContent = `Menampilkan ${filtered.length} dari ${allItems.length} data`;
  if (!filtered.length) {
    listEl.innerHTML = '<div class="empty">Belum ada data pada kategori ini.</div>';
    return;
  }

  listEl.innerHTML = filtered.map((item) => {
    let payload = {};
    try {
      payload = typeof item.payload === "string" ? JSON.parse(item.payload) : (item.payload || {});
    } catch {}
    const imgSrc = payload.image || payload.foto || payload.preview || "";
    const waktu = item.created_at ? new Date(item.created_at).toLocaleString("id-ID") : "-";
    const conf = item.confidence != null ? `${(Number(item.confidence) * 100).toFixed(1)}%` : "-";
    const jenis = payload.jenis || (item.actual_label ? "banding" : "pesan");
    const sender = payload.nama ? ` · ${esc(payload.nama)}` : "";

    const statusText = item.actual_label && ["Sedang ditinjau", "Disetujui", "Ditolak"].includes(item.actual_label)
      ? item.actual_label
      : "Sedang ditinjau";

    const statusClass = statusText === "Disetujui"
      ? "approved"
      : (statusText === "Ditolak" ? "rejected" : "");

    return `
      <div class="card">
        <div class="meta">
          <span class="badge">${esc(jenis === "pesan" ? "Pesan" : (item.commodity || "Banding"))}</span>
          <span class="badge status ${statusClass}">${esc(statusText)}</span>
        </div>
        <div class="time">${esc(waktu)}${sender}</div>
        ${imgSrc ? `<img class="thumb" src="${esc(imgSrc)}" alt="Foto feedback" onclick="openImg(this.src)" />` : ""}
        ${jenis === "pesan"
          ? `<div class="row"><b>Topik:</b> ${esc(item.predicted_label || payload.topik)}</div>`
          : `<div class="row"><b>Prediksi:</b> ${esc(item.predicted_label)} (${esc(conf)})</div>`
        }
        ${item.message ? `<div class="msg">${esc(item.message)}</div>` : ""}
        <div class="card-actions">
          <button class="sec sm" onclick="openModal(${item.id})">Tinjau / Setujui</button>
          <button class="danger sm" onclick="deleteItem(${item.id})">Hapus</button>
        </div>
      </div>
    `;
  }).join("");
}

async function loadFeedback() {
  statusEl.textContent = "Memuat data...";
  listEl.innerHTML = "";
  try {
    const token = sessionStorage.getItem("pc_admin_token") || "";
    const res = await fetch("/api/feedback", {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      sessionStorage.removeItem("pc_admin_token");
      adminContent.style.display = "none";
      loginBox.style.display = "flex";
      return;
    }
    const data = await res.json();
    allItems = Array.isArray(data.items) ? data.items : [];
    renderItems();
  } catch (err) {
    statusEl.textContent = "Gagal memuat data: " + (err.message || err);
  }
}

window.openModal = function (id) {
  const item = allItems.find((x) => x.id === id);
  if (!item) return;
  editingId = id;
  modalStatus.value = ["Sedang ditinjau", "Disetujui", "Ditolak"].includes(item.actual_label)
    ? item.actual_label
    : "Sedang ditinjau";
  modalNote.value = item.message || "";
  modalOverlay.style.display = "flex";
};

modalCancel.addEventListener("click", () => {
  modalOverlay.style.display = "none";
  editingId = null;
});

modalSave.addEventListener("click", async () => {
  if (!editingId) return;
  const token = sessionStorage.getItem("pc_admin_token") || "";
  const res = await fetch(`/api/feedback/${editingId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      actual_label: modalStatus.value,
      message: modalNote.value,
    }),
  });
  modalOverlay.style.display = "none";
  editingId = null;
  if (res.ok) loadFeedback();
});

window.deleteItem = async function (id) {
  if (!confirm("Hapus data ini?")) return;
  const token = sessionStorage.getItem("pc_admin_token") || "";
  const res = await fetch(`/api/feedback/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) loadFeedback();
};

refreshBtn.addEventListener("click", loadFeedback);
if (sessionStorage.getItem("pc_admin_token")) {
  showAdmin();
}
