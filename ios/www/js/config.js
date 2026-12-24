/* Depende de: CDN de Supabase (window.supabase)
   Expone: SUPABASE_URL, SUPABASE_KEY, db */
/* true = la app funciona sola en este teléfono, sin servidor. Para volver a Supabase: false */
const OG_LOCAL = true;
const SUPABASE_URL = OG_LOCAL ? window.location.origin : "https://axxafvggyetnnaumqefi.supabase.co";
const SUPABASE_KEY = "sb_publishable_O4wRZft0LCo3DYiCWT4iqg_E5_c8B2A";
const db = OG_LOCAL ? ogCreateLocalDb() : window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
 auth: {
  persistSession: true,
  autoRefreshToken: true,
  flowType: 'pkce',
  detectSessionInUrl: true,
  storage: window.localStorage
 }
});

/* Notificaciones push (aviso aunque la app esté cerrada).
   Clave PÚBLICA VAPID: se genera una sola vez con  npx web-push generate-vapid-keys
   (la privada va como secret en la Edge Function send-push, nunca aquí). */
window.OG_VAPID_PUBLIC_KEY = 'BDI9nz6SLa9wU4UBATWFE1XP3dHsY_NHthnsq_nx1z1SzmMA_E_UHIGFaiCmvkguD_xgU0YwyH-g_mwvTedQRY0';

/* Dirección pública de la web: se usa en los enlaces que se comparten desde la app */
const OG_WEB_URL = 'https://julietaalca2-ux.github.io/-g-desarrolloi/';
