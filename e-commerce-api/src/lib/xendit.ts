import { HTTPException } from "hono/http-exception";
import { env } from "../config/env";

export type XenditInvoice = {
  id: string;
  external_id: string;
  invoice_url: string;
  status: string;
  amount: number;
  currency: string;
};

export type CreateInvoiceInput = {
  externalId: string;
  amount: number;
  description: string;
  payerEmail?: string;
};

const getAuthorization = () => {
  const secretKey = env.XENDIT_SECRET_KEY;

  if (!secretKey) {
    throw new HTTPException(503, {
      message: "Payment provider is not configured",
    });
  }

  return `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`;
};

export const createXenditInvoice = async (
  input: CreateInvoiceInput,
): Promise<XenditInvoice> => {
  let response: Response;

  try {
    response = await fetch(`${env.XENDIT_API_URL}/v2/invoices`, {
      method: "POST",
      headers: {
        Authorization: getAuthorization(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        external_id: input.externalId,
        amount: input.amount,
        description: input.description,
        payer_email: input.payerEmail,
        currency: "IDR",
        invoice_duration: 86400,
        success_redirect_url: env.XENDIT_SUCCESS_REDIRECT_URL,
        failure_redirect_url: env.XENDIT_FAILURE_REDIRECT_URL,
      }),
    });
  } catch {
    throw new HTTPException(502, {
      message: "Failed to reach Xendit",
    });
  }

  if (!response.ok) {
    const detail = await response.text();

    throw new HTTPException(502, {
      message: `Failed to create Xendit invoice: ${detail.slice(0, 200)}`,
    });
  }

  return (await response.json()) as XenditInvoice;
};

export const getXenditInvoice = async (
  invoiceId: string,
): Promise<XenditInvoice | null> => {
  let response: Response;

  try {
    response = await fetch(
      `${env.XENDIT_API_URL}/v2/invoices/${encodeURIComponent(invoiceId)}`,
      {
        headers: {
          Authorization: getAuthorization(),
        },
      },
    );
  } catch {
    throw new HTTPException(502, {
      message: "Failed to reach Xendit",
    });
  }

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const detail = await response.text();

    throw new HTTPException(502, {
      message: `Failed to fetch Xendit invoice: ${detail.slice(0, 200)}`,
    });
  }

  return (await response.json()) as XenditInvoice;
};

export const expireXenditInvoice = async (
  invoiceId: string,
): Promise<XenditInvoice | null> => {
  let response: Response;

  try {
    response = await fetch(
      `${env.XENDIT_API_URL}/invoices/${encodeURIComponent(invoiceId)}/expire!`,
      {
        method: "POST",
        headers: {
          Authorization: getAuthorization(),
        },
      },
    );
  } catch {
    throw new HTTPException(502, {
      message: "Failed to reach Xendit",
    });
  }

  if (!response.ok) {
    const detail = await response.text();

    if (detail.includes("INVOICE_NOT_FOUND_ERROR")) {
      const invoice = await getXenditInvoice(invoiceId);

      if (!invoice || invoice.status === "EXPIRED") {
        return null;
      }

      throw new HTTPException(409, {
        message: `Invoice is ${invoice.status}`,
      });
    }

    throw new HTTPException(502, {
      message: `Failed to expire Xendit invoice: ${detail.slice(0, 200)}`,
    });
  }

  return (await response.json()) as XenditInvoice;
};
