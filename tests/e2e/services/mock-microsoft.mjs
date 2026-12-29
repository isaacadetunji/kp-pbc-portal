// Stand-in for Microsoft sign-in and Microsoft Graph sendMail. Accepts only what the
// real services accept, and writes each message to $MAIL_DIR like smtp-sink.mjs does.
// POST /__fail {"status":429,"times":1,"retryAfter":1} makes the next sends fail.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.MSGRAPH_PORT ?? 54326);
const DIR = path.resolve(process.env.MAIL_DIR ?? "./mail");
fs.mkdirSync(DIR, { recursive: true });
let seq = 0, fail = null, tokens = 0;

http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const json = (status, value, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(value === null ? "" : JSON.stringify(value)); };
  const error = (status, code, message, headers) => json(status, { error: { code, message } }, headers);

  if (req.url === "/__fail") { fail = JSON.parse(body); return json(200, {}); }
  if (req.url === "/kp-test-tenant/oauth2/v2.0/token") {
    const f = new URLSearchParams(body);
    if (f.get("client_id") !== "kp-test-app" || f.get("client_secret") !== "kp-test-secret") return json(401, { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." });
    if (f.get("grant_type") !== "client_credentials" || f.get("scope") !== "https://graph.microsoft.com/.default") return json(400, { error: "invalid_scope", error_description: "AADSTS70011" });
    return json(200, { token_type: "Bearer", expires_in: 3599, access_token: `token-${++tokens}` });
  }
  const m = /^\/v1\.0\/users\/([^/]+)\/sendMail$/.exec(req.url ?? "");
  if (!m || req.method !== "POST") return error(404, "BadRequest", "Resource not found");
  if (!/^Bearer token-\d+$/.test(req.headers.authorization ?? "")) return error(401, "InvalidAuthenticationToken", "Access token is empty.");
  if (fail && fail.times > 0) { fail.times--; return error(fail.status, fail.code ?? "ApplicationThrottled", "Simulated", { "retry-after": String(fail.retryAfter ?? 1) }); }
  if (decodeURIComponent(m[1]) !== "bridge@kp.test") return error(403, "ErrorAccessDenied", "Access is denied.");
  const { message, saveToSentItems } = JSON.parse(body);
  if (message.internetMessageHeaders?.some((h) => !/^x-/i.test(h.name))) return error(400, "InvalidInternetMessageHeader", "Header names must start with x-");
  const mail = {
    from: "bridge@kp.test", to: message.toRecipients.map((r) => r.emailAddress.address), subject: message.subject,
    date: new Date().toISOString(), html: message.body.content, text: null, via: "microsoft", saved: saveToSentItems !== false,
  };
  const base = path.join(DIR, `${Date.now()}-g${String(++seq).padStart(4, "0")}.json`);
  fs.writeFileSync(`${base}.tmp`, JSON.stringify(mail, null, 2));
  fs.renameSync(`${base}.tmp`, base);
  console.log(`${mail.date} mail to=${mail.to} subject=${JSON.stringify(mail.subject)}`);
  json(202, null, { "request-id": `req-${seq}` });
}).listen(PORT, "127.0.0.1", () => console.log(`Microsoft stand-in on 127.0.0.1:${PORT}`));
