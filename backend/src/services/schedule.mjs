export function computeNextRun(scheduleTime, now = new Date()) {
  const [hours, minutes] = scheduleTime.split(":").map((part) => Number.parseInt(part, 10));
  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setHours(hours, minutes, 0, 0);

  if (next <= now) {
    next.setDate(next.getDate() + 1);
  }

  return next;
}

export class DailyScheduler {
  constructor({ getScheduleTime, onRun }) {
    this.getScheduleTime = getScheduleTime;
    this.onRun = onRun;
    this.timeoutId = null;
    this.nextRunAt = null;
  }

  async scheduleNext() {
    const scheduleTime = await this.getScheduleTime();
    this.nextRunAt = computeNextRun(scheduleTime);
    const delay = Math.max(this.nextRunAt.getTime() - Date.now(), 1000);
    this.timeoutId = setTimeout(async () => {
      try {
        await this.onRun();
      } finally {
        await this.scheduleNext();
      }
    }, delay);
  }

  async start() {
    await this.stop();
    await this.scheduleNext();
  }

  async stop() {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }
}
