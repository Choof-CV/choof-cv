/** Échec de démarrage (avant que le logger n'existe) : une ligne JSON sur la sortie d'erreur, code 1. */
export function reportFatal(service: string, error: unknown): void {
  const message = error instanceof Error ? error.message : "startup failed";
  process.stderr.write(`${JSON.stringify({ level: "fatal", service, msg: message })}\n`);
  process.exitCode = 1;
}
