import { createClient } from "npm:@supabase/supabase-js@2.121.0";

// Nouvelle clé secrète si le projet en a une, sinon l'ancienne « service_role »
const secretKey: string =
  JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

// supabase-js envoie aussi la clé comme un jeton de connexion. Les nouvelles clés n'en
// sont pas : elles ne doivent partir que dans l'en-tête apikey.
const fetchWithKey: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  if (secretKey.startsWith("sb_secret_") && headers.get("Authorization") === `Bearer ${secretKey}`) {
    headers.delete("Authorization");
  }
  return fetch(input, { ...init, headers });
};

// Accès complet à la base : à n'utiliser qu'après avoir vérifié l'appelant.
export const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: fetchWithKey },
});
