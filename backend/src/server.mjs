import { createServer } from "node:http";
import { createBackendApp } from "./app.mjs";
import { promptForMasterPassword } from "./services/prompt.mjs";

const port = Number.parseInt(process.env.PORT ?? "3010", 10);

async function main() {
  const masterPassword = await promptForMasterPassword();
  const { app } = await createBackendApp({ masterPassword });
  const server = createServer(app);

  server.listen(port, () => {
    console.log(`Rho backend listening on http://localhost:${port}`);
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
