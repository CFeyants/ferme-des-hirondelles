// Newsletter du mois : elle est composée à partir des produits choisis dans le site administrateur,
// puis déposée dans Brevo comme brouillon. Rien n'est envoyé d'ici : l'envoi se fait dans Brevo.
import { escape, FORMATS, layout, type Locale, paragraph } from "./emails.ts";
import { ValidationError } from "./orders.ts";

const SITE_URL = "https://ferme-des-hirondelles.vercel.app";
const MAX_PRODUCTS = 12;
export const NEW_FOR_DAYS = 31;

export interface Campaign {
  subject: string;
  preview: string;
  html: string;
}

// Les heures doivent rester identiques à celles du site (lib/i18n/translations.ts)
const TEXTS = {
  fr: {
    subject: (month: string) => `À la ferme en ${month}`,
    hello: "Bonjour,",
    intro: "Voici ce qui vous attend ce mois-ci à la ferme. Commandez en ligne, nous préparons tout pour votre passage.",
    fresh: "Nouveau ce mois-ci",
    also: "À retrouver aussi",
    cta: "Commander",
    how: "Commandes du dimanche au jeudi 23h59. Retrait le vendredi de 16h00 à 19h00 ou le samedi de 10h00 à 17h30.",
    bye: "À bientôt à la ferme,",
    why: "Vous recevez cet e-mail car vous êtes inscrit à notre newsletter.",
    unsubscribe: "Se désinscrire",
    units: {} as Record<string, string>,
  },
  nl: {
    subject: (month: string) => `Op de boerderij in ${month}`,
    hello: "Goedendag,",
    intro: "Dit vindt u deze maand op de boerderij. Bestel online, dan zetten wij alles voor u klaar.",
    fresh: "Nieuw deze maand",
    also: "Ook bij ons te vinden",
    cta: "Bestellen",
    how: "Bestellen kan van zondag tot donderdag 23.59 uur. Afhalen op vrijdag van 16.00 tot 19.00 uur of op zaterdag van 10.00 tot 17.30 uur.",
    bye: "Tot binnenkort op de boerderij,",
    why: "U ontvangt deze e-mail omdat u bent ingeschreven op onze nieuwsbrief.",
    unsubscribe: "Uitschrijven",
    units: {
      "bocal 200g": "pot 200g", "colis": "pakket", "pièce": "stuk", "boîte de 6": "doos van 6",
      "botte": "bos", "ravier": "bakje", "panier": "mand",
    } as Record<string, string>,
  },
  en: {
    subject: (month: string) => `At the farm in ${month}`,
    hello: "Hello,",
    intro: "Here is what you will find at the farm this month. Order online and we will have everything ready for you.",
    fresh: "New this month",
    also: "Also available",
    cta: "Order now",
    how: "Order from Sunday to Thursday 11.59 pm. Pick up on Friday from 4 pm to 7 pm or on Saturday from 10 am to 5.30 pm.",
    bye: "See you soon at the farm,",
    why: "You are receiving this email because you subscribed to our newsletter.",
    unsubscribe: "Unsubscribe",
    units: {
      "bocal 200g": "jar (200g)", "colis": "box", "pièce": "piece", "boîte de 6": "box of 6",
      "botte": "bunch", "ravier": "punnet", "panier": "basket",
    } as Record<string, string>,
  },
};

export const parseProductIds = (input: any): string[] => {
  const ids = input?.productIds;
  const valid = Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_PRODUCTS &&
    ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 50);
  if (!valid) throw new ValidationError("Invalid productIds");
  return [...new Set<string>(ids)];
};

// Brevo remplace ce qui est entre accolades : un texte du catalogue ne doit pas le déclencher
const safe = (text: string) => escape(text).replace(/[{}]/g, (char) => (char === "{" ? "&#123;" : "&#125;"));

const isNew = (product: any, now: Date) =>
  now.getTime() - Date.parse(product.created_at) < NEW_FOR_DAYS * 86_400_000;

export function monthlyCampaign(products: any[], locale: Locale, now = new Date()): Campaign {
  const t = TEXTS[locale];
  const month = now.toLocaleDateString(FORMATS[locale], { month: "long", timeZone: "Europe/Brussels" });
  const price = (value: number) =>
    new Intl.NumberFormat(FORMATS[locale], { style: "currency", currency: "EUR" }).format(value);
  // Comme sur le site : le français remplace une traduction absente
  const local = (product: any, field: "name" | "description"): string =>
    (locale !== "fr" && product[`${field}_${locale}`]) || product[field];

  const card = (product: any) => {
    const image = /^https:\/\//.test(product.image)
      ? `<td width="112" valign="top" style="padding:16px 16px 16px 0;"><img src="${safe(product.image)}" width="112" alt="" style="display:block;width:112px;height:auto;border:0;"></td>`
      : "";
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #dfe7dc;"><tr>${image}
<td valign="top" style="padding:16px 0;"><strong style="font-size:17px;">${safe(local(product, "name"))}</strong><br>${price(Number(product.price))} / ${safe(t.units[product.unit] ?? product.unit)}
<br><span style="font-size:15px;color:#3f5c39;">${safe(local(product, "description")).replaceAll("\n", "<br>")}</span></td></tr></table>`;
  };
  const section = (title: string, list: any[]) => list.length === 0 ? "" :
    `<h2 style="margin:28px 0 12px;font-family:Georgia,serif;font-size:21px;line-height:1.3;font-weight:normal;color:#2d5a27;">${title}</h2>${list.map(card).join("\n")}`;

  const fresh = products.filter((product) => isNew(product, now));
  const also = products.filter((product) => !isNew(product, now));
  const subject = t.subject(month);
  const names = (fresh.length > 0 ? fresh : also).slice(0, 3).map((product) => local(product, "name")).join(", ");

  const html = layout(locale, subject, [
    paragraph(t.hello),
    paragraph(t.intro, "margin-bottom:0;"),
    section(t.fresh, fresh),
    section(t.also, also),
    `<p style="margin:24px 0;"><a href="${SITE_URL}/boutique" style="display:inline-block;background-color:#2d5a27;color:#ffffff;padding:14px 24px;text-decoration:none;font-weight:bold;">${t.cta}</a></p>`,
    paragraph(t.how),
    `<p style="margin:0;">${t.bye}<br>Ferme des Hirondelles</p>`,
  ].join("\n"), `${t.why} <a href="{{ unsubscribe }}" style="color:#3f5c39;">${t.unsubscribe}</a>`);

  return { subject, preview: names, html };
}
