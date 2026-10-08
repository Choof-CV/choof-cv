// @ts-check
// Relais TCP de DÉVELOPPEMENT : téléphone (Wi-Fi) → PC Windows → API lancée dans WSL.
//
// Pourquoi : WSL (réseau NAT) n'expose ses ports qu'à Windows (127.0.0.1), pas au Wi-Fi ; l'API doit tourner
// dans WSL pour joindre PostgreSQL. Ce relais, lancé sous Windows, rend l'API joignable par l'iPhone sans
// modifier la configuration réseau du système. À n'utiliser que le temps des tests, sur un réseau de confiance.
//
// Usage (sous Windows) : node tools/lan-proxy.mjs [port_écouté=3001] [port_API=3000] [adresse_écoutée=0.0.0.0]
import net from "node:net";

const [listenPort = "3001", targetPort = "3000", listenHost = "0.0.0.0"] = process.argv.slice(2);

const server = net.createServer((client) => {
  const upstream = net.connect(Number(targetPort), "127.0.0.1");
  const close = () => {
    client.destroy();
    upstream.destroy();
  };
  client.on("error", close);
  upstream.on("error", close);
  client.pipe(upstream).pipe(client);
});

server.on("error", (error) => {
  console.error(`Relais impossible : ${error.message}`);
  process.exitCode = 1;
});

server.listen(Number(listenPort), listenHost, () => {
  console.log(
    `Relais actif : ${listenHost}:${listenPort} → 127.0.0.1:${targetPort} (Ctrl+C pour arrêter)`,
  );
});
