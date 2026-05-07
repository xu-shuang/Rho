import test from "node:test";
import assert from "node:assert/strict";
import { decryptSecretPayload, encryptSecretPayload } from "../src/services/crypto-store.mjs";

test("encrypt/decrypt roundtrip succeeds", async () => {
  const encrypted = await encryptSecretPayload("master-pass", {
    apiKey: "key",
    secret: "secret",
  });
  const decrypted = await decryptSecretPayload("master-pass", encrypted);
  assert.deepEqual(decrypted, {
    apiKey: "key",
    secret: "secret",
  });
});

test("decrypt fails with wrong password", async () => {
  const encrypted = await encryptSecretPayload("master-pass", {
    apiKey: "key",
    secret: "secret",
  });
  await assert.rejects(() => decryptSecretPayload("wrong-pass", encrypted), /master password/i);
});
