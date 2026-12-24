// Makes a new /admin password: hash into data/admin.json, plain text into ADMIN-PASSWORD.txt (never inside web/).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pw = crypto.randomBytes(15).toString("base64url"), salt = crypto.randomBytes(16);
fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "data", "admin.json"), JSON.stringify({ salt: salt.toString("hex"), hash: crypto.scryptSync(pw, salt, 64).toString("hex") }), { mode: 0o600 });
fs.writeFileSync(path.join(ROOT, "ADMIN-PASSWORD.txt"), pw + "\n", { mode: 0o600 });
console.log("New password saved in ADMIN-PASSWORD.txt");
