const ADMIN_EMAIL = 'talebhaytem66@gmail.com';
const PLAN_QUOTAS = {
  starter: 1500,
  pro: 5000,
  agency: 25000
};

export default async function handler(req, res) {
  const supabaseUrl = (process.env.SUPABASE_URL || 'https://vggelbfryncjhbcfklsk.supabase.co').trim();
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const authHeader = req.headers.authorization || '';
  const userJwt = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!userJwt) {
    return res.status(401).json({ error: 'غير مصرح — يرجى تسجيل الدخول' });
  }

  // Verify caller is the admin (Haitham)
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${userJwt}`
    }
  });
  const authUser = userRes.ok ? await userRes.json() : null;
  if (!authUser?.email || authUser.email.toLowerCase() !== ADMIN_EMAIL) {
    return res.status(403).json({ error: 'هذه اللوحة مخصصة لصاحب المنصة فقط' });
  }

  const sbHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };

  try {
    if (req.method === 'GET') {
      const [payRes, stRes] = await Promise.all([
        fetch(`${supabaseUrl}/rest/v1/payment_requests?select=*&order=created_at.desc&limit=100`, { headers: sbHeaders }),
        fetch(`${supabaseUrl}/rest/v1/stores?select=id,store_name,active_plan,quota_used,quota_limit&order=created_at.desc&limit=200`, { headers: sbHeaders })
      ]);

      const payments = payRes.ok ? await payRes.json() : [];
      const stores = stRes.ok ? await stRes.json() : [];
      const storeMap = new Map(stores.map((s) => [s.id, s]));

      const enriched = payments.map((p) => ({
        ...p,
        store_name: storeMap.get(p.store_id)?.store_name || 'متجر'
      }));

      return res.status(200).json({ payments: enriched, stores });
    }

    if (req.method === 'POST') {
      const { payment_id, action } = req.body || {};
      if (!payment_id || !['approve', 'reject'].includes(action)) {
        return res.status(400).json({ error: 'طلب غير صالح' });
      }

      const pRes = await fetch(
        `${supabaseUrl}/rest/v1/payment_requests?id=eq.${encodeURIComponent(payment_id)}&select=*&limit=1`,
        { headers: sbHeaders }
      );
      const pArr = pRes.ok ? await pRes.json() : [];
      const pay = pArr[0];
      if (!pay) {
        return res.status(404).json({ error: 'طلب الدفع غير موجود' });
      }

      const newStatus = action === 'approve' ? 'approved' : 'rejected';
      await fetch(`${supabaseUrl}/rest/v1/payment_requests?id=eq.${encodeURIComponent(payment_id)}`, {
        method: 'PATCH',
        headers: sbHeaders,
        body: JSON.stringify({ status: newStatus })
      });

      if (action === 'approve') {
        const monthlyQuota = PLAN_QUOTAS[pay.plan] || 1500;
        const totalQuota = monthlyQuota * Math.max(1, Number(pay.months) || 1);
        await fetch(`${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(pay.store_id)}`, {
          method: 'PATCH',
          headers: sbHeaders,
          body: JSON.stringify({
            active_plan: pay.plan,
            quota_limit: totalQuota,
            quota_used: 0
          })
        });
      }

      return res.status(200).json({ ok: true, status: newStatus });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'خطأ في الخادم' });
  }
}
