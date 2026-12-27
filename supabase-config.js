// الصق هنا رابط مشروعك ومفتاح Anon (Publishable) من:
// Supabase -> Project Settings -> API
window.WAJED_CONFIG = {
  SUPABASE_URL: "https://YOUR_PROJECT_ID.supabase.co",
  SUPABASE_ANON_KEY: "YOUR_SUPABASE_ANON_KEY"
};

window.wajedSupabase = null;
if (
  window.supabase &&
  window.WAJED_CONFIG.SUPABASE_URL &&
  !window.WAJED_CONFIG.SUPABASE_URL.includes("YOUR_PROJECT_ID")
) {
  window.wajedSupabase = window.supabase.createClient(
    window.WAJED_CONFIG.SUPABASE_URL,
    window.WAJED_CONFIG.SUPABASE_ANON_KEY
  );
}
