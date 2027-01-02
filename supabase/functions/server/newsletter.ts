// Inscription à la newsletter en deux temps : la demande attend dans la base, et l'adresse
// n'entre dans la liste Brevo qu'après le clic de confirmation. Brevo gère les désinscriptions.
import { addSubscriber, sendEmail } from "./brevo.ts";
import { supabase } from "./client.ts";
import { confirmationEmail, toLocale } from "./emails.ts";
import { ValidationError } from "./orders.ts";

const TABLE = "newsletter_subscribers";
const SITE_URL = "https://ferme-des-hirondelles.vercel.app";
const HOUR = 3_600_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const LINK_LIFETIME = 7 * 24 * HOUR;

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

// La réponse est la même que l'adresse soit connue ou non, pour ne rien révéler.
// Renvoie false si l'e-mail de confirmation n'est pas parti.
export const requestSubscription = async (input: any): Promise<boolean> => {
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new ValidationError("Invalid email");
  const locale = toLocale(input.locale);

  // Ménage des demandes jamais confirmées
  const { error: purgeError } = await supabase.from(TABLE).delete().lt("requested_at", ago(LINK_LIFETIME));
  if (purgeError) console.error("Newsletter Purge Error:", purgeError);

  // Une demande de plus d'une heure peut être refaite : elle repart avec un nouveau lien.
  // La limite d'envois est posée par la base, voir supabase/migrations/newsletter_confirm.sql
  const { error: deleteError } = await supabase.from(TABLE).delete().eq("email", email).lt("subscribed_at", ago(HOUR));
  if (deleteError) throw new Error(deleteError.message);

  const { data, error } = await supabase.from(TABLE).insert({ email, locale }).select("id").single();
  if (error?.code === "23505") return true; // un lien vient déjà d'être envoyé
  if (error) throw new Error(error.message);

  const sent = await sendEmail(email, confirmationEmail(locale, `${SITE_URL}/newsletter?id=${data.id}`));
  if (!sent) await supabase.from(TABLE).delete().eq("id", data.id);
  return sent;
};

// Renvoie false si le lien est inconnu, déjà utilisé ou trop ancien.
export const confirmSubscription = async (input: any): Promise<boolean> => {
  const id = input?.id;
  if (typeof id !== "string" || !UUID.test(id)) return false;
  const { data, error } = await supabase
    .from(TABLE).select("email, locale").eq("id", id).gt("subscribed_at", ago(LINK_LIFETIME)).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return false;

  await addSubscriber(data.email, toLocale(data.locale));
  const { error: deleteError } = await supabase.from(TABLE).delete().eq("id", id);
  if (deleteError) console.error("Newsletter Cleanup Error:", deleteError); // l'inscription, elle, est faite
  return true;
};
