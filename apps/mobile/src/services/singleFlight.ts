/** Prevent concurrent mutations before React has rendered a disabled button. */
export function createSingleFlight() {
  let running = false;
  return {
    async run<T>(operation: () => Promise<T>): Promise<T | undefined> {
      if (running) return undefined;
      running = true;
      try {
        return await operation();
      } finally {
        running = false;
      }
    },
  };
}
