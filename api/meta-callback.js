export default async function handler(req, res) {
  const { code, state, error, error_description } = req.query || {};

  if (error) {
    return res.redirect(`/dashboard.html?meta_error=${encodeURIComponent(error_description || error)}`);
  }
  if (!code || !state) {
    return res.redirect('/dashboard.html?meta_error=cancelled');
  }

  const appId = (process.env.META_APP_ID || '1727789535647580').trim();
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  const supabaseUrl = (process.env.SUPABASE_URL || 'https://vggelbfryncjhbcfklsk.supabase.co').trim();
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const redirectUri = 'https://wajed-ai.vercel.app/api/meta-callback';

  if (!appSecret) {
    return res.redirect('/dashboard.html?meta_error=missing_app_secret');
  }
  if (!supabaseKey) {
    return res.redirect('/dashboard.html?meta_error=missing_supabase_key');
  }

  try {
    // 1. Exchange code for user access token
    const tokenParams = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code
    });
    const tokenRes = await fetch(`https://graph.facebook.com/v22.0/oauth/access_token?${tokenParams}`);
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      const msg = tokenData?.error?.message || 'token_exchange_failed';
      return res.redirect(`/dashboard.html?meta_error=${encodeURIComponent(msg)}`);
    }

    // 2. Upgrade to long-lived token (60 days)
    let userToken = tokenData.access_token;
    try {
      const llParams = new URLSearchParams({
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: userToken
      });
      const llRes = await fetch(`https://graph.facebook.com/v22.0/oauth/access_token?${llParams}`);
      const llData = await llRes.json();
      if (llRes.ok && llData.access_token) userToken = llData.access_token;
    } catch (_) {}

    // 3. Get connected Facebook Pages (+ linked Instagram Business Account)
    const pagesRes = await fetch(
      `https://graph.facebook.com/v22.0/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(userToken)}`
    );
    const pagesData = await pagesRes.json();
    const pages = pagesData?.data || [];
    if (!pages.length) {
      return res.redirect('/dashboard.html?meta_error=no_facebook_page_selected');
    }

    const page = pages[0];
    const ig = page.instagram_business_account || null;

    // 4. Subscribe page to Wajed Webhook (messages & comments)
    try {
      await fetch(
        `https://graph.facebook.com/v22.0/${encodeURIComponent(page.id)}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,feed&access_token=${encodeURIComponent(page.access_token)}`,
        { method: 'POST' }
      );
    } catch (_) {}

    // 5. Resolve store_id in Supabase
    const sbHeaders = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    };

    let storeId = state.trim();
    const s1Res = await fetch(`${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(storeId)}&select=id&limit=1`, { headers: sbHeaders });
    const s1 = s1Res.ok ? await s1Res.json() : [];
    if (!s1.length) {
      const s2Res = await fetch(`${supabaseUrl}/rest/v1/stores?user_id=eq.${encodeURIComponent(storeId)}&select=id&limit=1`, { headers: sbHeaders });
      const s2 = s2Res.ok ? await s2Res.json() : [];
      if (s2.length) storeId = s2[0].id;
    }

    // Helper: update if exists, otherwise insert
    async function saveIntegration(provider, configObj) {
      const existingRes = await fetch(
        `${supabaseUrl}/rest/v1/integrations?store_id=eq.${encodeURIComponent(storeId)}&provider=eq.${encodeURIComponent(provider)}&select=id&limit=1`,
        { headers: sbHeaders }
      );
      const existing = existingRes.ok ? await existingRes.json() : [];

      if (existing.length) {
        const patchRes = await fetch(
          `${supabaseUrl}/rest/v1/integrations?id=eq.${existing[0].id}`,
          {
            method: 'PATCH',
            headers: sbHeaders,
            body: JSON.stringify({
              category: 'channel',
              is_connected: true,
              config: configObj
            })
          }
        );
        if (!patchRes.ok) throw new Error(await patchRes.text());
      } else {
        const postRes = await fetch(`${supabaseUrl}/rest/v1/integrations`, {
          method: 'POST',
          headers: sbHeaders,
          body: JSON.stringify({
            store_id: storeId,
            category: 'channel',
            provider,
            is_connected: true,
            config: configObj
          })
        });
        if (!postRes.ok) throw new Error(await postRes.text());
      }
    }

    const baseConfig = {
      page_id: page.id,
      page_name: page.name,
      page_access_token: page.access_token,
      ig_account_id: ig?.id || null,
      ig_username: ig?.username || null,
      connected_at: new Date().toISOString()
    };

    await saveIntegration('facebook', baseConfig);
    if (ig?.id) {
      await saveIntegration('instagram', baseConfig);
    }

    return res.redirect(`/dashboard.html?meta_connected=1&page=${encodeURIComponent(page.name)}`);
  } catch (err) {
    return res.redirect(`/dashboard.html?meta_error=${encodeURIComponent(err.message || 'save_failed')}`);
  }
}
