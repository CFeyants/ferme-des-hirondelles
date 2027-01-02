// Envoi des e-mails et liste de la newsletter, par le service Brevo.
// Réglages à placer dans les secrets de Supabase : BREVO_API_KEY, EMAIL_FROM, EMAIL_REPLY_TO
// et, pour la newsletter, BREVO_LIST_FR, BREVO_LIST_NL, BREVO_LIST_EN.
import type { Campaign } from "./campaigns.ts";
import type { Email, Locale } from "./emails.ts";

const TIMEOUT_MS = 8000;

const call = async (path: string, body: unknown): Promise<void> => {
  const response = await fetch(`https://api.brevo.com/v3${path}`, {
    method: "POST",
    headers: { "api-key": Deno.env.get("BREVO_API_KEY") ?? "", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Brevo ${path} failed (${response.status}): ${await response.text()}`);
};

// Renvoie false si l'e-mail n'est pas parti. Un problème d'e-mail ne doit jamais
// faire échouer une commande.
export const sendEmail = async (to: string, { subject, html, text }: Email): Promise<boolean> => {
  const from = Deno.env.get("EMAIL_FROM");
  if (!Deno.env.get("BREVO_API_KEY") || !from) {
    console.warn("Email not sent: BREVO_API_KEY or EMAIL_FROM is missing");
    return false;
  }
  try {
    await call("/smtp/email", {
      sender: { name: "Ferme des Hirondelles", email: from },
      replyTo: { email: Deno.env.get("EMAIL_REPLY_TO") || from },
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    });
    return true;
  } catch (error) {
    console.error("Email Error:", error);
    return false;
  }
};

const listId = (locale: Locale) => Number(Deno.env.get(`BREVO_LIST_${locale.toUpperCase()}`));

// L'inscription reste fermée tant que les trois listes ne sont pas réglées
export const newsletterReady = () => (["fr", "nl", "en"] as const).every((locale) => listId(locale) > 0);

// Crée un brouillon. Il ne part que lorsqu'un admin l'envoie lui-même dans Brevo.
export const createCampaignDraft = async (locale: Locale, name: string, campaign: Campaign): Promise<void> => {
  const from = Deno.env.get("EMAIL_FROM");
  if (!from) throw new Error("EMAIL_FROM is missing");
  await call("/emailCampaigns", {
    name,
    sender: { name: "Ferme des Hirondelles", email: from },
    replyTo: Deno.env.get("EMAIL_REPLY_TO") || from,
    subject: campaign.subject,
    previewText: campaign.preview,
    htmlContent: campaign.html,
    recipients: { listIds: [listId(locale)] },
  });
};

// Une personne désinscrite qui confirme à nouveau redevient inscrite
export const addSubscriber = (email: string, locale: Locale) =>
  call("/contacts", { email, listIds: [listId(locale)], updateEnabled: true, emailBlacklisted: false });
