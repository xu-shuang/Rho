import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("config and account APIs respond", async () => {
  const tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "rho-backend-test-"));
  process.env.RHO_DATA_DIR = tempDataDir;

  const [{ writeJsonFile }, { createBackendApp }, { ACCOUNTS_PATH, CONFIG_PATH, HISTORIES_PATH, LOGS_PATH }] =
    await Promise.all([
      import("../src/services/json-store.mjs"),
      import("../src/app.mjs"),
      import("../src/services/paths.mjs"),
    ]);

  await writeJsonFile(ACCOUNTS_PATH, []);
  await writeJsonFile(CONFIG_PATH, { notional: "100", scheduleTime: "09:00" });
  await writeJsonFile(HISTORIES_PATH, {});
  await writeJsonFile(LOGS_PATH, []);

  const { app, scheduler } = await createBackendApp({ masterPassword: "master-pass" });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const createResponse = await fetch(`${baseUrl}/api/accounts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: "acc-1",
        apiKey: "api-key-1234",
        secret: "secret-1234",
        enabled: true,
        proxy: {
          enabled: false,
          host: "127.0.0.1",
          port: "",
        },
      }),
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    assert.equal(created.account.label, "acc-1");

    const configResponse = await fetch(`${baseUrl}/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scheduleTime: "10:30", notional: "200" }),
    });
    assert.equal(configResponse.status, 200);
    const configBody = await configResponse.json();
    assert.equal(configBody.config.scheduleTime, "10:30");
    assert.equal(configBody.config.notional, "200");

    const listResponse = await fetch(`${baseUrl}/api/accounts`);
    const listBody = await listResponse.json();
    assert.equal(listBody.accounts.length, 1);
  } finally {
    await scheduler.stop();
    await new Promise((resolve) => server.close(resolve));
    delete process.env.RHO_DATA_DIR;
  }
});
