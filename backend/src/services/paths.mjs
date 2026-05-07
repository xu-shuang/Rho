import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export const DATA_DIR = process.env.RHO_DATA_DIR
  ? path.resolve(process.env.RHO_DATA_DIR)
  : path.join(ROOT_DIR, "data");
export const ACCOUNTS_PATH = path.join(DATA_DIR, "accounts.json");
export const CONFIG_PATH = path.join(DATA_DIR, "config.json");
export const HISTORIES_PATH = path.join(DATA_DIR, "histories.json");
export const LOGS_PATH = path.join(DATA_DIR, "logs.json");
