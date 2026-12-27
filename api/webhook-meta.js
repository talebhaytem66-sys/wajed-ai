export default async function handler(req, res) {
  // 1. Meta Webhook Verification (GET)
  if (req.method === 'GET') {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const verifyToken = (process.env.META_VERIFY_TOKEN || 'wajed_meta_2026').trim();

    if (mode === 'subscribe' && token === verifyToken) {
      return res.status(200).send(challenge);
    }
    return res.status(403).send('Forbidden');
  }

  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  const body = req.body || {};
  if (body.object !== 'page' && body.object !== 'instagram') {
    return res.status(200).send('EVENT_RECEIVED');
  }

  const supabaseUrl = (process.env.SUPABASE_URL || 'https://vggelbfryncjhbcfklsk.supabase.co').trim();
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

  const sbHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json'
  };

  try {
    // Load all connected Meta integrations once
    const intRes = await fetch(
      `${supabaseUrl}/rest/v1/integrations?is_connected=eq.true&select=store_id,provider,config`,
      { headers: sbHeaders }
    );
    const integrations = intRes.ok ? await intRes.json() : [];

    for (const entry of body.entry || []) {
      const entryId = String(entry.id || '');
      const messagingEvents = entry.messaging || [];
      if (!messagingEvents.length) continue;

      // Find the merchant store connected to this Facebook Page or IG Account
      const matched = integrations.find(
        (i) =>
          String(i.config?.page_id || '') === entryId ||
          String(i.config?.ig_account_id || '') === entryId
      );

      const pageToken = (matched?.config?.page_access_token || process.env.META_PAGE_ACCESS_TOKEN || '').trim();
      const storeId = matched?.store_id || null;
      if (!pageToken) continue;

      // Load store details, products, and wilaya fees in parallel
      let storeName = matched?.config?.page_name || 'المتجر';
      let productsText = 'لا توجد منتجات مسجلة حالياً.';
      let wilayasText = 'التوصيل متوفر لكل 58 ولاية.';

      if (storeId) {
        const [stRes, prRes, wiRes] = await Promise.all([
          fetch(`${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(storeId)}&select=*&limit=1`, { headers: sbHeaders }),
          fetch(`${supabaseUrl}/rest/v1/products?store_id=eq.${encodeURIComponent(storeId)}&select=*&limit=30`, { headers: sbHeaders }),
          fetch(`${supabaseUrl}/rest/v1/wilaya_fees?store_id=eq.${encodeURIComponent(storeId)}&select=*&limit=58`, { headers: sbHeaders })
        ]);

        const st = stRes.ok ? await stRes.json() : [];
        const pr = prRes.ok ? await prRes.json() : [];
        const wi = wiRes.ok ? await wiRes.json() : [];

        if (st[0]) storeName = st[0].store_name || st[0].name || storeName;
        if (pr.length) {
          productsText = pr
            .map((p) => `- ${p.name || p.title}: ${p.price} دج${p.description ? ' (' + p.description + ')' : ''}`)
            .join('\n');
        }
        if (wi.length) {
          wilayasText = wi
            .map((w) => `${w.wilaya_code || ''} ${w.wilaya_name || w.name || ''}: منزل ${w.home_fee}دج / مكتب ${w.desk_fee}دج`)
            .join(' | ');
        }
      }

      for (const event of messagingEvents) {
        const senderId = event.sender?.id;
        const msg = event.message;
        if (!senderId || !msg || msg.is_echo) continue;

        const userText = (msg.text || '').trim();
        if (!userText) continue;

        // Generate fast Algerian Darija sales reply with Gemini
        const systemPrompt = `أنت "واجد"، مساعد مبيعات ذكي لمتجر "${storeName}" في الجزائر.
تحدث بالدارجة الجزائرية المحترمة والودودة (رد قصير، مباشر، ومقنع في 2 إلى 4 أسطر كحد أقصى).
المنتجات المتوفرة:
${productsText}

أسعار التوصيل حسب الولاية:
${wilayasText}

القواعد:
- أجب بدقة عن السعر والتوصيل من البيانات أعلاه فقط ولا تخترع أسعاراً.
- إذا أراد الزبون الطلب، اطلب منه: الاسم الكامل، رقم الهاتف، الولاية، البلدية، ونوع التوصيل (للمنزل أو للمكتب).`;

        let replyText = 'مرحباً بك خويا! وصلتنا رسالتك وراح نردو عليك بالتفصيل في لحظة.';

        if (geminiKey) {
          const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
          for (const model of models) {
            try {
              const gRes = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    system_instruction: { parts: [{ text: systemPrompt }] },
                    contents: [{ role: 'user', parts: [{ text: userText }] }],
                    generationConfig: { temperature: 0.6, maxOutputTokens: 250 }
                  })
                }
              );
              const gData = await gRes.json();
              const text = gData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
              if (text) {
                replyText = text;
                break;
              }
            } catch (_) {}
          }
        }

        // Send reply back to customer via Meta Graph API
        await fetch(
          `https://graph.facebook.com/v22.0/me/messages?access_token=${encodeURIComponent(pageToken)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recipient: { id: senderId },
              messaging_type: 'RESPONSE',
              message: { text: replyText }
            })
          }
        );
      }
    }
  } catch (err) {
    console.error('Webhook error:', err);
  }

  return res.status(200).send('EVENT_RECEIVED');
}
