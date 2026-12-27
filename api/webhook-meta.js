export default async function handler(req, res) {
  // 1. تحقق Meta من رابط الـ Webhook (GET)
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && token === (process.env.META_VERIFY_TOKEN || "").trim()) {
      return res.status(200).send(challenge);
    }
    return res.status(403).send("Forbidden");
  }

  // 2. استقبال الرسائل الواردة والرد عليها تلقائياً (POST)
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const pageToken = (process.env.META_PAGE_ACCESS_TOKEN || "").trim();
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  const sbUrl = (process.env.SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  try {
    const entries = req.body?.entry || [];

    for (const entry of entries) {
      const messagingEvents = entry.messaging || [];
      for (const event of messagingEvents) {
        const senderId = event.sender?.id;
        const text = event.message?.text;
        const isEcho = event.message?.is_echo;

        // تجاهل رسائل البوت نفسه أو الأحداث الفارغة
        if (!senderId || !text || isEcho) continue;

        // جلب منتجات المتجر وأسعار التوصيل من Supabase
        let products = [];
        let wilayas = [];
        let storeId = null;

        if (sbUrl && sbKey) {
          const headers = { apikey: sbKey, Authorization: `Bearer ${sbKey}` };
          const [storesRes, prodsRes, feesRes] = await Promise.all([
            fetch(`${sbUrl}/rest/v1/stores?select=id,store_name,ai_tone&limit=1`, { headers }),
            fetch(`${sbUrl}/rest/v1/products?select=name,price,stock&limit=50`, { headers }),
            fetch(`${sbUrl}/rest/v1/wilaya_fees?select=wilaya_code,wilaya_name,home_fee,desk_fee&limit=60`, { headers })
          ]);
          const stores = await storesRes.json();
          if (Array.isArray(stores) && stores[0]) storeId = stores[0].id;
          const pData = await prodsRes.json();
          if (Array.isArray(pData)) products = pData;
          const fData = await feesRes.json();
          if (Array.isArray(fData)) wilayas = fData;
        }

        const compactWilayas = wilayas
          .map((w) => `${w.wilaya_code}:${w.wilaya_name}(دار:${w.home_fee},مكتب:${w.desk_fee})`)
          .join(" | ");

        // توليد الرد بالدارجة الجزائرية عبر Gemini السريع
        let replyText = "مرحبا خويا! وصلتنا رسالتك وراح نردو عليك في أقرب وقت.";
        let orderData = null;

        if (geminiKey) {
          const systemPrompt = `أنت "واجد"، مساعد مبيعات ذكي لمتجر إلكتروني جزائري. تكلم بالدارجة الجزائرية الودودة والطبيعية.
المنتجات: ${JSON.stringify(products)}
أسعار التوصيل: ${compactWilayas || "الجزائر 400، باقي الولايات بين 600 و900 دج"}
أرجع JSON فقط: {"reply":"ردك المختصر للزبون","order_data":null}
وإذا أعطى الزبون اسمه ورقم هاتفه الجزائري والولاية اجعل order_data: {"customer_name":"...","phone":"...","product_name":"...","wilaya_name":"...","total_dzd":0}`;

          const gRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                system_instruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: "user", parts: [{ text }] }],
                generationConfig: { responseMimeType: "application/json", temperature: 0.3 }
              })
            }
          );

          const gData = await gRes.json();
          const raw = gData?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (raw) {
            const parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim());
            if (parsed.reply) replyText = parsed.reply;
            if (parsed.order_data && parsed.order_data.phone) orderData = parsed.order_data;
          }
        }

        // إرسال الرد فعلياً للزبون على فيسبوك ماسنجر
        if (pageToken) {
          await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageToken)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              recipient: { id: senderId },
              message: { text: replyText }
            })
          });
        }

        // حفظ الطلبية تلقائياً في Supabase إذا اكتملت بيانات الزبون
        if (orderData && storeId && sbUrl && sbKey) {
          await fetch(`${sbUrl}/rest/v1/orders`, {
            method: "POST",
            headers: {
              apikey: sbKey,
              Authorization: `Bearer ${sbKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              store_id: storeId,
              customer_name: orderData.customer_name || "زبون فيسبوك",
              customer_phone: orderData.phone,
              product_name: orderData.product_name || "منتج",
              wilaya_name: orderData.wilaya_name || "الجزائر",
              total_dzd: Number(orderData.total_dzd) || 0,
              status: "new"
            })
          });
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error("Webhook error:", err);
    return res.status(200).json({ received: true, note: err.message });
  }
}
