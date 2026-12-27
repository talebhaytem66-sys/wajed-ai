export default function handler(req, res) {
  const storeId = (req.query.store_id || '').trim();
  if (!storeId) {
    return res.redirect('/dashboard.html?meta_error=missing_store_id');
  }

  const appId = (process.env.META_APP_ID || '1727789535647580').trim();
  const configId = (process.env.META_CONFIG_ID || '1909582890285905').trim();
  const redirectUri = 'https://wajed-ai.vercel.app/api/meta-callback';

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    config_id: configId,
    response_type: 'code',
    override_default_response_type: 'true',
    state: storeId
  });

  const authUrl = `https://www.facebook.com/v22.0/dialog/oauth?${params.toString()}`;
  return res.redirect(302, authUrl);
}
