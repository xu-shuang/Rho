import crypto from "node:crypto";

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;

function deriveKey(masterPassword, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(masterPassword, salt, KEY_LENGTH, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export async function encryptSecretPayload(masterPassword, payload) {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = await deriveKey(masterPassword, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = JSON.stringify(payload);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    algorithm: "aes-256-gcm",
    salt: salt.toString("hex"),
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
    ciphertext: ciphertext.toString("hex"),
  };
}

export async function decryptSecretPayload(masterPassword, encryptedPayload) {
  try {
    const key = await deriveKey(masterPassword, Buffer.from(encryptedPayload.salt, "hex"));
    const decipher = crypto.createDecipheriv(
      encryptedPayload.algorithm,
      key,
      Buffer.from(encryptedPayload.iv, "hex"),
    );
    decipher.setAuthTag(Buffer.from(encryptedPayload.authTag, "hex"));

    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(encryptedPayload.ciphertext, "hex")),
      decipher.final(),
    ]).toString("utf8");

    return JSON.parse(plaintext);
  } catch {
    throw new Error("Unable to decrypt credentials. Check the master password.");
  }
}
