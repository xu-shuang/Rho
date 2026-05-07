import { readJsonFile, writeJsonFile } from "./json-store.mjs";
import { CONFIG_PATH } from "./paths.mjs";

const DEFAULT_CONFIG = {
  notional: "100",
  scheduleTime: "09:00",
};

export function validateScheduleTime(scheduleTime) {
  if (!/^\d{2}:\d{2}$/.test(scheduleTime)) {
    throw new Error("Schedule time must use HH:MM format.");
  }

  const [hours, minutes] = scheduleTime.split(":").map((part) => Number.parseInt(part, 10));
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error("Schedule time must be a valid local 24h time.");
  }
}

export class ConfigStore {
  async getConfig() {
    return readJsonFile(CONFIG_PATH, DEFAULT_CONFIG);
  }

  async updateConfig(patch) {
    const current = await this.getConfig();
    const next = {
      ...current,
      ...patch,
    };

    if (patch.notional != null && !String(patch.notional).trim()) {
      throw new Error("Notional is required.");
    }

    validateScheduleTime(next.scheduleTime);
    await writeJsonFile(CONFIG_PATH, next);
    return next;
  }
}
