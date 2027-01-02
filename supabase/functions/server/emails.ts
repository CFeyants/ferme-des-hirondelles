// Textes et mise en page des e-mails envoyés aux clients.
import { pickupDate } from "../../../admin/lib/pickup.ts";

export type Locale = "fr" | "nl" | "en";
export type OrderEmail = "received" | "ready" | "cancelled";

export interface Email {
  subject: string;
  html: string;
  text: string;
}

export const toLocale = (value: unknown): Locale => (value === "nl" || value === "en" ? value : "fr");

const ADDRESS = "33 rue du Moulin, 1950 Kraainem";
export const FORMATS: Record<Locale, string> = { fr: "fr-BE", nl: "nl-BE", en: "en-GB" };

// Les heures de retrait doivent rester identiques à celles du site (lib/i18n/translations.ts).
const TEXTS = {
  fr: {
    hello: "Bonjour",
    received: {
      subject: "Nous avons bien reçu votre commande",
      intro: "Merci pour votre commande. Nous la préparerons pour le jour de retrait que vous avez choisi.",
    },
    ready: {
      subject: "Votre commande est prête",
      intro: "Votre commande est prête. Elle vous attend à la ferme au jour et aux heures indiqués ci-dessous.",
    },
    cancelled: {
      subject: "Votre commande est annulée",
      intro: "Votre commande a été annulée : il n'y a rien à venir chercher. Pour toute question, y compris sur un acompte déjà versé, répondez à cet e-mail.",
      refund: "Votre acompte de {amount} est remboursé sur le moyen de paiement que vous avez utilisé. Comptez quelques jours ouvrables.",
    },
    order: "Commande",
    pickup: "Retrait",
    hours: { vendredi: "de 16h00 à 19h00", samedi: "de 10h00 à 17h30" },
    total: "Total",
    deposit: "Acompte",
    balance: "Solde à régler au retrait",
    weight: "Pour les produits au poids, le montant final peut varier légèrement selon le poids réel.",
    question: "Une question ? Répondez simplement à cet e-mail.",
    newsletter: {
      subject: "Confirmez votre inscription à la newsletter",
      intro: "Vous avez demandé à recevoir la newsletter de la Ferme des Hirondelles. Cliquez sur le bouton pour confirmer. Le lien reste valable 7 jours.",
      button: "Confirmer mon inscription",
      ignore: "Vous n'avez rien demandé ? Ignorez cet e-mail : vous ne serez pas inscrit.",
    },
  },
  nl: {
    hello: "Goedendag",
    received: {
      subject: "We hebben uw bestelling goed ontvangen",
      intro: "Bedankt voor uw bestelling. We maken ze klaar voor de afhaaldag die u hebt gekozen.",
    },
    ready: {
      subject: "Uw bestelling is klaar",
      intro: "Uw bestelling is klaar. Ze wacht op u op de boerderij, op de dag en de uren hieronder.",
    },
    cancelled: {
      subject: "Uw bestelling is geannuleerd",
      intro: "Uw bestelling is geannuleerd: u hoeft niets af te halen. Hebt u een vraag, ook over een al betaald voorschot? Antwoord dan op deze e-mail.",
      refund: "Uw voorschot van {amount} wordt terugbetaald via het betaalmiddel dat u hebt gebruikt. Reken op enkele werkdagen.",
    },
    order: "Bestelling",
    pickup: "Afhaling",
    hours: { vendredi: "van 16.00 tot 19.00 uur", samedi: "van 10.00 tot 17.30 uur" },
    total: "Totaal",
    deposit: "Voorschot",
    balance: "Saldo te betalen bij afhaling",
    weight: "Bij producten per gewicht kan het eindbedrag licht verschillen volgens het werkelijke gewicht.",
    question: "Een vraag? Antwoord gewoon op deze e-mail.",
    newsletter: {
      subject: "Bevestig uw inschrijving op de nieuwsbrief",
      intro: "U hebt gevraagd om de nieuwsbrief van de Ferme des Hirondelles te ontvangen. Klik op de knop om te bevestigen. De link blijft 7 dagen geldig.",
      button: "Mijn inschrijving bevestigen",
      ignore: "Hebt u niets gevraagd? Negeer deze e-mail: u wordt niet ingeschreven.",
    },
  },
  en: {
    hello: "Hello",
    received: {
      subject: "We have received your order",
      intro: "Thank you for your order. We will prepare it for the pickup day you chose.",
    },
    ready: {
      subject: "Your order is ready",
      intro: "Your order is ready. It is waiting for you at the farm on the day and at the times shown below.",
    },
    cancelled: {
      subject: "Your order has been cancelled",
      intro: "Your order has been cancelled, so there is nothing to collect. If you have any questions, including about a deposit you already paid, just reply to this email.",
      refund: "Your deposit of {amount} is being refunded to the payment method you used. Please allow a few working days.",
    },
    order: "Order",
    pickup: "Pickup",
    hours: { vendredi: "from 4 pm to 7 pm", samedi: "from 10 am to 5.30 pm" },
    total: "Total",
    deposit: "Deposit",
    balance: "Balance to pay at pickup",
    weight: "For products sold by weight, the final amount may vary slightly with the actual weight.",
    question: "Any questions? Just reply to this email.",
    newsletter: {
      subject: "Confirm your newsletter subscription",
      intro: "You asked to receive the Ferme des Hirondelles newsletter. Click the button to confirm. The link is valid for 7 days.",
      button: "Confirm my subscription",
      ignore: "Didn't ask for this? Ignore this email and you will not be subscribed.",
    },
  },
};

// Les noms viennent des clients et du catalogue : ils ne doivent pas devenir du HTML.
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]);

export const layout = (locale: Locale, title: string, body: string, footer = "") => `<!DOCTYPE html>
<html lang="${locale}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background-color:#f7f3ec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f7f3ec;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#1a2e17;">
<tr><td style="background-color:#2d5a27;padding:20px 28px;font-family:Georgia,serif;font-size:20px;color:#ffffff;">Ferme des Hirondelles</td></tr>
<tr><td style="padding:28px;">
<h1 style="margin:0 0 16px;font-family:Georgia,serif;font-size:26px;line-height:1.25;font-weight:normal;">${escape(title)}</h1>
${body}
</td></tr>
<tr><td style="padding:16px 28px;background-color:#edf4eb;font-size:14px;color:#3f5c39;">Ferme des Hirondelles, ${ADDRESS}${footer && `<br>${footer}`}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;

export const paragraph = (text: string, style = "") => `<p style="margin:0 0 16px;${style}">${escape(text)}</p>`;

// refunded : acompte en cours de remboursement en ligne, pour une commande annulée
export function orderEmail(kind: OrderEmail, order: any, refunded = 0): Email {
  const locale = toLocale(order.locale);
  const t = TEXTS[locale];
  const price = (value: number) =>
    new Intl.NumberFormat(FORMATS[locale], { style: "currency", currency: "EUR" }).format(value);
  const quantity = (item: any) =>
    item.unit === "kg"
      ? `${item.quantity.toLocaleString(FORMATS[locale], { maximumFractionDigits: 3 })} kg`
      : `${item.quantity} ×`;

  const day = new Date(pickupDate(order)).toLocaleDateString(FORMATS[locale], {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  });
  const hours = order.pickupDate === "samedi" ? t.hours.samedi : t.hours.vendredi;
  const hello = `${t.hello} ${order.customerName.trim().split(/\s+/)[0]},`;
  const { subject, intro } = t[kind];
  const refund = refunded > 0 ? t.cancelled.refund.replace("{amount}", price(refunded)) : "";

  const lines: [string, string][] = order.items.map((item: any) => [
    `${quantity(item)} ${item.localName ?? item.name}`, price(item.price * item.quantity),
  ]);
  const amounts: [string, string][] = [[t.total, price(order.total)]];
  // Les anciennes commandes n'ont ni acompte ni solde
  if (order.deposit !== undefined) {
    amounts.push([t.deposit, price(order.deposit)], [t.balance, price(order.remainingBalance)]);
  }
  const hasWeight = order.items.some((item: any) => item.unit === "kg");

  const row = ([label, value]: [string, string], style: string) =>
    `<tr><td style="padding:8px 12px 8px 0;${style}">${escape(label)}</td><td align="right" style="padding:8px 0;white-space:nowrap;${style}">${escape(value)}</td></tr>`;

  // Une commande annulée ne montre ni retrait ni montant à payer : ils prêteraient à confusion
  const active = kind !== "cancelled";
  const pickupHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background-color:#edf4eb;"><tr><td style="padding:16px 20px;">
<strong>${t.pickup}</strong><br><span style="font-size:18px;">${escape(day)}</span><br>${hours}<br>${ADDRESS}</td></tr></table>`;

  const html = layout(locale, subject, [
    paragraph(hello),
    paragraph(intro),
    refund ? paragraph(refund) : "",
    active ? pickupHtml : "",
    `<p style="margin:0 0 4px;font-size:14px;color:#5a7a54;">${t.order} ${escape(order.id)}</p>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:15px;">`,
    ...lines.map((line) => row(line, "border-top:1px solid #dfe7dc;")),
    ...(active ? amounts.map((line, i) => row(line, i === 0 ? "border-top:2px solid #2d5a27;font-weight:bold;" : "")) : []),
    `</table>`,
    active && hasWeight ? paragraph(t.weight, "font-size:14px;color:#5a7a54;") : "",
    active ? paragraph(t.question, "margin-bottom:0;") : "",
  ].join("\n"));

  const text = [
    hello, "", intro, "",
    ...(refund ? [refund, ""] : []),
    ...(active ? [`${t.pickup} : ${day}, ${hours}`, ADDRESS, ""] : []),
    `${t.order} ${order.id}`,
    ...lines.map(([label, value]) => `- ${label} : ${value}`),
    ...(active ? ["", ...amounts.map(([label, value]) => `${label} : ${value}`)] : []),
    ...(active && hasWeight ? ["", t.weight] : []),
    ...(active ? ["", t.question] : []),
    "", "Ferme des Hirondelles",
  ].join("\n");

  return { subject: `${subject} (${order.id})`, html, text };
}

export function confirmationEmail(locale: Locale, link: string): Email {
  const t = TEXTS[locale].newsletter;
  const html = layout(locale, t.subject, [
    paragraph(t.intro),
    `<p style="margin:0 0 24px;"><a href="${escape(link)}" style="display:inline-block;background-color:#2d5a27;color:#ffffff;padding:14px 24px;text-decoration:none;font-weight:bold;">${t.button}</a></p>`,
    paragraph(t.ignore, "margin-bottom:0;font-size:14px;color:#5a7a54;"),
  ].join("\n"));
  return { subject: t.subject, html, text: [t.intro, "", link, "", t.ignore, "", "Ferme des Hirondelles"].join("\n") };
}
