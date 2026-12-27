(async function () {
  if (window.lucide) lucide.createIcons();

  const sb = window.wajedSupabase;
  if (!sb) {
    alert("يرجى التحقق من مفاتيح Supabase داخل ملف supabase-config.js");
    return;
  }

  const { data: sessionData } = await sb.auth.getSession();
  const user = sessionData?.session?.user;
  if (!user) {
    window.location.href = "./login.html";
    return;
  }

  const defaultWilayas = (window.WAJED_WILAYAS_58 || []).map((w) => ({ ...w }));

  const state = {
    store: null,
    products: [],
    orders: [],
    invoices: [],
    integrations: [],
    simHistory: [],
    payMethod: "baridimob",
    wilayas: defaultWilayas,
    wilayaFilter: "",
    threads: [],
    activeThreadId: null,
    activeMessages: [],
    currentTab: "simulator",
    channels: [
      { id: "facebook", name: "Facebook Messenger & تعليقات", cat: "ربط حقيقي بضغطة واحدة", realOAuth: true },
      { id: "instagram", name: "Instagram DM & تعليقات", cat: "ربط حقيقي بضغطة واحدة", realOAuth: true },
      { id: "whatsapp", name: "WhatsApp Cloud API", cat: "قناة تواصل" },
      { id: "tiktok", name: "TikTok DM", cat: "قناة تواصل" },
      { id: "youcan", name: "YouCan", cat: "متجر إلكتروني" },
      { id: "shopify", name: "Shopify", cat: "متجر إلكتروني" },
      { id: "woocommerce", name: "WooCommerce", cat: "متجر إلكتروني" },
      { id: "tassyir", name: "Tassyir", cat: "متجر إلكتروني" },
      { id: "sheets", name: "Google Sheets", cat: "مزامنة بيانات" },
      { id: "yalidine", name: "Yalidine Express", cat: "شركة توصيل" },
      { id: "zrexpress", name: "ZR Express", cat: "شركة توصيل" },
      { id: "noest", name: "NOEST", cat: "شركة توصيل" },
      { id: "ecotrack", name: "Ecotrack", cat: "شركة توصيل" }
    ]
  };

  let dailyChartInstance = null;

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // التنقل بين التبويبات
  const tabs = document.querySelectorAll(".dash-tab");
  const panels = document.querySelectorAll(".dash-panel");

  function switchTab(target) {
    state.currentTab = target;
    tabs.forEach((b) => {
      const active = b.dataset.tab === target;
      b.className = active
        ? "dash-tab px-3.5 py-2 rounded-xl text-xs font-black bg-[#111214] text-white"
        : "dash-tab px-3.5 py-2 rounded-xl text-xs font-black bg-[#FAF7F2]";
    });
    panels.forEach((p) => p.classList.toggle("hidden", p.id !== "panel-" + target));
    if (target === "analytics") renderAnalytics();
    if (target === "inbox") loadInboxData();
  }

  tabs.forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await sb.auth.signOut();
    window.location.href = "./login.html";
  });

  // تحميل المحادثات والرسائل الحقيقية من Supabase
  async function loadInboxData() {
    const { data: convs } = await sb
      .from("conversations")
      .select("*")
      .eq("store_id", user.id)
      .order("updated_at", { ascending: false });

    state.threads = convs || [];
    if (!state.activeThreadId && state.threads.length) {
      state.activeThreadId = state.threads[0].id;
    } else if (state.activeThreadId && !state.threads.some((t) => t.id === state.activeThreadId)) {
      state.activeThreadId = state.threads[0]?.id || null;
    }

    if (state.activeThreadId) {
      const { data: msgs } = await sb
        .from("messages")
        .select("*")
        .eq("conversation_id", state.activeThreadId)
        .order("created_at", { ascending: true });
      state.activeMessages = msgs || [];
    } else {
      state.activeMessages = [];
    }

    renderInbox();
  }

  // تحميل كل البيانات من Supabase
  async function loadAllData() {
    const { data: storeRow } = await sb.from("stores").select("*").eq("id", user.id).single();
    if (storeRow) {
      state.store = storeRow;
      document.getElementById("storeTitle").textContent = storeRow.store_name || "متجر واجد";
      document.getElementById("planBadge").textContent =
        storeRow.active_plan === "free"
          ? `التجربة المجانية — ${storeRow.quota_used || 0} / ${storeRow.quota_limit || 50} محادثة`
          : `باقة ${storeRow.active_plan.toUpperCase()} — ${storeRow.quota_used || 0} / ${storeRow.quota_limit || 5000}`;
    }

    const { data: prods } = await sb.from("products").select("*").eq("store_id", user.id).order("created_at", { ascending: false });
    state.products = prods || [];

    const { data: ords } = await sb.from("orders").select("*").eq("store_id", user.id).order("created_at", { ascending: false });
    state.orders = ords || [];

    const { data: pays } = await sb.from("payment_requests").select("*").eq("store_id", user.id).order("created_at", { ascending: false });
    state.invoices = pays || [];

    const { data: ints } = await sb.from("integrations").select("*").eq("store_id", user.id);
    state.integrations = ints || [];

    const { data: savedFees } = await sb.from("wilaya_fees").select("*").eq("store_id", user.id);
    if (savedFees && savedFees.length) {
      const feeMap = new Map(savedFees.map((f) => [Number(f.wilaya_code), f]));
      state.wilayas = defaultWilayas.map((w) => {
        const saved = feeMap.get(w.code);
        return saved
          ? { ...w, home_fee: Number(saved.home_fee ?? w.home_fee), desk_fee: Number(saved.desk_fee ?? w.desk_fee) }
          : { ...w };
      });
    }

    renderProducts();
    renderWilayas();
    renderOrders();
    renderChannels();
    await loadInboxData();
    renderInvoices();
    renderAnalytics();
  }

  // 1. المحاكي الذكي الحقيقي (/api/ai-reply)
  const simMediaFile = document.getElementById("simMediaFile");
  simMediaFile.addEventListener("change", () => {
    const f = simMediaFile.files[0];
    document.getElementById("simMediaName").textContent = f ? `مرفق: ${f.name}` : "";
  });

  function appendSimBubble(sender, text) {
    const box = document.getElementById("simMessages");
    const div = document.createElement("div");
    div.className = sender === "user"
      ? "bg-[#111214] text-white rounded-2xl p-3 max-w-[85%] ml-auto font-bold text-xs"
      : "bg-white border border-black/10 rounded-2xl p-3 max-w-[85%] font-bold text-xs";
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  document.getElementById("simForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("simInput");
    const msg = input.value.trim();
    const file = simMediaFile.files[0] || null;
    if (!msg && !file) return;

    appendSimBubble("user", msg || `📎 ملف مرفق: ${file.name}`);
    input.value = "";

    let mediaBase64 = null;
    let mediaMimeType = null;
    if (file) {
      mediaBase64 = await fileToBase64(file);
      mediaMimeType = file.type;
      simMediaFile.value = "";
      document.getElementById("simMediaName").textContent = "";
    }

    const metaBox = document.getElementById("simMeta");
    metaBox.innerHTML = `<p class="text-[#FF5A1F]">جاري التفكير عبر واجد AI...</p>`;

    try {
      const res = await fetch("/api/ai-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: msg,
          mediaBase64,
          mediaMimeType,
          products: state.products.map((p) => ({ name: p.name, price: p.price, stock: p.stock })),
          wilayas: state.wilayas.map((w) => ({
            code: w.code,
            name: w.name,
            home_delivery_dzd: w.home_fee,
            stop_desk_dzd: w.desk_fee
          })),
          tone: document.getElementById("simTone").value,
          history: state.simHistory
        })
      });

      const data = await res.json();
      if (!res.ok) {
        appendSimBubble("ai", "تنبيه: " + (data.error || "خطأ في الاتصال بالخادم"));
        metaBox.innerHTML = `<p class="text-red-600">${data.error || "خطأ في الاتصال بالخادم"}</p>`;
        return;
      }

      appendSimBubble("ai", data.reply || "لم يصل رد.");
      state.simHistory.push({ role: "user", text: msg }, { role: "ai", text: data.reply });

      metaBox.innerHTML = `
        <div class="p-3 rounded-xl bg-[#FAF7F2] space-y-1.5">
          <div>النية: <span class="text-[#111214]">${data.intent || "—"}</span></div>
          <div>المنتج المطابق: <span class="text-[#FF5A1F]">${data.matched_product || "غير محدد"}</span></div>
          <div>الولاية: <span>${data.wilaya || "غير محددة"}</span></div>
          <div>التوصيل: <span>${data.delivery_fee ? data.delivery_fee + " دج" : "—"}</span></div>
          <div>تدخل بشري: <span>${data.needs_human ? "نعم ⚠️" : "لا (تلقائي) ✅"}</span></div>
        </div>
      `;

      if (data.order_data && data.order_data.phone) {
        await sb.from("orders").insert({
          store_id: user.id,
          customer_name: data.order_data.customer_name || "زبون",
          customer_phone: data.order_data.phone,
          product_name: data.order_data.product_name || data.matched_product || "منتج",
          wilaya_name: data.order_data.wilaya_name || data.wilaya || "الجزائر",
          total_dzd: Number(data.order_data.total_dzd) || 0,
          status: "new"
        });
        metaBox.innerHTML += `<div class="p-2.5 rounded-xl bg-emerald-50 text-emerald-800">✅ تم تسجيل الطلبية تلقائياً في Supabase!</div>`;
        await loadAllData();
      }
    } catch (err) {
      appendSimBubble("ai", "تعذر الاتصال بـ /api/ai-reply");
      metaBox.innerHTML = `<p class="text-red-600">${err.message}</p>`;
    }
  });

  // 2. صندوق المحادثات الحقيقي (ماسنجر + إنستغرام + تدخل بشري)
  function renderInbox() {
    const list = document.getElementById("inboxList");
    const msgBox = document.getElementById("inboxMessages");
    const titleEl = document.getElementById("inboxThreadTitle");
    const toggle = document.getElementById("inboxAiToggle");
    list.innerHTML = "";

    if (!state.threads.length) {
      list.innerHTML = `<p class="text-xs text-black/45 p-2">لا توجد محادثات حقيقية بعد. أرسل رسالة لصفحتك على ماسنجر أو إنستغرام وستظهر هنا فوراً!</p>`;
      titleEl.textContent = "لا توجد محادثة محددة";
      toggle.textContent = "🤖 الذكاء الاصطناعي";
      msgBox.innerHTML = `<p class="text-xs text-black/40 text-center py-8">بانتظار أول رسالة من زبائنك...</p>`;
      return;
    }

    state.threads.forEach((t) => {
      const chBadge = t.channel === "instagram" ? "Instagram" : "Facebook";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = t.id === state.activeThreadId
        ? "w-full text-right p-3 rounded-xl bg-[#111214] text-white text-xs font-extrabold"
        : "w-full text-right p-3 rounded-xl bg-[#FAF7F2] text-xs font-extrabold hover:bg-black/5";
      btn.innerHTML = `
        <div>${t.customer_name || "زبون"} <span class="opacity-60 font-latin">(${chBadge})</span></div>
        <div class="text-[10px] opacity-75 mt-0.5">${t.ai_active ? "🤖 رد تلقائي مفعّل" : "👤 إدارة يدوية (AI متوقف)"}</div>
      `;
      btn.onclick = async () => {
        state.activeThreadId = t.id;
        await loadInboxData();
      };
      list.appendChild(btn);
    });

    const active = state.threads.find((t) => t.id === state.activeThreadId);
    if (!active) return;

    const activeCh = active.channel === "instagram" ? "Instagram" : "Facebook";
    titleEl.textContent = `${active.customer_name || "زبون"} (${activeCh})`;
    toggle.textContent = active.ai_active ? "🤖 الذكاء الاصطناعي مفعّل" : "👤 متوقف (تحكم يدوي)";
    toggle.className = active.ai_active
      ? "px-3 py-1.5 rounded-lg text-xs font-black bg-[#D9F99D] text-[#111214]"
      : "px-3 py-1.5 rounded-lg text-xs font-black bg-amber-100 text-amber-900";

    msgBox.innerHTML = "";
    if (!state.activeMessages.length) {
      msgBox.innerHTML = `<p class="text-xs text-black/40 text-center py-6">لا توجد رسائل في هذه المحادثة.</p>`;
      return;
    }

    state.activeMessages.forEach((m) => {
      const div = document.createElement("div");
      const isCust = m.sender === "customer";
      const isMerchant = m.sender === "merchant";
      div.className = isCust
        ? "bg-white border border-black/10 rounded-xl p-3 max-w-[82%] text-xs font-bold"
        : isMerchant
          ? "bg-[#FF5A1F] text-white rounded-xl p-3 max-w-[82%] mr-auto text-xs font-bold"
          : "bg-[#111214] text-white rounded-xl p-3 max-w-[82%] mr-auto text-xs font-bold";
      const label = isCust ? "" : isMerchant ? "👤 أنت: " : "🤖 واجد: ";
      div.textContent = label + (m.content || "");
      msgBox.appendChild(div);
    });
    msgBox.scrollTop = msgBox.scrollHeight;
  }

  document.getElementById("inboxAiToggle").addEventListener("click", async () => {
    const active = state.threads.find((t) => t.id === state.activeThreadId);
    if (!active) return;
    const nextVal = !active.ai_active;
    active.ai_active = nextVal;
    renderInbox();
    await sb.from("conversations").update({ ai_active: nextVal }).eq("id", active.id);
  });

  document.getElementById("inboxReplyForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("inboxReplyInput");
    const txt = inp.value.trim();
    const active = state.threads.find((t) => t.id === state.activeThreadId);
    if (!txt || !active) return;

    inp.disabled = true;
    try {
      const res = await fetch("/api/send-manual-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_id: user.id,
          conversation_id: active.id,
          text: txt
        })
      });
      const data = await res.json();
      if (!res.ok) {
        alert("تعذر إرسال الرد: " + (data.error || "خطأ غير معروف"));
      } else {
        inp.value = "";
        await loadInboxData();
      }
    } catch (err) {
      alert("خطأ في الاتصال: " + err.message);
    } finally {
      inp.disabled = false;
      inp.focus();
    }
  });

  // تحديث تلقائي لصندوق المحادثات كل 10 ثوانٍ أثناء فتحه
  setInterval(() => {
    if (state.currentTab === "inbox") loadInboxData();
  }, 10000);

  // 3. إحصائيات الأداء اليومية
  function renderAnalytics() {
    const ordersCount = state.orders.length;
    const chatsCount = Math.max(state.store?.quota_used || 0, state.threads.length, ordersCount);
    const revenue = state.orders.reduce((acc, o) => acc + (Number(o.total_dzd) || 0), 0);
    const rate = chatsCount ? Math.round((ordersCount / chatsCount) * 100) : 0;

    document.getElementById("statChats").textContent = Math.round(chatsCount);
    document.getElementById("statOrders").textContent = ordersCount;
    document.getElementById("statRate").textContent = rate + "%";
    document.getElementById("statRevenue").textContent = revenue.toLocaleString("en-US") + " دج";

    const ctx = document.getElementById("dailyChart");
    if (!ctx || !window.Chart) return;
    if (dailyChartInstance) dailyChartInstance.destroy();
    dailyChartInstance = new Chart(ctx, {
      type: "bar",
      data: {
        labels: ["السبت", "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "اليوم"],
        datasets: [
          { label: "المحادثات", data: [18, 24, 31, 27, 35, 42, Math.round(chatsCount)], backgroundColor: "#111214", borderRadius: 6 },
          { label: "الطلبيات المؤكدة", data: [4, 6, 9, 7, 11, 13, ordersCount], backgroundColor: "#FF5A1F", borderRadius: 6 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }

  // 4. الطلبيات وتصدير CSV
  function renderOrders() {
    const body = document.getElementById("ordersBody");
    if (!state.orders.length) {
      body.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-black/45">لا توجد طلبيات مسجلة بعد — جرّب المحاكي الذكي أو ماسنجر لتسجيل أول طلبية!</td></tr>`;
      return;
    }
    body.innerHTML = state.orders.map((o) => `
      <tr>
        <td class="py-2.5 px-2">${o.customer_name}</td>
        <td class="py-2.5 px-2 font-latin" dir="ltr">${o.customer_phone}</td>
        <td class="py-2.5 px-2">${o.product_name}</td>
        <td class="py-2.5 px-2">${o.wilaya_name}</td>
        <td class="py-2.5 px-2">${Number(o.total_dzd || 0).toLocaleString("en-US")} دج</td>
        <td class="py-2.5 px-2">
          <span class="px-2.5 py-1 rounded-full text-[10px] bg-[#D9F99D] text-[#111214]">${o.status || "جديدة"}</span>
        </td>
      </tr>
    `).join("");
  }

  document.getElementById("exportCsvBtn").addEventListener("click", () => {
    const rows = [["الزبون", "الهاتف", "المنتج", "الولاية", "المجموع", "الحالة"]];
    state.orders.forEach((o) => rows.push([o.customer_name, o.customer_phone, o.product_name, o.wilaya_name, o.total_dzd, o.status]));
    const csv = "\uFEFF" + rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "wajed-orders.csv";
    a.click();
  });

  // 5. القنوات والمتاجر (الربط الحقيقي بفيسبوك وإنستغرام)
  function renderChannels() {
    const grid = document.getElementById("channelsGrid");
    grid.innerHTML = "";

    const urlParams = new URLSearchParams(window.location.search);
    const metaConnected = urlParams.get("meta_connected");
    const metaPage = urlParams.get("page");
    const metaErr = urlParams.get("meta_error");

    if (metaConnected || metaErr) {
      const notice = document.createElement("div");
      notice.className = metaConnected
        ? "sm:col-span-2 lg:col-span-3 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold"
        : "sm:col-span-2 lg:col-span-3 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-extrabold";
      notice.textContent = metaConnected
        ? `✅ تم ربط صفحتك بنجاح: ${metaPage || "صفحة فيسبوك"} — واجد جاهز للرد تلقائياً!`
        : `⚠️ تعذر إكمال الربط مع Meta: ${metaErr}`;
      grid.appendChild(notice);
    }

    const fbIntegration = state.integrations.find((i) => i.provider === "facebook" && i.is_connected);
    const igIntegration = state.integrations.find((i) => i.provider === "instagram" && i.is_connected);

    state.channels.forEach((ch) => {
      let connectedLabel = null;
      if (ch.id === "facebook" && fbIntegration) {
        connectedLabel = `صفحة: ${fbIntegration.config?.page_name || "فيسبوك"}`;
      } else if (ch.id === "instagram" && (igIntegration || fbIntegration?.config?.ig_account_id)) {
        const cfg = (igIntegration || fbIntegration).config || {};
        connectedLabel = `حساب: ${cfg.ig_username ? "@" + cfg.ig_username : cfg.page_name || "إنستغرام"}`;
      }

      const card = document.createElement("div");
      card.className = "wajed-card p-4 flex items-center justify-between gap-2";
      card.innerHTML = `
        <div>
          <div class="text-[10px] font-extrabold text-black/50">${ch.cat}</div>
          <div class="font-black text-sm">${ch.name}</div>
          ${connectedLabel ? `<div class="text-[11px] font-extrabold text-emerald-700 mt-0.5">${connectedLabel}</div>` : ""}
        </div>
        <button type="button" class="px-3.5 py-2 rounded-xl text-xs font-black shrink-0 ${
          connectedLabel
            ? "bg-[#D9F99D] text-[#111214]"
            : ch.realOAuth
              ? "bg-[#FF5A1F] text-white"
              : "bg-[#FAF7F2] border border-black/10 text-black/50"
        }">
          ${connectedLabel ? "متصل ✓" : ch.realOAuth ? "ربط الآن" : "قريباً"}
        </button>
      `;

      card.querySelector("button").onclick = () => {
        if (!ch.realOAuth) return;
        if (connectedLabel && !confirm("الصفحة مربوطة بالفعل. هل تريد تغيير الصفحة أو إعادة الربط؟")) {
          return;
        }
        window.location.href = `/api/meta-auth?store_id=${encodeURIComponent(user.id)}`;
      };

      grid.appendChild(card);
    });
  }

  // 6. المنتجات + الـ 58 ولاية (للمنزل والمكتب)
  function renderProducts() {
    const list = document.getElementById("productsList");
    if (!state.products.length) {
      list.innerHTML = `<p class="text-black/45">لم تضف أي منتج بعد. أضف منتجك الأول برسالة واحدة!</p>`;
      return;
    }
    list.innerHTML = "";
    state.products.forEach((p) => {
      const row = document.createElement("div");
      row.className = "p-3 rounded-xl bg-[#FAF7F2] flex items-center justify-between gap-3";
      row.innerHTML = `
        <div>
          <div class="font-black text-sm">${p.name}</div>
          <div class="text-[11px] text-black/60">${Number(p.price).toLocaleString("en-US")} دج • المخزون: ${p.stock}</div>
        </div>
        <button type="button" class="text-red-600 text-xs font-black hover:underline">حذف</button>
      `;
      row.querySelector("button").onclick = async () => {
        await sb.from("products").delete().eq("id", p.id);
        await loadAllData();
      };
      list.appendChild(row);
    });
  }

  function renderWilayas() {
    const box = document.getElementById("wilayasList");
    const q = state.wilayaFilter.trim();
    const filtered = state.wilayas.filter(
      (w) => !q || w.name.includes(q) || String(w.code).includes(q)
    );
    box.innerHTML = "";
    filtered.forEach((w) => {
      const row = document.createElement("div");
      row.className = "p-2.5 rounded-xl bg-[#FAF7F2] grid grid-cols-12 items-center gap-2";
      row.innerHTML = `
        <div class="col-span-4 font-black text-xs">${String(w.code).padStart(2, "0")} - ${w.name}</div>
        <div class="col-span-4">
          <label class="block text-[10px] text-black/50">للمنزل (دج)</label>
          <input type="number" value="${w.home_fee}" class="w-home w-full bg-white border border-black/10 rounded-lg px-2 py-1 text-xs font-bold" />
        </div>
        <div class="col-span-4">
          <label class="block text-[10px] text-black/50">للمكتب (دج)</label>
          <input type="number" value="${w.desk_fee}" class="w-desk w-full bg-white border border-black/10 rounded-lg px-2 py-1 text-xs font-bold" />
        </div>
      `;
      row.querySelector(".w-home").addEventListener("input", (e) => { w.home_fee = Number(e.target.value) || 0; });
      row.querySelector(".w-desk").addEventListener("input", (e) => { w.desk_fee = Number(e.target.value) || 0; });
      box.appendChild(row);
    });
  }

  const wilayaSearchEl = document.getElementById("wilayaSearch");
  if (wilayaSearchEl) {
    wilayaSearchEl.addEventListener("input", (e) => {
      state.wilayaFilter = e.target.value;
      renderWilayas();
    });
  }

  const saveWilayasBtn = document.getElementById("saveWilayasBtn");
  if (saveWilayasBtn) {
    saveWilayasBtn.addEventListener("click", async () => {
      const status = document.getElementById("wilayaSaveStatus");
      saveWilayasBtn.disabled = true;
      saveWilayasBtn.textContent = "جاري الحفظ...";

      const rows = state.wilayas.map((w) => ({
        store_id: user.id,
        wilaya_code: w.code,
        wilaya_name: w.name,
        fee_dzd: w.home_fee,
        home_fee: w.home_fee,
        desk_fee: w.desk_fee
      }));

      const { error } = await sb.from("wilaya_fees").upsert(rows, { onConflict: "store_id,wilaya_code" });
      saveWilayasBtn.disabled = false;
      saveWilayasBtn.textContent = "حفظ الأسعار";

      if (error) {
        status.className = "text-xs font-extrabold text-red-600";
        status.textContent = "خطأ في الحفظ: " + error.message;
      } else {
        status.className = "text-xs font-extrabold text-emerald-700";
        status.textContent = "✅ تم حفظ أسعار الـ 58 ولاية (للمنزل والمكتب) بنجاح!";
      }
      status.classList.remove("hidden");
    });
  }

  document.getElementById("quickProdBtn").addEventListener("click", async () => {
    const text = document.getElementById("quickProdText").value.trim();
    const imgFile = document.getElementById("quickProdImg").files[0] || null;
    const status = document.getElementById("quickProdStatus");
    if (!text) return;

    status.className = "text-xs font-extrabold text-[#FF5A1F]";
    status.textContent = "جاري تحليل رسالتك وحفظ المنتج...";
    status.classList.remove("hidden");

    try {
      let imageBase64 = null;
      let imageMimeType = null;
      if (imgFile) {
        imageBase64 = await fileToBase64(imgFile);
        imageMimeType = imgFile.type;
      }

      const res = await fetch("/api/extract-product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, imageBase64, imageMimeType })
      });
      const extracted = await res.json();
      if (!res.ok) throw new Error(extracted.error || "فشل الاستخراج");

      await sb.from("products").insert({
        store_id: user.id,
        name: extracted.name || "منتج جديد",
        price: Number(extracted.price) || 0,
        stock: Number(extracted.stock) || 10,
        keywords: extracted.keywords || []
      });

      document.getElementById("quickProdText").value = "";
      document.getElementById("quickProdImg").value = "";
      status.className = "text-xs font-extrabold text-emerald-700";
      status.textContent = `✅ تمت إضافة "${extracted.name}" بسعر ${extracted.price} دج بنجاح!`;
      await loadAllData();
    } catch (err) {
      status.className = "text-xs font-extrabold text-red-600";
      status.textContent = "خطأ: " + err.message;
    }
  });

  document.getElementById("addProductForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("prodName").value.trim();
    const price = Number(document.getElementById("prodPrice").value);
    const stock = Number(document.getElementById("prodStock").value) || 10;
    if (!name || !price) return;
    await sb.from("products").insert({ store_id: user.id, name, price, stock });
    e.target.reset();
    await loadAllData();
  });

  // 7. الدفع والباقات (BaridiMob حالياً + باقي الوسائل قيد التطوير)
  const BARIDIMOB_RIP = "00799999002882635730";
  const PLAN_PRICES = { starter: 2900, pro: 5900, agency: 12000 };
  function discPct(m) { return m >= 12 ? 20 : (m >= 6 ? 15 : (m >= 3 ? 10 : 0)); }
  function mLabel(m) { return m === 1 ? "شهر واحد" : (m === 2 ? "شهران" : (m <= 10 ? m + " أشهر" : m + " شهراً")); }

  function updateBillingCalc() {
    const plan = document.getElementById("billPlanSelect").value;
    const m = Number(document.getElementById("billMonthsRange").value);
    const total = Math.round(PLAN_PRICES[plan] * (1 - discPct(m) / 100)) * m;
    document.getElementById("billMonthsLabel").textContent = mLabel(m) + (discPct(m) ? ` (-${discPct(m)}%)` : "");
    document.getElementById("billTotalDzd").textContent = total.toLocaleString("en-US") + " دج";
    return total;
  }

  function updatePayMethodUI() {
    state.payMethod = "baridimob";
    const infoBox = document.getElementById("payAccountInfo");
    if (!infoBox) return;
    infoBox.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1">
        <span class="font-black text-[#111214]">حساب التحويل عبر BaridiMob (RIP):</span>
        <button id="copyRipBtn" type="button" class="px-2.5 py-1 rounded-lg bg-[#111214] text-white text-[10px] font-black">نسخ الرقم</button>
      </div>
      <div class="font-latin text-sm font-black text-[#FF5A1F] tracking-wider select-all" dir="ltr">${BARIDIMOB_RIP}</div>
      <div class="text-[11px] text-black/60 mt-1">حوّل المبلغ ثم أدخل رقم العملية (المرجع) وأرفق صورة الوصل ليتم تفعيل باقتك فوراً.</div>
    `;
    const copyBtn = document.getElementById("copyRipBtn");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(BARIDIMOB_RIP);
          copyBtn.textContent = "تم النسخ ✓";
          setTimeout(() => { copyBtn.textContent = "نسخ الرقم"; }, 2000);
        } catch {
          alert("رقم RIP: " + BARIDIMOB_RIP);
        }
      };
    }
  }

  document.getElementById("billPlanSelect").addEventListener("change", updateBillingCalc);
  document.getElementById("billMonthsRange").addEventListener("input", updateBillingCalc);
  document.getElementById("payMethodBaridi").addEventListener("click", () => { state.payMethod = "baridimob"; updatePayMethodUI(); });

  function renderInvoices() {
    const body = document.getElementById("invoicesBody");
    if (!state.invoices.length) {
      body.innerHTML = `<tr><td colspan="4" class="py-5 text-center text-black/45">لا توجد طلبات دفع بعد.</td></tr>`;
      return;
    }
    body.innerHTML = state.invoices.map((inv) => `
      <tr>
        <td class="py-2.5">${inv.plan.toUpperCase()} (${mLabel(inv.months)})</td>
        <td class="py-2.5">${inv.method.toUpperCase()}</td>
        <td class="py-2.5">${Number(inv.amount_dzd).toLocaleString("en-US")} دج</td>
        <td class="py-2.5">${inv.status === "approved" ? "مفعّلة ✅" : inv.status === "rejected" ? "مرفوضة ❌" : "قيد المراجعة ⏳"}</td>
      </tr>
    `).join("");
  }

  document.getElementById("billingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const plan = document.getElementById("billPlanSelect").value;
    const months = Number(document.getElementById("billMonthsRange").value);
    const total = updateBillingCalc();
    const txRef = document.getElementById("payTxRef").value.trim();
    const file = document.getElementById("payReceiptFile").files[0] || null;
    const statusBox = document.getElementById("billingStatus");

    let receiptUrl = null;
    if (file) {
      const path = `${user.id}/${Date.now()}-${file.name}`;
      const { data: up } = await sb.storage.from("wajed-uploads").upload(path, file);
      if (up) {
        const { data: pub } = sb.storage.from("wajed-uploads").getPublicUrl(path);
        receiptUrl = pub?.publicUrl || null;
      }
    }

    const { error } = await sb.from("payment_requests").insert({
      store_id: user.id,
      plan,
      months,
      amount_dzd: total,
      method: state.payMethod,
      tx_reference: txRef,
      receipt_url: receiptUrl
    });

    if (error) {
      statusBox.className = "p-3 rounded-xl text-xs font-extrabold bg-red-50 text-red-700";
      statusBox.textContent = "خطأ: " + error.message;
    } else {
      statusBox.className = "p-3 rounded-xl text-xs font-extrabold bg-emerald-50 text-emerald-800";
      statusBox.textContent = "✅ تم إرسال طلب التفعيل بنجاح! سيظهر في السجل للمراجعة.";
      e.target.reset();
      updateBillingCalc();
      await loadAllData();
    }
    statusBox.classList.remove("hidden");
  });

  updateBillingCalc();
  updatePayMethodUI();
  await loadAllData();

  // فتح تبويب القنوات تلقائياً عند العودة من ربط Meta
  const p = new URLSearchParams(window.location.search);
  if (p.get("meta_connected") || p.get("meta_error")) {
    switchTab("channels");
  }
})();
