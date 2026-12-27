export default function handler(req, res) {
  const appId = (process.env.META_APP_ID || "").trim();
  if (!appId) {
    return res.status(500).send("Missing META_APP_ID in Vercel Environment Variables");
  }

  const storeId = req.query.store_id || "";
  const host = req.headers.host;
  const redirectUri = `https://${host}/api/meta-callback`;
  const scope = [
    "pages_show_list",
    "pages_messaging",
    "pages_manage_metadata",
    "instagram_basic",
    "instagram_manage_messages"
  ].join(",");

  const authUrl =
    `https://www.facebook.com/v21.0/dialog/oauth` +
    `?client_id=${encodeURIComponent(appId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${encodeURIComponent(storeId)}` +
    `&scope=${encodeURIComponent(scope)}` +
    `&response_type=code`;

  return res.redirect(302, authUrl);
}
