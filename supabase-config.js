window.WAJED_CONFIG = {
  SUPABASE_URL: "https://vggelbfryncjhbcfklsk.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_zVmp04M9PQsDL2mrJdtYRA_d4PVueSg"
};

window.wajedSupabase = null;
if (window.supabase && window.WAJED_CONFIG.SUPABASE_URL) {
  window.wajedSupabase = window.supabase.createClient(
    window.WAJED_CONFIG.SUPABASE_URL,
    window.WAJED_CONFIG.SUPABASE_ANON_KEY
  );
}
