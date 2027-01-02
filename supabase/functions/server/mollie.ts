// Dialogue avec Mollie, le prestataire de paiement. Les règles sont dans payments.ts.

const TIMEOUT_MS = 8000;

export interface MollieRefund {
  id: string;
  status: "queued" | "pending" | "processing" | "refunded" | "failed" | "canceled";
  amount: { value: string };
}

export interface MolliePayment {
  id: string;
  mode: "test" | "live";
  status: string;
  amount: { value: string };
  isCancelable?: boolean;
  _links: { checkout?: { href: string } };
  _embedded?: { refunds?: MollieRefund[] };
}

export interface NewPayment {
  orderId: string;
  amount: number;
  method: string[];
  locale: string;
  redirectUrl: string;
  webhookUrl: string;
}

const euros = (value: number) => ({ currency: "EUR", value: value.toFixed(2) });

export const mollieApi = ({ key, baseUrl = "https://api.mollie.com/v2" }: { key: string; baseUrl?: string }) => {
  // La clé d'idempotence évite à Mollie de traiter deux fois la même demande
  const request = async (method: string, path: string, body?: unknown, idempotencyKey?: string) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Mollie ${method} ${path} failed (${response.status}): ${await response.text()}`);
    return response.json();
  };

  return {
    create: ({ orderId, amount, ...payment }: NewPayment): Promise<MolliePayment> =>
      request("POST", "/payments", {
        ...payment,
        amount: euros(amount),
        description: `Acompte ${orderId}`,
        metadata: { orderId },
      }, `payment-${orderId}`),

    get: (id: string): Promise<MolliePayment> =>
      request("GET", `/payments/${encodeURIComponent(id)}?embed=refunds`),

    cancel: (id: string): Promise<MolliePayment> => request("DELETE", `/payments/${encodeURIComponent(id)}`),

    refund: (id: string, amount: number, orderId: string, idempotencyKey: string): Promise<MollieRefund> =>
      request("POST", `/payments/${encodeURIComponent(id)}/refunds`, {
        amount: euros(amount),
        description: `Remboursement ${orderId}`,
      }, idempotencyKey),
  };
};

export type MollieApi = ReturnType<typeof mollieApi>;
