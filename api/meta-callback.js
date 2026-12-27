export default async function handler(req, res) {
  const { code, state: storeId, error } = req.query || {};
  if (error || !code) {
    return res.redirect(302, `/dashboard.html?meta_error=${encodeURIComponent(error || "cancelled")}`);
  }

  const appId = (process.env.META_APP_ID || "").trim();
  const appSecret = (process.env.META_APP_SECRET || "").trim();
  const sbUrl = (process.env.SUPABASE_URL || "").trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const redirectUri = `https://${req.headers.host}/api/meta-callback`;

  try {
    // 1. تبديل الكود برمز وصول المستخدم
    const tokenRes = await fetch(
      `https://graph.facebook.com/v21.0/oauth/access_token` +
      `?client_id=${encodeURIComponent(appId)}` +
      `&client_secret=${encodeURIComponent(appSecret)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&code=${encodeURIComponent(code)}`
    );
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.redirect(302, `/dashboard.html?meta_error=${encodeURIComponent(tokenData.error?.message || "token_failed")}`);
    }

    // 2. جلب صفحات فيسبوك وحساب إنستغرام المرتبط بها
    const pagesRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,instagram_business_account&access_token=${encodeURIComponent(tokenData.access_token)}`
    );
    const pagesData = await pagesRes.json();
    const page = pagesData?.data?.[0];

    if (!page) {
      return res.redirect(302, `/dashboard.html?meta_error=no_pages_found`);
    }

    // 3. تفعيل اشتراك الـ Webhook للصفحة تلقائياً (رسائل فيسبوك وإنستغرام)
    await fetch(
      `https://graph.facebook.com/v21.0/${page.id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks&access_token=${encodeURIComponent(page.access_token)}`,
      { method: "POST" }
    );

    // 4. حفظ الربط في Supabase بجدول integrations
    if (storeId && sbUrl && sbKey) {
      const headers = {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates"
      };

      await fetch(`${sbUrl}/rest/v1/integrations`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          store_id: storeId,
          provider: "facebook",
          status: "connected",
          config: {
            page_id: page.id,
            page_name: page.name,
            page_access_token: page.access_token,
            ig_account_id: page.instagram_business_account?.id || null
          }
        })
      });
    }

    return res.redirect(
      302,
      `/dashboard.html?meta_connected=1&page=${encodeURIComponent(page.name)}`
    );
  } catch (err) {
    return res.redirect(302, `/dashboard.html?meta_error=${encodeURIComponent(err.message)}`);
  }
}
