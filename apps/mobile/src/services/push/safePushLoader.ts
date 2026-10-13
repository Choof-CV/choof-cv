/** Unsupported environments must not import or initialize native push code. */
export async function loadSupportedPush<T>(
  supported: boolean,
  load: () => Promise<T>,
): Promise<T | null> {
  return supported ? load() : null;
}
