import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { freshState, stateSchema, type MeetingState } from "./model.js";

/** Durable single-process demo store. Replace with database transactions for production. */
export interface MeetingRepository {
  transaction<T>(operation: (state: MeetingState) => T): Promise<T>;
}
export class MeetingStore {
  private queue: Promise<unknown> = Promise.resolve();
  private state: MeetingState | undefined;

  constructor(private readonly file: string | null) {}

  transaction<T>(operation: (state: MeetingState) => T): Promise<T> {
    const result = this.queue.then(async () => {
      if (!this.state) {
        try {
          this.state = this.file
            ? stateSchema.parse(JSON.parse(await readFile(this.file, "utf8")))
            : freshState();
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          this.state = freshState();
        }
      }
      const draft = structuredClone(this.state);
      const value = operation(draft);
      if (this.file && JSON.stringify(draft) !== JSON.stringify(this.state)) {
        await mkdir(dirname(this.file), { recursive: true });
        const temporary = `${this.file}.${randomUUID()}.tmp`;
        await writeFile(temporary, JSON.stringify(draft), { mode: 0o600 });
        await rename(temporary, this.file);
      }
      this.state = draft;
      return structuredClone(value);
    });
    this.queue = result.catch(() => undefined);
    return result;
  }
}
