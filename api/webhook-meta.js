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

  const channel = body.object === 'instagram' ? 'instagram' : 'facebook';
  const supabaseUrl = (process.env.SUPABASE_URL || 'https://vggelbfryncjhbcfklsk.supabase.co').trim();
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

  const sbHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };

  try {
    const intRes = await fetch(
      `${supabaseUrl}/rest/v1/integrations?is_connected=eq.true&select=store_id,provider,config`,
      { headers: sbHeaders }
    );
    const integrations = intRes.ok ? await intRes.json() : [];

    for (const entry of body.entry || []) {
      const entryId = String(entry.id || '');
      const messagingEvents = entry.messaging || [];
      if (!messagingEvents.length) continue;

      const matched = integrations.find(
        (i) =>
          String(i.config?.page_id || '') === entryId ||
          String(i.config?.ig_account_id || '') === entryId
      );

      const pageToken = (matched?.config?.page_access_token || process.env.META_PAGE_ACCESS_TOKEN || '').trim();
      const storeId = matched?.store_id || null;
      if (!pageToken || !storeId) {
        console.log('No matched integration for:', channel, entryId);
        continue;
      }

      const [stRes, prRes, wiRes] = await Promise.all([
        fetch(`${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(storeId)}&select=*&limit=1`, { headers: sbHeaders }),
        fetch(`${supabaseUrl}/rest/v1/products?store_id=eq.${encodeURIComponent(storeId)}&select=*&limit=30`, { headers: sbHeaders }),
        fetch(`${supabaseUrl}/rest/v1/wilaya_fees?store_id=eq.${encodeURIComponent(storeId)}&select=*&limit=58`, { headers: sbHeaders })
      ]);

      const stArr = stRes.ok ? await stRes.json() : [];
      const store = stArr[0] || {};
      const pr = prRes.ok ? await prRes.json() : [];
      const wi = wiRes.ok ? await wiRes.json() : [];

      const storeName = store.store_name || store.name || matched?.config?.page_name || 'المتجر';
      const productsText = pr.length
        ? pr.map((p) => `- ${p.name || p.title}: ${p.price} دج (المخزون: ${p.stock ?? 10})`).join('\n')
        : 'لا توجد منتجات مسجلة حالياً.';
      const wilayasText = wi.length
        ? wi.map((w) => `${w.wilaya_code || ''} ${w.wilaya_name || w.name || ''}: منزل ${w.home_fee}دج / مكتب ${w.desk_fee}دج`).join(' | ')
        : 'التوصيل متوفر لكل 58 ولاية.';

      for (const event of messagingEvents) {
        const senderId = event.sender?.id;
        const msg = event.message;
        if (!senderId || !msg || msg.is_echo || String(senderId) === entryId) continue;

        const userText = (msg.text || '').trim();
        if (!userText) continue;

        // 2. Find or create conversation in Supabase
        let conv = null;
        const convRes = await fetch(
          `${supabaseUrl}/rest/v1/conversations?store_id=eq.${encodeURIComponent(storeId)}&customer_external_id=eq.${encodeURIComponent(senderId)}&select=*&limit=1`,
          { headers: sbHeaders }
        );
        const existingConvs = convRes.ok ? await convRes.json() : [];

        if (existingConvs.length) {
          conv = existingConvs[0];
        } else {
          let customerName = channel === 'instagram' ? 'زبون إنستغرام' : 'زبون فيسبوك';
          try {
            const profRes = await fetch(
              `https://graph.facebook.com/v22.0/${encodeURIComponent(senderId)}?fields=first_name,last_name,name,username&access_token=${encodeURIComponent(pageToken)}`
            );
            if (profRes.ok) {
              const prof = await profRes.json();
              customerName = prof.name || [prof.first_name, prof.last_name].filter(Boolean).join(' ') || (prof.username ? '@' + prof.username : customerName);
            }
          } catch (_) {}

          const createConvRes = await fetch(`${supabaseUrl}/rest/v1/conversations`, {
            method: 'POST',
            headers: sbHeaders,
            body: JSON.stringify({
              store_id: storeId,
              channel,
              customer_external_id: String(senderId),
              customer_name: customerName,
              ai_active: true,
              updated_at: new Date().toISOString()
            })
          });
          const created = createConvRes.ok ? await createConvRes.json() : [];
          conv = created[0] || null;
        }

        // 3. Save incoming customer message
        if (conv?.id) {
          await fetch(`${supabaseUrl}/rest/v1/messages`, {
            method: 'POST',
            headers: sbHeaders,
            body: JSON.stringify({
              conversation_id: conv.id,
              store_id: storeId,
              sender: 'customer',
              msg_type: 'text',
              content: userText
            })
          });

          await fetch(`${supabaseUrl}/rest/v1/conversations?id=eq.${conv.id}`, {
            method: 'PATCH',
            headers: sbHeaders,
            body: JSON.stringify({ updated_at: new Date().toISOString() })
          });

          if (conv.ai_active === false) continue;
        }

        // 4. Load recent history for context
        let historyContents = [];
        if (conv?.id) {
          const histRes = await fetch(
            `${supabaseUrl}/rest/v1/messages?conversation_id=eq.${conv.id}&select=sender,content&order=created_at.desc&limit=8`,
            { headers: sbHeaders }
          );
          const hist = histRes.ok ? await histRes.json() : [];
          historyContents = hist.reverse().map((m) => ({
            role: m.sender === 'customer' ? 'user' : 'model',
            parts: [{ text: m.content }]
          }));
        }
        if (!historyContents.length) {
          historyContents = [{ role: 'user', parts: [{ text: userText }] }];
        }

        // 5. Generate Darija AI reply + extract confirmed order JSON
        const systemPrompt = `أنت "واجد"، مساعد مبيعات ذكي لمتجر "${storeName}" في الجزائر.
تحدث بالدارجة الجزائرية المحترمة والودودة (رد قصير ومقنع في 2 إلى 4 أسطر كحد أقصى).

المنتجات المتوفرة:
${productsText}

أسعار التوصيل حسب الولاية:
${wilayasText}

القواعد:
- أجب بدقة عن السعر والتوصيل من البيانات أعلاه فقط ولا تخترع أسعاراً.
- لتأكيد الطلب، اطلب: الاسم الكامل، رقم الهاتف، الولاية، ونوع التوصيل (منزل أو مكتب).
- أعد الرد بصيغة JSON فقط بهذا الشكل:
{"reply": "ردك بالدارجة هنا", "order_data": null}
- وعندما يرسل الزبون رقم هاتفه وولايته لتأكيد الطلب، املأ order_data بهذا الشكل:
{"reply": "تم تأكيد طلبيتك...", "order_data": {"customer_name": "الاسم", "phone": "رقم الهاتف", "product_name": "اسم المنتج", "wilaya_name": "الولاية", "total_dzd": 3500}}`;

        let replyText = 'مرحباً بك خويا! وصلتنا رسالتك وراح نردو عليك بالتفصيل في لحظة.';
        let orderData = null;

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
                    contents: historyContents,
                    generationConfig: {
                      temperature: 0.5,
                      maxOutputTokens: 320,
                      responseMimeType: 'application/json'
                    }
                  })
                }
              );
              const gData = await gRes.json();
              const raw = gData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
              if (raw) {
                try {
                  const parsed = JSON.parse(raw);
                  if (parsed.reply) replyText = parsed.reply;
                  if (parsed.order_data && parsed.order_data.phone) orderData = parsed.order_data;
                } catch (_) {
                  replyText = raw;
                }
                break;
              }
            } catch (_) {}
          }
        }

        // 6. Send reply back to customer via Meta Graph API (Facebook & Instagram)
        const msgPayload =
          channel === 'instagram'
            ? { recipient: { id: senderId }, message: { text: replyText } }
            : { recipient: { id: senderId }, messaging_type: 'RESPONSE', message: { text: replyText } };

        const targetId = channel === 'instagram' ? (matched?.config?.page_id || 'me') : 'me';
        const sendRes = await fetch(
          `https://graph.facebook.com/v22.0/${encodeURIComponent(targetId)}/messages?access_token=${encodeURIComponent(pageToken)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(msgPayload)
          }
        );
        if (!sendRes.ok) {
          console.error('Meta send error:', channel, sendRes.status, await sendRes.text());
        }

        // 7. Save AI reply + auto-create confirmed order + increment quota
        if (conv?.id) {
          await fetch(`${supabaseUrl}/rest/v1/messages`, {
            method: 'POST',
            headers: sbHeaders,
            body: JSON.stringify({
              conversation_id: conv.id,
              store_id: storeId,
              sender: 'ai',
              msg_type: 'text',
              content: replyText
            })
          });
        }

        if (orderData && orderData.phone) {
          await fetch(`${supabaseUrl}/rest/v1/orders`, {
            method: 'POST',
            headers: sbHeaders,
            body: JSON.stringify({
              store_id: storeId,
              customer_name: orderData.customer_name || conv?.customer_name || 'زبون',
              customer_phone: String(orderData.phone),
              product_name: orderData.product_name || 'منتج',
              wilaya_name: orderData.wilaya_name || 'الجزائر',
              total_dzd: Number(orderData.total_dzd) || 0,
              status: 'new'
            })
          });
        }

        if (typeof store.quota_used === 'number') {
          await fetch(`${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(storeId)}`, {
            method: 'PATCH',
            headers: sbHeaders,
            body: JSON.stringify({ quota_used: (store.quota_used || 0) + 1 })
          });
        }
      }
    }
  } catch (err) {
    console.error('Webhook error:', err);
  }

  return res.status(200).send('EVENT_RECEIVED');
}
