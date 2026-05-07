import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

export async function promptForMasterPassword() {
  const rl = readline.createInterface({ input, output });
  try {
    const value = await rl.question("Master password: ");
    if (!value.trim()) {
      throw new Error("Master password is required.");
    }
    return value;
  } finally {
    rl.close();
  }
}
