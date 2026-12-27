export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { store_id, conversation_id, text } = req.body || {};
  const cleanText = String(text || '').trim();
  if (!store_id || !conversation_id || !cleanText) {
    return res.status(400).json({ error: 'بيانات الرد ناقصة' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || 'https://vggelbfryncjhbcfklsk.supabase.co').trim();
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const sbHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };

  try {
    // 1. Load conversation
    const convRes = await fetch(
      `${supabaseUrl}/rest/v1/conversations?id=eq.${encodeURIComponent(conversation_id)}&store_id=eq.${encodeURIComponent(store_id)}&select=*&limit=1`,
      { headers: sbHeaders }
    );
    const convs = convRes.ok ? await convRes.json() : [];
    const conv = convs[0];
    if (!conv) {
      return res.status(404).json({ error: 'المحادثة غير موجودة' });
    }

    // 2. Load connected Meta token for this store
    const intRes = await fetch(
      `${supabaseUrl}/rest/v1/integrations?store_id=eq.${encodeURIComponent(store_id)}&is_connected=eq.true&select=provider,config`,
      { headers: sbHeaders }
    );
    const ints = intRes.ok ? await intRes.json() : [];
    const metaInt = ints.find((i) => i.provider === conv.channel) || ints.find((i) => i.provider === 'facebook');
    const pageToken = (metaInt?.config?.page_access_token || process.env.META_PAGE_ACCESS_TOKEN || '').trim();
    if (!pageToken) {
      return res.status(400).json({ error: 'لا توجد صفحة مربوطة لإرسال الرد' });
    }

    // 3. Send message to customer via Meta Graph API
    const sendRes = await fetch(
      `https://graph.facebook.com/v22.0/me/messages?access_token=${encodeURIComponent(pageToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { id: conv.customer_external_id },
          messaging_type: 'RESPONSE',
          message: { text: cleanText }
        })
      }
    );
    const sendData = await sendRes.json();
    if (!sendRes.ok) {
      return res.status(400).json({ error: sendData?.error?.message || 'فشل الإرسال عبر Meta' });
    }

    // 4. Pause AI for this conversation & save merchant message in Supabase
    await Promise.all([
      fetch(`${supabaseUrl}/rest/v1/conversations?id=eq.${encodeURIComponent(conv.id)}`, {
        method: 'PATCH',
        headers: sbHeaders,
        body: JSON.stringify({ ai_active: false, updated_at: new Date().toISOString() })
      }),
      fetch(`${supabaseUrl}/rest/v1/messages`, {
        method: 'POST',
        headers: sbHeaders,
        body: JSON.stringify({
          conversation_id: conv.id,
          store_id,
          sender: 'merchant',
          msg_type: 'text',
          content: cleanText
        })
      })
    ]);

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'خطأ في الخادم' });
  }
}
