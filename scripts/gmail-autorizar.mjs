// Autoriza a AndamiosOS a leer la casilla de JS y contestar desde ahí (consultas por mail, 08/12).
//
// Una sola vez. Con el JSON del cliente OAuth «App de escritorio» que se baja de Google Cloud:
//   node scripts/gmail-autorizar.mjs ~/Downloads/client_secret_XXXX.json
// Abre el navegador, JS autoriza con js@ y el script guarda en .env.local GMAIL_CLIENT_ID,
// GMAIL_CLIENT_SECRET y GMAIL_REFRESH_TOKEN (nunca los imprime). Después van a Vercel.

import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFile } from "node:child_process";

const archivo = process.argv[2];
if (!archivo) {
  console.error("Uso: node scripts/gmail-autorizar.mjs <client_secret.json>");
  process.exit(1);
}
const json = JSON.parse(readFileSync(archivo, "utf8"));
const cred = json.installed ?? json.web;
if (!cred?.client_id || !cred?.client_secret) {
  console.error("El JSON no tiene client_id y client_secret (¿es el de «App de escritorio»?).");
  process.exit(1);
}

const SCOPE = "https://www.googleapis.com/auth/gmail.modify";
const servidor = createServer();
await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
const puerto = servidor.address().port;
const redirect = `http://127.0.0.1:${puerto}`;
const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: cred.client_id,
  redirect_uri: redirect,
  response_type: "code",
  scope: SCOPE,
  access_type: "offline",
  prompt: "consent",
  login_hint: "js@andamiosbuenosaires.com.ar",
})}`;

console.log("Se abre el navegador: entrá con js@andamiosbuenosaires.com.ar y tocá «Permitir».");
console.log("Si no se abre, copiá esto en el navegador:\n" + url + "\n");
execFile("open", [url]);

const codigo = await new Promise((resolve, reject) => {
  servidor.on("request", (req, res) => {
    const q = new URL(req.url, redirect).searchParams;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    if (q.get("code")) {
      res.end("<p style='font-family:sans-serif'>Listo. Ya podés cerrar esta pestaña y volver a VS Code.</p>");
      resolve(q.get("code"));
    } else {
      res.end("<p style='font-family:sans-serif'>No se autorizó.</p>");
      reject(new Error(q.get("error") ?? "sin código"));
    }
  });
  setTimeout(() => reject(new Error("Pasaron 5 minutos sin autorizar.")), 5 * 60_000);
});
servidor.close();

const r = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ code: codigo, client_id: cred.client_id, client_secret: cred.client_secret, redirect_uri: redirect, grant_type: "authorization_code" }),
});
const t = await r.json();
if (!t.refresh_token) {
  console.error("Google no devolvió el refresh token:", t.error_description ?? t.error ?? r.status);
  process.exit(1);
}
const perfil = await (await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${t.access_token}` } })).json();

const env = ".env.local";
let texto = existsSync(env) ? readFileSync(env, "utf8") : "";
for (const [k, v] of [["GMAIL_CLIENT_ID", cred.client_id], ["GMAIL_CLIENT_SECRET", cred.client_secret], ["GMAIL_REFRESH_TOKEN", t.refresh_token]]) {
  const linea = `${k}=${v}`;
  texto = new RegExp(`^${k}=.*$`, "m").test(texto) ? texto.replace(new RegExp(`^${k}=.*$`, "m"), linea) : `${texto.replace(/\n?$/, "\n")}${linea}\n`;
}
writeFileSync(env, texto);
console.log(`Autorizado: ${perfil.emailAddress ?? "(sin perfil)"}. Las tres claves quedaron en .env.local.`);
