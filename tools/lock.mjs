// Opens or seals the password-locked "Humanoid drivers" topic of research.html.
//
//   LOCK_PASSWORD='...' node tools/lock.mjs open private/humanoid.html   # research.html -> plain HTML
//   LOCK_PASSWORD='...' node tools/lock.mjs seal private/humanoid.html   # plain HTML -> research.html
//
// Only the ciphertext is published, in <script id="humanoid-sealed">; private/ is git-ignored.
// assets/script.js decrypts it in the browser with the same scheme:
// PBKDF2-SHA256 (600,000 iterations) -> AES-GCM-256. Never commit the password.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const [cmd, file] = process.argv.slice(2);
const password = process.env.LOCK_PASSWORD;
if (!["open", "seal"].includes(cmd) || !file || !password) {
  console.error("usage: LOCK_PASSWORD='...' node tools/lock.mjs open|seal <file>");
  process.exit(1);
}

const page = new URL("../research.html", import.meta.url);
const html = readFileSync(page, "utf8");
const block = /(<script type="application\/json" id="humanoid-sealed">)([\s\S]*?)(<\/script>)/;
const found = html.match(block);
if (!found) throw new Error("research.html has no humanoid-sealed block");

const { subtle } = globalThis.crypto;
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const deriveKey = async (salt, iterations) => subtle.deriveKey(
  { name: "PBKDF2", hash: "SHA-256", salt, iterations },
  await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]),
  { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

if (cmd === "seal") {
  const iter = 600000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await subtle.encrypt({ name: "AES-GCM", iv }, await deriveKey(salt, iter), readFileSync(file));
  const sealed = JSON.stringify({ iter, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) });
  writeFileSync(page, html.replace(block, (_, start, _old, end) => start + sealed + end));
} else {
  const { iter, salt, iv, data } = JSON.parse(found[2]);
  const buf = (s) => Buffer.from(s, "base64");
  const plain = await subtle.decrypt({ name: "AES-GCM", iv: buf(iv) }, await deriveKey(buf(salt), iter), buf(data))
    .catch(() => { console.error("wrong password"); process.exit(1); });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(plain));
}
