// La casilla de JS en Gmail (JS, 08/12): lo que llega a info@ y el formulario de la web. SOLO
// server-side.
//
// OAuth con un refresh token de la casilla de JS (scripts/gmail-autorizar.mjs lo saca una vez):
// GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET y GMAIL_REFRESH_TOKEN. La app de Google es «Interna»
// (Workspace), así que el token no vence. Sin las tres, hayGmail() es false y no se lee nada.
// Sólo fetch, sin el SDK de Google.

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export function hayGmail(env: Record<string, string | undefined> = process.env): boolean {
  return !!(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
}

let token: { valor: string; vence: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.vence > Date.now() + 60_000) return token.valor;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_CLIENT_ID ?? "",
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? "",
      refresh_token: process.env.GMAIL_REFRESH_TOKEN ?? "",
      grant_type: "refresh_token",
    }),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`Gmail no dio acceso: ${j.error_description ?? j.error ?? r.status}`);
  token = { valor: j.access_token, vence: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return token.valor;
}

async function gmail<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${API}${ruta}`, {
    ...init,
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
  });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    throw new Error(`Gmail ${r.status} en ${ruta.split("?")[0]}: ${t.slice(0, 300)}`);
  }
  return (await r.json()) as T;
}

export type ParteGmail = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: ParteGmail[];
};

export type MensajeGmail = {
  id: string;
  threadId: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: ParteGmail;
};

/** Los ids que cumplen la búsqueda (sintaxis de Gmail), del más nuevo al más viejo, hasta `max`. */
export async function buscarMensajes(q: string, max = 300): Promise<{ id: string; threadId: string }[]> {
  const out: { id: string; threadId: string }[] = [];
  let pageToken: string | undefined;
  do {
    const j = await gmail<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string }>(`/messages?${new URLSearchParams({ q, maxResults: "100", ...(pageToken ? { pageToken } : {}) })}`);
    out.push(...(j.messages ?? []));
    pageToken = j.nextPageToken;
  } while (pageToken && out.length < max);
  return out.slice(0, max);
}

/** El Message-ID de un mail (para reconocer las respuestas). */
export async function messageIdDe(id: string): Promise<string | null> {
  const j = await gmail<MensajeGmail>(`/messages/${id}?format=metadata&metadataHeaders=Message-ID`);
  return j.payload?.headers?.find((h) => h.name.toLowerCase() === "message-id")?.value?.trim() ?? null;
}

export function leerMensajeGmail(id: string): Promise<MensajeGmail> {
  return gmail<MensajeGmail>(`/messages/${id}?format=full`);
}

export async function bajarAdjuntoGmail(mensajeId: string, adjuntoId: string): Promise<Buffer> {
  const j = await gmail<{ data?: string }>(`/messages/${mensajeId}/attachments/${adjuntoId}`);
  return Buffer.from(j.data ?? "", "base64url");
}

/** La etiqueta (la crea si no existe) y se la pone al mensaje. */
export async function etiquetar(mensajeId: string, nombre: string): Promise<void> {
  const { labels } = await gmail<{ labels?: { id: string; name: string }[] }>("/labels");
  let id = labels?.find((l) => l.name === nombre)?.id;
  if (!id) id = (await gmail<{ id: string }>("/labels", { method: "POST", body: JSON.stringify({ name: nombre, labelListVisibility: "labelShow", messageListVisibility: "show" }) })).id;
  await gmail(`/messages/${mensajeId}/modify`, { method: "POST", body: JSON.stringify({ addLabelIds: [id] }) });
}

/** Lo saca de Recibidos (archivar): el mail y sus etiquetas quedan. */
export async function archivarGmail(mensajeId: string): Promise<void> {
  await gmail(`/messages/${mensajeId}/modify`, { method: "POST", body: JSON.stringify({ removeLabelIds: ["INBOX"] }) });
}

/** Las direcciones desde las que puede mandar la casilla (la principal y los alias, como info@). */
export async function direccionesPropias(): Promise<string[]> {
  const j = await gmail<{ sendAs?: { sendAsEmail: string; verificationStatus?: string; isPrimary?: boolean }[] }>("/settings/sendAs");
  return (j.sendAs ?? []).filter((s) => s.isPrimary || s.verificationStatus === "accepted").map((s) => s.sendAsEmail.toLowerCase());
}

/** Manda un mail ya armado (RFC 822, mail/leer.ts → armarMail). Con threadId queda en el mismo hilo. */
export async function mandarMail(crudo: string, threadId?: string | null): Promise<{ id: string; threadId: string }> {
  return gmail<{ id: string; threadId: string }>("/messages/send", {
    method: "POST",
    body: JSON.stringify({ raw: Buffer.from(crudo).toString("base64url"), ...(threadId ? { threadId } : {}) }),
  });
}
