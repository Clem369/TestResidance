(() => {
  const MINE_KEY = "tennis-mine-v2";
  const EMAIL_KEY = "tennis-email-v2";
  const HOURS = Array.from({ length: 14 }, (_, i) => 8 + i); // 8h → 22h
  const $ = (id) => document.getElementById(id);

  let taken = {};            // { "YYYY-MM-DD": [heures] } fourni par le serveur
  let mine = JSON.parse(localStorage.getItem(MINE_KEY) || "[]"); // mes réservations sur ce navigateur
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let view = new Date(today.getFullYear(), today.getMonth(), 1);
  let selDate = null, selHour = null;

  const saveMine = () => localStorage.setItem(MINE_KEY, JSON.stringify(mine));
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fromIso = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const fmtDate = (s) => fromIso(s).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const fmtHour = (h) => `${String(h).padStart(2, "0")}h00 – ${String(h + 1).padStart(2, "0")}h00`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isPast = (d, h) => { const dt = fromIso(d); dt.setHours(h); return dt <= new Date(); };
  const isTaken = (d, h) => (taken[d] || []).includes(h);
  const mineAt = (d, h) => mine.find((b) => b.date === d && b.hour === h);

  async function api(path, body) {
    const res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  function toast(msg) {
    $("toast").textContent = msg;
    $("toast").hidden = false;
    setTimeout(() => ($("toast").hidden = true), 5000);
  }

  // Synchronisation : interroge le serveur toutes les 2 s
  async function refresh() {
    try {
      const { ok, data } = await api("/api/taken");
      if (!ok) throw new Error();
      $("offline").hidden = true;
      if (JSON.stringify(data) === JSON.stringify(taken)) return;
      taken = data;
      const before = mine.length;
      mine = mine.filter((b) => isTaken(b.date, b.hour)); // annulée ailleurs
      if (mine.length !== before) saveMine();
      if (selHour !== null && selDate && isTaken(selDate, selHour) && !mineAt(selDate, selHour)) {
        selHour = null;
        $("error").textContent = "";
        toast("Le créneau que vous aviez choisi vient d'être pris par quelqu'un d'autre.");
      }
      renderSlots();
    } catch {
      $("offline").hidden = false;
    }
  }

  function renderCalendar() {
    $("month-label").textContent = view.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    $("prev").disabled = view <= new Date(today.getFullYear(), today.getMonth(), 1);
    const cal = $("calendar");
    cal.innerHTML = ["L", "M", "M", "J", "V", "S", "D"].map((d) => `<div class="dow">${d}</div>`).join("");
    cal.insertAdjacentHTML("beforeend", "<div></div>".repeat((view.getDay() + 6) % 7));
    const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    for (let n = 1; n <= days; n++) {
      const d = new Date(view.getFullYear(), view.getMonth(), n);
      const s = iso(d);
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = n;
      b.className = "day" + (s === iso(today) ? " today" : "") + (s === selDate ? " selected" : "");
      b.disabled = d < today;
      b.setAttribute("aria-label", fmtDate(s));
      b.onclick = () => { selDate = s; selHour = null; renderCalendar(); renderSlots(); };
      cal.appendChild(b);
    }
  }

  function renderSlots() {
    const box = $("slots");
    $("form").hidden = selHour === null;
    if (!selDate) {
      $("slots-title").textContent = "Créneaux";
      box.innerHTML = '<p class="muted">Sélectionnez une date dans le calendrier.</p>';
      return;
    }
    $("slots-title").textContent = fmtDate(selDate);
    box.innerHTML = "";
    HOURS.forEach((h) => {
      const m = mineAt(selDate, h);
      const t = !m && isTaken(selDate, h);
      const past = !m && !t && isPast(selDate, h);
      const state = m ? "mine" : t || past ? "taken" : "";
      const b = document.createElement("button");
      b.type = "button";
      b.className = `slot ${state} ${h === selHour ? "selected" : ""}`;
      b.disabled = !!state;
      b.innerHTML = `${fmtHour(h)}<small>${m ? "Ma réservation" : t ? "Réservé" : past ? "Passé" : "Disponible"}</small>`;
      b.onclick = () => {
        selHour = h;
        $("chosen").textContent = `Court n°1 · ${fmtDate(selDate)} · ${fmtHour(h)}`;
        $("error").textContent = "";
        renderSlots();
        $("form").scrollIntoView({ behavior: "smooth", block: "nearest" });
      };
      box.appendChild(b);
    });
  }

  async function renderList() {
    const email = $("search").value.trim().toLowerCase();
    const list = $("list");
    $("count").textContent = mine.length;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      list.innerHTML = '<li class="muted">Saisissez votre e-mail pour afficher vos réservations.</li>';
      return;
    }
    localStorage.setItem(EMAIL_KEY, email);
    const { ok, data } = await api("/api/lookup", { email }).catch(() => ({ ok: false }));
    if ($("search").value.trim().toLowerCase() !== email) return;
    if (!ok) { list.innerHTML = '<li class="muted">Serveur injoignable.</li>'; return; }
    data.sort((a, b) => (a.date + String(a.hour).padStart(2, "0")).localeCompare(b.date + String(b.hour).padStart(2, "0")));
    list.innerHTML = data.length ? "" : '<li class="muted">Aucune réservation trouvée pour cet e-mail.</li>';
    data.forEach((b) => {
      const past = isPast(b.date, b.hour);
      const li = document.createElement("li");
      li.className = "item" + (past ? " past" : "");
      li.innerHTML = `<div><strong>${fmtDate(b.date)}</strong>
        <span>${fmtHour(b.hour)} · Court n°1 · Code ${esc(b.code)}</span><br>
        <span>${esc(b.name)} · ${esc(b.phone)}</span></div>`;
      const btn = document.createElement("button");
      btn.className = "cancel";
      btn.textContent = "Annuler";
      btn.onclick = async () => {
        if (!confirm(`Annuler la réservation du ${fmtDate(b.date)} à ${fmtHour(b.hour)} ?`)) return;
        const r = await api("/api/cancel", { code: b.code, email });
        if (!r.ok) return alert(r.data.error || "Annulation impossible.");
        mine = mine.filter((x) => x.code !== b.code);
        saveMine();
        await refresh();
        renderList();
      };
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, err = $("error");
    const name = f.elements.name.value.trim(), email = f.elements.email.value.trim().toLowerCase(), phone = f.elements.phone.value.trim();
    if (name.length < 2) return (err.textContent = "Veuillez saisir votre nom.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return (err.textContent = "E-mail invalide.");
    if (!/^[+\d][\d\s.\-()]{7,}$/.test(phone)) return (err.textContent = "Téléphone invalide.");
    const btn = f.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const r = await api("/api/book", { date: selDate, hour: selHour, name, email, phone });
      if (!r.ok) {
        err.textContent = r.data.error || "Erreur.";
        if (r.status === 409) { selHour = null; await refresh(); renderSlots(); }
        return;
      }
      const b = r.data;
      mine.push({ code: b.code, date: b.date, hour: b.hour });
      saveMine();
      taken[b.date] = [...(taken[b.date] || []), b.hour];
      localStorage.setItem(EMAIL_KEY, email);
      $("modal-text").innerHTML = `${esc(name)}, votre court est réservé le <strong>${fmtDate(b.date)}</strong> de <strong>${fmtHour(b.hour)}</strong>.<br>Code de réservation : <strong>${esc(b.code)}</strong>`;
      $("modal").hidden = false;
      f.reset(); selHour = null; err.textContent = "";
      renderSlots();
    } catch {
      err.textContent = "Serveur injoignable, réessayez.";
    } finally {
      btn.disabled = false;
    }
  });

  function tab(name) {
    const book = name === "book";
    $("view-book").hidden = !book;
    $("view-mine").hidden = book;
    $("tab-book").classList.toggle("active", book);
    $("tab-mine").classList.toggle("active", !book);
    $("tab-book").setAttribute("aria-selected", book);
    $("tab-mine").setAttribute("aria-selected", !book);
    if (!book) renderList();
  }

  $("tab-book").onclick = () => tab("book");
  $("tab-mine").onclick = () => tab("mine");
  $("prev").onclick = () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); renderCalendar(); };
  $("next").onclick = () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); renderCalendar(); };
  $("search").oninput = renderList;
  $("modal-close").onclick = () => { $("modal").hidden = true; $("search").value = localStorage.getItem(EMAIL_KEY) || ""; tab("mine"); };

  $("search").value = localStorage.getItem(EMAIL_KEY) || "";
  $("count").textContent = mine.length;
  selDate = iso(today);
  renderCalendar(); renderSlots();
  refresh();
  setInterval(refresh, 2000);
})();
