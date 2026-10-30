# Inventaire des licences

> Fichier généré par `pnpm licenses:inventory` — ne pas modifier à la main.
> Politique : `license-policy.json` (CDC §12.3, décisions D-035, D-036, D-040 et D-046 à D-051).

Licences autorisées : MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, PostgreSQL, 0BSD.
Licences autorisées pour l'outillage de développement uniquement : BlueOak-1.0.0, MPL-2.0, Unlicense, CC-BY-4.0.
Licences autorisées pour un paquet nommé uniquement : Python-2.0 : argparse (D-047 — chaîne argparse → js-yaml → @nestjs/swagger) ; CC0-1.0 : mdn-data (D-053 — chaîne mdn-data → css-tree → react-native-svg (pictogrammes et formes de l'application mobile)) ; MIT-0 : nodemailer (D-058 — envoi SMTP des codes de vérification (§6.1, §9.2) ; dépendance directe de l'API, sans sous-dépendance) ; OFL-1.1 : @expo-google-fonts/archivo, @expo-google-fonts/ibm-plex-sans, @expo-google-fonts/ibm-plex-sans-arabic (D-062 — polices de la maquette noir et blanc de l'application mobile (licence « MIT AND OFL-1.1 » : code MIT, fichiers de police OFL-1.1) ; dépendances directes, sans sous-dépendance).
Racines d'outillage (D-050), contrôlées elles-mêmes comme dépendances d'exécution, dont le sous-arbre n'est pas une dépendance d'exécution des applications, sauf paquet également atteint par un chemin d'exécution : @babel/core, @expo/cli, @expo/config, @expo/config-plugins, @expo/fingerprint, @expo/metro-config, babel-preset-expo.

## Dépendances npm (toutes, y compris développement)

| Paquet | Versions | Licence | Statut |
|---|---|---|---|
| @babel/code-frame | 7.29.7 | MIT | Autorisée |
| @babel/compat-data | 7.29.7 | MIT | Autorisée |
| @babel/core | 7.29.7 | MIT | Autorisée |
| @babel/generator | 7.29.8 | MIT | Autorisée |
| @babel/helper-annotate-as-pure | 7.29.7 | MIT | Autorisée |
| @babel/helper-compilation-targets | 7.29.7 | MIT | Autorisée |
| @babel/helper-create-class-features-plugin | 7.29.7 | MIT | Autorisée |
| @babel/helper-create-regexp-features-plugin | 7.29.7 | MIT | Autorisée |
| @babel/helper-define-polyfill-provider | 0.6.8 | MIT | Autorisée |
| @babel/helper-globals | 7.29.7 | MIT | Autorisée |
| @babel/helper-member-expression-to-functions | 7.29.7 | MIT | Autorisée |
| @babel/helper-module-imports | 7.29.7 | MIT | Autorisée |
| @babel/helper-module-transforms | 7.29.7 | MIT | Autorisée |
| @babel/helper-optimise-call-expression | 7.29.7 | MIT | Autorisée |
| @babel/helper-plugin-utils | 7.29.7 | MIT | Autorisée |
| @babel/helper-remap-async-to-generator | 7.29.7 | MIT | Autorisée |
| @babel/helper-replace-supers | 7.29.7 | MIT | Autorisée |
| @babel/helper-skip-transparent-expression-wrappers | 7.29.7 | MIT | Autorisée |
| @babel/helper-string-parser | 7.29.7 | MIT | Autorisée |
| @babel/helper-validator-identifier | 7.29.7 | MIT | Autorisée |
| @babel/helper-validator-option | 7.29.7 | MIT | Autorisée |
| @babel/helper-wrap-function | 7.29.7 | MIT | Autorisée |
| @babel/helpers | 7.29.7 | MIT | Autorisée |
| @babel/parser | 7.29.9 | MIT | Autorisée |
| @babel/plugin-proposal-decorators | 7.29.7 | MIT | Autorisée |
| @babel/plugin-proposal-export-default-from | 7.29.7 | MIT | Autorisée |
| @babel/plugin-syntax-decorators | 7.29.7 | MIT | Autorisée |
| @babel/plugin-syntax-dynamic-import | 7.8.3 | MIT | Autorisée |
| @babel/plugin-syntax-export-default-from | 7.29.7 | MIT | Autorisée |
| @babel/plugin-syntax-flow | 7.29.7 | MIT | Autorisée |
| @babel/plugin-syntax-jsx | 7.29.7 | MIT | Autorisée |
| @babel/plugin-syntax-nullish-coalescing-operator | 7.8.3 | MIT | Autorisée |
| @babel/plugin-syntax-optional-chaining | 7.8.3 | MIT | Autorisée |
| @babel/plugin-syntax-typescript | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-async-generator-functions | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-async-to-generator | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-block-scoping | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-class-properties | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-class-static-block | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-classes | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-destructuring | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-export-namespace-from | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-flow-strip-types | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-for-of | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-logical-assignment-operators | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-modules-commonjs | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-named-capturing-groups-regex | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-nullish-coalescing-operator | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-object-rest-spread | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-optional-catch-binding | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-optional-chaining | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-parameters | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-private-methods | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-private-property-in-object | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-react-display-name | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-react-jsx | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-react-jsx-development | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-react-pure-annotations | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-runtime | 7.29.7 | MIT | Autorisée |
| @babel/plugin-transform-typescript | 7.29.9 | MIT | Autorisée |
| @babel/plugin-transform-unicode-regex | 7.29.7 | MIT | Autorisée |
| @babel/preset-typescript | 7.29.7 | MIT | Autorisée |
| @babel/runtime | 7.29.7 | MIT | Autorisée |
| @babel/template | 7.29.7 | MIT | Autorisée |
| @babel/traverse | 7.29.8 | MIT | Autorisée |
| @babel/types | 7.29.8 | MIT | Autorisée |
| @balena/dockerignore | 1.0.2 | Apache-2.0 | Autorisée |
| @borewit/text-codec | 0.2.2 | MIT | Autorisée |
| @bufbuild/protobuf | 1.10.1 | (Apache-2.0 AND BSD-3-Clause) | Autorisée |
| @cacheable/memory | 2.2.0 | MIT | Autorisée |
| @cacheable/utils | 2.5.0 | MIT | Autorisée |
| @config-plugins/react-native-webrtc | 15.0.2 | MIT | Autorisée |
| @eslint-community/eslint-utils | 4.10.1 | MIT | Autorisée |
| @eslint-community/regexpp | 4.12.2 | MIT | Autorisée |
| @eslint/config-array | 0.23.5 | Apache-2.0 | Autorisée |
| @eslint/config-helpers | 0.7.0 | Apache-2.0 | Autorisée |
| @eslint/core | 1.2.1 | Apache-2.0 | Autorisée |
| @eslint/js | 10.0.1 | MIT | Autorisée |
| @eslint/object-schema | 3.0.5 | Apache-2.0 | Autorisée |
| @eslint/plugin-kit | 0.7.3 | Apache-2.0 | Autorisée |
| @expo-google-fonts/archivo | 0.4.2 | MIT AND OFL-1.1 | Autorisée pour ce seul paquet (exception nominative) |
| @expo-google-fonts/ibm-plex-sans | 0.4.1 | MIT AND OFL-1.1 | Autorisée pour ce seul paquet (exception nominative) |
| @expo-google-fonts/ibm-plex-sans-arabic | 0.4.2 | MIT AND OFL-1.1 | Autorisée pour ce seul paquet (exception nominative) |
| @expo/* (binaire de plateforme) | 0.27.1 | MIT | Autorisée |
| @expo/cli | 58.1.17 | MIT | Autorisée |
| @expo/code-signing-certificates | 0.0.7 | MIT | Autorisée |
| @expo/config | 58.0.9 | MIT | Autorisée |
| @expo/config-plugins | 58.0.11 | MIT | Autorisée |
| @expo/config-types | 58.0.3 | MIT | Autorisée |
| @expo/devcert | 1.2.2 | MIT | Autorisée |
| @expo/devtools | 58.0.2 | MIT | Autorisée |
| @expo/dom-webview | 58.0.2 | MIT | Autorisée |
| @expo/env | 2.5.3 | MIT | Autorisée |
| @expo/fingerprint | 0.21.7 | MIT | Autorisée |
| @expo/image-utils | 0.12.6 | MIT | Autorisée |
| @expo/inline-modules | 0.2.8 | MIT | Autorisée |
| @expo/json-file | 11.2.1 | MIT | Autorisée |
| @expo/local-build-cache-provider | 58.0.9 | MIT | Autorisée |
| @expo/log-box | 58.0.13 | MIT | Autorisée |
| @expo/log-box-utils | 58.0.2 | MIT | Autorisée |
| @expo/metro | 58.0.0 | MIT | Autorisée |
| @expo/metro-config | 58.0.19 | MIT | Autorisée |
| @expo/metro-file-map | 58.0.5 | MIT | Autorisée |
| @expo/osascript | 2.8.1 | MIT | Autorisée |
| @expo/package-manager | 1.14.2 | MIT | Autorisée |
| @expo/platforms | 58.0.1 | MIT | Autorisée |
| @expo/plist | 0.10.1 | MIT | Autorisée |
| @expo/prebuild-config | 58.0.17 | MIT | Autorisée |
| @expo/require-utils | 58.0.5 | MIT | Autorisée |
| @expo/router-server | 58.0.19 | MIT | Autorisée |
| @expo/schema-utils | 58.0.2 | MIT | Autorisée |
| @expo/sdk-runtime-versions | 1.0.1 | MIT | Autorisée |
| @expo/spawn-async | 1.8.0 | MIT | Autorisée |
| @expo/sudo-prompt | 9.3.2 | MIT | Autorisée |
| @expo/ws-tunnel | 2.0.1 | MIT | Autorisée |
| @expo/xcpretty | 4.4.7 | MIT | Autorisée |
| @floating-ui/core | 1.8.0 | MIT | Autorisée |
| @floating-ui/dom | 1.7.6 | MIT | Autorisée |
| @floating-ui/utils | 0.2.12 | MIT | Autorisée |
| @grpc/grpc-js | 1.14.5 | Apache-2.0 | Autorisée |
| @grpc/proto-loader | 0.7.15, 0.8.1 | Apache-2.0 | Autorisée |
| @humanfs/core | 0.19.2 | Apache-2.0 | Autorisée |
| @humanfs/node | 0.16.8 | Apache-2.0 | Autorisée |
| @humanfs/types | 0.15.0 | Apache-2.0 | Autorisée |
| @humanwhocodes/module-importer | 1.0.1 | Apache-2.0 | Autorisée |
| @humanwhocodes/retry | 0.4.3 | Apache-2.0 | Autorisée |
| @isaacs/cliui | 8.0.2 | ISC | Autorisée |
| @isaacs/ttlcache | 1.4.1 | ISC | Autorisée |
| @jest/schemas | 29.6.3 | MIT | Autorisée |
| @jest/types | 29.6.3 | MIT | Autorisée |
| @jridgewell/gen-mapping | 0.3.13 | MIT | Autorisée |
| @jridgewell/remapping | 2.3.5 | MIT | Autorisée |
| @jridgewell/resolve-uri | 3.1.2 | MIT | Autorisée |
| @jridgewell/source-map | 0.3.11 | MIT | Autorisée |
| @jridgewell/sourcemap-codec | 1.6.0 | MIT | Autorisée |
| @jridgewell/trace-mapping | 0.3.31 | MIT | Autorisée |
| @js-sdsl/ordered-map | 4.4.2 | MIT | Autorisée |
| @keyv/bigmap | 1.3.1 | MIT | Autorisée |
| @keyv/serialize | 1.1.1 | MIT | Autorisée |
| @kwsites/file-exists | 1.1.1 | MIT | Autorisée |
| @livekit/components-core | 0.12.15 | Apache-2.0 | Autorisée |
| @livekit/components-react | 2.9.24 | Apache-2.0 | Autorisée |
| @livekit/mutex | 1.1.1 | Apache-2.0 | Autorisée |
| @livekit/protocol | 1.52.1 | Apache-2.0 | Autorisée |
| @livekit/react-native | 3.0.0 | Apache-2.0 | Autorisée |
| @livekit/react-native-expo-plugin | 1.0.3 | Apache-2.0 | Autorisée |
| @livekit/react-native-webrtc | 144.2.0 | MIT | Autorisée |
| @lukeed/csprng | 1.1.0 | MIT | Autorisée |
| @microsoft/tsdoc | 0.17.0 | MIT | Autorisée |
| @nestjs/common | 12.1.0 | MIT | Autorisée |
| @nestjs/core | 12.1.0 | MIT | Autorisée |
| @nestjs/mapped-types | 12.0.0 | MIT | Autorisée |
| @nestjs/platform-express | 12.1.0 | MIT | Autorisée |
| @nestjs/swagger | 12.0.2 | MIT | Autorisée |
| @nestjs/testing | 12.1.0 | MIT | Autorisée |
| @noble/hashes | 1.8.0 | MIT | Autorisée |
| @noxcturnal/* (binaire de plateforme) | 0.1.11 | MIT | Autorisée |
| @oxc-project/types | 0.151.0, 0.154.0 | MIT | Autorisée |
| @paralleldrive/cuid2 | 2.3.1 | MIT | Autorisée |
| @pinojs/redact | 0.4.0 | MIT | Autorisée |
| @pkgjs/parseargs | 0.11.0 | MIT | Autorisée |
| @protobufjs/aspromise | 1.1.2 | BSD-3-Clause | Autorisée |
| @protobufjs/base64 | 1.1.2 | BSD-3-Clause | Autorisée |
| @protobufjs/codegen | 2.0.5 | BSD-3-Clause | Autorisée |
| @protobufjs/eventemitter | 1.1.1 | BSD-3-Clause | Autorisée |
| @protobufjs/fetch | 1.1.1 | BSD-3-Clause | Autorisée |
| @protobufjs/float | 1.0.2 | BSD-3-Clause | Autorisée |
| @protobufjs/path | 1.1.2 | BSD-3-Clause | Autorisée |
| @protobufjs/pool | 1.1.0 | BSD-3-Clause | Autorisée |
| @protobufjs/utf8 | 1.1.2 | BSD-3-Clause | Autorisée |
| @react-native-async-storage/async-storage | 2.2.0 | MIT | Autorisée |
| @react-native/asset-utils | 0.88.1 | MIT | Autorisée |
| @react-native/babel-plugin-codegen | 0.88.1 | MIT | Autorisée |
| @react-native/codegen | 0.88.1 | MIT | Autorisée |
| @react-native/community-cli-plugin | 0.88.1 | MIT | Autorisée |
| @react-native/debugger-frontend | 0.88.1 | BSD-3-Clause | Autorisée |
| @react-native/debugger-shell | 0.88.1 | MIT | Autorisée |
| @react-native/dev-middleware | 0.88.1 | MIT | Autorisée |
| @react-native/gradle-plugin | 0.88.1 | MIT | Autorisée |
| @react-native/js-polyfills | 0.88.1 | MIT | Autorisée |
| @react-native/normalize-colors | 0.88.1 | MIT | Autorisée |
| @react-native/virtualized-lists | 0.88.1 | MIT | Autorisée |
| @react-navigation/bottom-tabs | 7.19.2 | MIT | Autorisée |
| @react-navigation/core | 7.22.1 | MIT | Autorisée |
| @react-navigation/elements | 2.9.43 | MIT | Autorisée |
| @react-navigation/native | 7.4.1 | MIT | Autorisée |
| @react-navigation/native-stack | 7.19.2 | MIT | Autorisée |
| @react-navigation/routers | 7.6.4 | MIT | Autorisée |
| @rolldown/* (binaire de plateforme) | 1.2.10 | MIT | Autorisée |
| @rolldown/pluginutils | 1.0.1 | MIT | Autorisée |
| @scarf/scarf | 1.4.0 | Apache-2.0 | Autorisée |
| @sinclair/typebox | 0.27.12 | MIT | Autorisée |
| @standard-schema/spec | 1.1.0 | MIT | Autorisée |
| @testcontainers/postgresql | 12.1.0 | MIT | Autorisée |
| @tokenizer/inflate | 0.4.1 | MIT | Autorisée |
| @tokenizer/token | 0.3.0 | MIT | Autorisée |
| @turbo/* (binaire de plateforme) | 2.11.2 | MIT | Autorisée |
| @types/body-parser | 1.19.6 | MIT | Autorisée |
| @types/chai | 5.2.3 | MIT | Autorisée |
| @types/connect | 3.4.38 | MIT | Autorisée |
| @types/cookiejar | 2.1.5 | MIT | Autorisée |
| @types/deep-eql | 4.0.2 | MIT | Autorisée |
| @types/docker-modem | 3.0.6 | MIT | Autorisée |
| @types/dockerode | 4.0.1 | MIT | Autorisée |
| @types/dom-mediacapture-record | 1.0.22 | MIT | Autorisée |
| @types/esrecurse | 4.3.1 | MIT | Autorisée |
| @types/estree | 1.0.9 | MIT | Autorisée |
| @types/express | 5.0.6 | MIT | Autorisée |
| @types/express-serve-static-core | 5.1.3 | MIT | Autorisée |
| @types/http-errors | 2.0.5 | MIT | Autorisée |
| @types/istanbul-lib-coverage | 2.0.6 | MIT | Autorisée |
| @types/istanbul-lib-report | 3.0.3 | MIT | Autorisée |
| @types/istanbul-reports | 3.0.4 | MIT | Autorisée |
| @types/json-schema | 7.0.15 | MIT | Autorisée |
| @types/methods | 1.1.4 | MIT | Autorisée |
| @types/node | 18.19.130, 24.13.6 | MIT | Autorisée |
| @types/pg | 8.23.1 | MIT | Autorisée |
| @types/qs | 6.15.1 | MIT | Autorisée |
| @types/range-parser | 1.2.7 | MIT | Autorisée |
| @types/react | 19.2.18, 19.3.0 | MIT | Autorisée |
| @types/react-dom | 19.2.3 | MIT | Autorisée |
| @types/send | 1.2.1 | MIT | Autorisée |
| @types/serve-static | 2.2.0 | MIT | Autorisée |
| @types/ssh2 | 0.5.52, 1.15.6 | MIT | Autorisée |
| @types/ssh2-streams | 0.1.13 | MIT | Autorisée |
| @types/superagent | 8.1.11 | MIT | Autorisée |
| @types/supertest | 7.2.1 | MIT | Autorisée |
| @types/yargs | 17.0.35 | MIT | Autorisée |
| @types/yargs-parser | 21.0.3 | MIT | Autorisée |
| @typescript-eslint/eslint-plugin | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/parser | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/project-service | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/scope-manager | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/tsconfig-utils | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/type-utils | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/types | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/typescript-estree | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/utils | 8.70.1 | MIT | Autorisée |
| @typescript-eslint/visitor-keys | 8.70.1 | MIT | Autorisée |
| @ungap/structured-clone | 1.4.0 | ISC | Autorisée |
| @vitest/mocker | 5.0.1 | MIT | Autorisée |
| @vitest/spy | 5.0.1 | MIT | Autorisée |
| @xmldom/xmldom | 0.8.15, 0.9.12 | MIT | Autorisée |
| 2g | 1.0.1 | MIT | Autorisée |
| abort-controller | 3.0.0 | MIT | Autorisée |
| accepts | 1.3.8, 2.0.0 | MIT | Autorisée |
| acorn | 8.18.0 | MIT | Autorisée |
| acorn-jsx | 5.3.2 | MIT | Autorisée |
| agent-base | 7.1.4 | MIT | Autorisée |
| agent-cli-detector | 0.1.7 | MIT | Autorisée |
| ajv | 6.15.0 | MIT | Autorisée |
| anser | 1.4.10 | MIT | Autorisée |
| ansi-escapes | 4.3.2 | MIT | Autorisée |
| ansi-regex | 4.1.1, 5.0.1, 6.3.0 | MIT | Autorisée |
| ansi-styles | 3.2.1, 4.3.0, 5.2.0, 6.2.3 | MIT | Autorisée |
| append-field | 1.0.0 | MIT | Autorisée |
| archiver | 7.0.1 | MIT | Autorisée |
| archiver-utils | 5.0.2 | MIT | Autorisée |
| arg | 5.0.2 | MIT | Autorisée |
| argparse | 2.0.1 | Python-2.0 | Autorisée pour ce seul paquet (exception nominative) |
| array-buffer-byte-length | 1.0.2 | MIT | Autorisée |
| array.prototype.at | 1.2.0 | MIT | Autorisée |
| array.prototype.map | 1.0.8 | MIT | Autorisée |
| arraybuffer.prototype.slice | 1.0.4 | MIT | Autorisée |
| asap | 2.0.6 | MIT | Autorisée |
| asn1 | 0.2.6 | MIT | Autorisée |
| assertion-error | 2.0.1 | MIT | Autorisée |
| async | 3.2.6 | MIT | Autorisée |
| async-function | 1.0.0 | MIT | Autorisée |
| async-lock | 1.4.1 | MIT | Autorisée |
| asynckit | 0.4.0 | MIT | Autorisée |
| atomic-sleep | 1.0.0 | MIT | Autorisée |
| available-typed-arrays | 1.0.7 | MIT | Autorisée |
| b4a | 1.9.0 | Apache-2.0 | Autorisée |
| babel-plugin-polyfill-corejs2 | 0.4.17 | MIT | Autorisée |
| babel-plugin-polyfill-corejs3 | 0.13.0 | MIT | Autorisée |
| babel-plugin-polyfill-regenerator | 0.6.8 | MIT | Autorisée |
| babel-plugin-react-compiler | 1.0.0 | MIT | Autorisée |
| babel-plugin-react-native-web | 0.21.4 | MIT | Autorisée |
| babel-plugin-syntax-hermes-parser | 0.36.1 | MIT | Autorisée |
| babel-plugin-transform-flow-enums | 0.0.2 | MIT | Autorisée |
| babel-preset-expo | 58.0.22 | MIT | Autorisée |
| badgin | 1.2.3 | MIT | Autorisée |
| balanced-match | 1.0.2, 4.0.4 | MIT | Autorisée |
| bare-events | 2.9.2 | Apache-2.0 | Autorisée |
| bare-fs | 4.8.1 | Apache-2.0 | Autorisée |
| bare-path | 3.1.2 | Apache-2.0 | Autorisée |
| bare-stream | 2.13.4 | Apache-2.0 | Autorisée |
| bare-url | 2.5.4 | Apache-2.0 | Autorisée |
| base64-js | 1.5.1 | MIT | Autorisée |
| baseline-browser-mapping | 2.11.26 | Apache-2.0 | Autorisée |
| bcrypt-pbkdf | 1.0.2 | BSD-3-Clause | Autorisée |
| big-integer | 1.6.52 | Unlicense | Autorisée (outillage de développement uniquement) |
| bl | 4.1.0 | MIT | Autorisée |
| body-parser | 2.3.0 | MIT | Autorisée |
| boolbase | 1.0.0 | ISC | Autorisée |
| bplist-creator | 0.1.0 | MIT | Autorisée |
| bplist-parser | 0.3.1, 0.3.2 | MIT | Autorisée |
| brace-expansion | 2.1.7, 5.0.12 | MIT | Autorisée |
| braces | 3.0.3 | MIT | Autorisée |
| browserslist | 4.29.1 | MIT | Autorisée |
| bser | 2.1.1 | Apache-2.0 | Autorisée |
| buffer | 5.7.1, 6.0.3 | MIT | Autorisée |
| buffer-crc32 | 1.0.0 | MIT | Autorisée |
| buffer-from | 1.1.2 | MIT | Autorisée |
| buildcheck | 0.0.7 | MIT | Autorisée |
| busboy | 1.6.0 | MIT | Autorisée |
| byline | 5.0.0 | MIT | Autorisée |
| bytes | 3.1.2 | MIT | Autorisée |
| cacheable | 2.5.0 | MIT | Autorisée |
| call-bind | 1.0.9 | MIT | Autorisée |
| call-bind-apply-helpers | 1.0.2 | MIT | Autorisée |
| call-bound | 1.0.4 | MIT | Autorisée |
| camelcase | 6.3.0 | MIT | Autorisée |
| caniuse-lite | 1.0.30001812 | CC-BY-4.0 | Autorisée (outillage de développement uniquement) |
| chai | 6.2.2 | MIT | Autorisée |
| chalk | 2.4.2, 4.1.2 | MIT | Autorisée |
| chownr | 1.1.4 | ISC | Autorisée |
| ci-info | 3.9.0 | MIT | Autorisée |
| cli-cursor | 2.1.0 | MIT | Autorisée |
| cli-spinners | 2.9.2 | MIT | Autorisée |
| cliui | 8.0.1, 9.0.1 | ISC | Autorisée |
| clone | 1.0.4 | MIT | Autorisée |
| clsx | 2.1.1 | MIT | Autorisée |
| color | 4.2.3 | MIT | Autorisée |
| color-convert | 1.9.3, 2.0.1 | MIT | Autorisée |
| color-name | 1.1.3, 1.1.4 | MIT | Autorisée |
| color-string | 1.9.1 | MIT | Autorisée |
| combined-stream | 1.0.8 | MIT | Autorisée |
| commander | 2.20.3, 7.2.0, 12.1.0 | MIT | Autorisée |
| component-emitter | 1.3.1 | MIT | Autorisée |
| compress-commons | 6.0.2 | MIT | Autorisée |
| compressible | 2.0.18 | MIT | Autorisée |
| compression | 1.8.2 | MIT | Autorisée |
| connect | 3.7.0 | MIT | Autorisée |
| content-disposition | 1.1.0 | MIT | Autorisée |
| content-type | 1.0.5, 2.1.0 | MIT | Autorisée |
| convert-source-map | 2.0.0 | MIT | Autorisée |
| cookie | 0.7.2 | MIT | Autorisée |
| cookie-signature | 1.2.2 | MIT | Autorisée |
| cookiejar | 2.1.4 | MIT | Autorisée |
| core-js-compat | 3.50.0 | MIT | Autorisée |
| core-util-is | 1.0.3 | MIT | Autorisée |
| cors | 2.8.6 | MIT | Autorisée |
| cpu-features | 0.0.10 | MIT | Autorisée |
| crc-32 | 1.2.2 | Apache-2.0 | Autorisée |
| crc32-stream | 6.0.0 | MIT | Autorisée |
| cross-spawn | 7.0.6 | MIT | Autorisée |
| css-select | 5.2.2 | BSD-2-Clause | Autorisée |
| css-tree | 1.1.3 | MIT | Autorisée |
| css-what | 6.2.2 | BSD-2-Clause | Autorisée |
| csstype | 3.2.3 | MIT | Autorisée |
| data-view-buffer | 1.0.2 | MIT | Autorisée |
| data-view-byte-length | 1.0.2 | MIT | Autorisée |
| data-view-byte-offset | 1.0.1 | MIT | Autorisée |
| debug | 2.6.9, 3.2.7, 4.3.4, 4.4.3 | MIT | Autorisée |
| deep-is | 0.1.4 | MIT | Autorisée |
| deepmerge | 4.3.1 | MIT | Autorisée |
| defaults | 1.0.4 | MIT | Autorisée |
| define-data-property | 1.1.4 | MIT | Autorisée |
| define-lazy-prop | 2.0.0 | MIT | Autorisée |
| define-properties | 1.2.1 | MIT | Autorisée |
| delayed-stream | 1.0.0 | MIT | Autorisée |
| depd | 2.0.0 | MIT | Autorisée |
| destroy | 1.2.0 | MIT | Autorisée |
| detect-libc | 2.1.2 | Apache-2.0 | Autorisée |
| dezalgo | 1.0.4 | ISC | Autorisée |
| dnssd-advertise | 1.1.6 | MIT | Autorisée |
| docker-compose | 1.5.0 | MIT | Autorisée |
| docker-modem | 5.0.7 | Apache-2.0 | Autorisée |
| dockerode | 5.0.1 | Apache-2.0 | Autorisée |
| dom-serializer | 2.0.0 | MIT | Autorisée |
| domelementtype | 2.3.0 | BSD-2-Clause | Autorisée |
| domhandler | 5.0.3 | BSD-2-Clause | Autorisée |
| domutils | 3.2.2 | BSD-2-Clause | Autorisée |
| dunder-proto | 1.0.1 | MIT | Autorisée |
| eastasianwidth | 0.2.0 | MIT | Autorisée |
| ee-first | 1.1.1 | MIT | Autorisée |
| electron-to-chromium | 1.5.439 | ISC | Autorisée |
| emoji-regex | 8.0.0, 9.2.2, 10.6.0 | MIT | Autorisée |
| encodeurl | 1.0.2, 2.0.0 | MIT | Autorisée |
| end-of-stream | 1.4.5 | MIT | Autorisée |
| entities | 4.5.0 | BSD-2-Clause | Autorisée |
| error-stack-parser | 2.1.4 | MIT | Autorisée |
| es-abstract | 1.24.2 | MIT | Autorisée |
| es-abstract-get | 1.0.0 | MIT | Autorisée |
| es-array-method-boxes-properly | 1.0.0 | MIT | Autorisée |
| es-define-property | 1.0.1 | MIT | Autorisée |
| es-errors | 1.3.0 | MIT | Autorisée |
| es-get-iterator | 1.1.3 | MIT | Autorisée |
| es-module-lexer | 2.3.2 | MIT | Autorisée |
| es-object-atoms | 1.1.2 | MIT | Autorisée |
| es-set-tostringtag | 2.1.0 | MIT | Autorisée |
| es-shim-unscopables | 1.1.0 | MIT | Autorisée |
| es-to-primitive | 1.3.4 | MIT | Autorisée |
| es-toolkit | 1.52.0 | MIT | Autorisée |
| escalade | 3.2.0 | MIT | Autorisée |
| escape-html | 1.0.3 | MIT | Autorisée |
| escape-string-regexp | 1.0.5, 4.0.0 | MIT | Autorisée |
| eslint | 10.11.0 | MIT | Autorisée |
| eslint-scope | 9.1.2 | BSD-2-Clause | Autorisée |
| eslint-visitor-keys | 3.4.3, 5.0.1 | Apache-2.0 | Autorisée |
| espree | 11.2.0 | BSD-2-Clause | Autorisée |
| esquery | 1.7.0 | BSD-3-Clause | Autorisée |
| esrecurse | 4.3.0 | BSD-2-Clause | Autorisée |
| estraverse | 5.3.0 | BSD-2-Clause | Autorisée |
| estree-walker | 3.0.3 | MIT | Autorisée |
| esutils | 2.0.3 | BSD-2-Clause | Autorisée |
| etag | 1.8.1 | MIT | Autorisée |
| event-target-shim | 5.0.1 | MIT | Autorisée |
| events | 3.3.0 | MIT | Autorisée |
| events-universal | 1.0.1 | Apache-2.0 | Autorisée |
| expect-type | 1.4.0 | Apache-2.0 | Autorisée |
| expo | 58.0.21 | MIT | Autorisée |
| expo-application | 58.1.2 | MIT | Autorisée |
| expo-asset | 58.0.19 | MIT | Autorisée |
| expo-constants | 58.0.14 | MIT | Autorisée |
| expo-document-picker | 58.0.4 | MIT | Autorisée |
| expo-file-system | 58.0.13 | MIT | Autorisée |
| expo-font | 58.0.11 | MIT | Autorisée |
| expo-haptics | 58.0.7 | MIT | Autorisée |
| expo-image-loader | 58.0.3 | MIT | Autorisée |
| expo-image-picker | 58.0.10 | MIT | Autorisée |
| expo-keep-awake | 58.0.3 | MIT | Autorisée |
| expo-modules-autolinking | 58.0.16 | MIT | Autorisée |
| expo-modules-cli | 0.4.0 | MIT | Autorisée |
| expo-modules-core | 58.0.28 | MIT | Autorisée |
| expo-modules-jsi | 58.0.21 | MIT | Autorisée |
| expo-modules-macros | 0.27.1 | MIT | Autorisée |
| expo-notifications | 58.1.7 | MIT | Autorisée |
| expo-secure-store | 58.0.2 | MIT | Autorisée |
| expo-server | 58.0.6 | MIT | Autorisée |
| expo-sharing | 58.0.21 | MIT | Autorisée |
| expo-video | 58.0.13 | MIT | Autorisée |
| expo-video-thumbnails | 58.0.2 | MIT | Autorisée |
| exponential-backoff | 3.1.3 | Apache-2.0 | Autorisée |
| express | 5.2.1 | MIT | Autorisée |
| fast-deep-equal | 3.1.3 | MIT | Autorisée |
| fast-fifo | 1.3.2 | MIT | Autorisée |
| fast-json-stable-stringify | 2.1.0 | MIT | Autorisée |
| fast-levenshtein | 2.0.6 | MIT | Autorisée |
| fast-safe-stringify | 2.1.1 | MIT | Autorisée |
| fb-dotslash | 0.5.8 | (MIT OR Apache-2.0) | Autorisée |
| fb-watchman | 2.0.2 | Apache-2.0 | Autorisée |
| fdir | 6.5.0 | MIT | Autorisée |
| fetch-nodeshim | 0.4.10 | MIT | Autorisée |
| file-entry-cache | 11.1.5 | MIT | Autorisée |
| file-type | 22.1.1 | MIT | Autorisée |
| fill-range | 7.1.1 | MIT | Autorisée |
| finalhandler | 1.1.2, 2.1.1 | MIT | Autorisée |
| find-up | 5.0.0 | MIT | Autorisée |
| flat-cache | 6.1.23 | MIT | Autorisée |
| flatted | 3.4.4 | ISC | Autorisée |
| flow-enums-runtime | 0.0.6 | MIT | Autorisée |
| flow-estree | 0.327.0, 0.331.0, 0.336.0 | MIT | Autorisée |
| flow-parser | 0.327.0, 0.331.0, 0.336.0 | MIT | Autorisée |
| for-each | 0.3.5 | MIT | Autorisée |
| foreground-child | 3.3.1 | ISC | Autorisée |
| form-data | 4.0.6 | MIT | Autorisée |
| formidable | 3.5.4 | MIT | Autorisée |
| forwarded | 0.2.0 | MIT | Autorisée |
| fresh | 0.5.2, 2.0.0 | MIT | Autorisée |
| fs-constants | 1.0.0 | MIT | Autorisée |
| function-bind | 1.1.2 | MIT | Autorisée |
| function.prototype.name | 1.2.0 | MIT | Autorisée |
| functions-have-names | 1.2.3 | MIT | Autorisée |
| generator-function | 2.0.1 | MIT | Autorisée |
| gensync | 1.0.0-beta.2 | MIT | Autorisée |
| get-caller-file | 2.0.5 | ISC | Autorisée |
| get-east-asian-width | 1.7.0 | MIT | Autorisée |
| get-intrinsic | 1.3.0 | MIT | Autorisée |
| get-port | 5.1.1 | MIT | Autorisée |
| get-proto | 1.0.1 | MIT | Autorisée |
| get-symbol-description | 1.1.0 | MIT | Autorisée |
| getenv | 2.0.0 | MIT | Autorisée |
| glob | 10.5.0 | ISC | Autorisée |
| glob | 13.0.6 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| glob-parent | 6.0.2 | ISC | Autorisée |
| globals | 17.12.0 | MIT | Autorisée |
| globalthis | 1.0.4 | MIT | Autorisée |
| gopd | 1.2.0 | MIT | Autorisée |
| graceful-fs | 4.2.11 | ISC | Autorisée |
| has-bigints | 1.1.0 | MIT | Autorisée |
| has-flag | 3.0.0, 4.0.0 | MIT | Autorisée |
| has-property-descriptors | 1.0.2 | MIT | Autorisée |
| has-proto | 1.2.0 | MIT | Autorisée |
| has-symbols | 1.1.0 | MIT | Autorisée |
| has-tostringtag | 1.0.2 | MIT | Autorisée |
| hashery | 1.5.1 | MIT | Autorisée |
| hasown | 2.0.4 | MIT | Autorisée |
| helmet | 8.3.0 | MIT | Autorisée |
| hermes-compiler | 260318099.0.5 | MIT | Autorisée |
| hermes-estree | 0.36.1 | MIT | Autorisée |
| hermes-parser | 0.36.1 | MIT | Autorisée |
| hookified | 1.15.1, 2.2.0 | MIT | Autorisée |
| hosted-git-info | 7.0.2 | ISC | Autorisée |
| html-parse-stringify | 4.0.1 | MIT | Autorisée |
| http-errors | 2.0.1 | MIT | Autorisée |
| https-proxy-agent | 7.0.6 | MIT | Autorisée |
| i18next | 26.4.2 | MIT | Autorisée |
| iconv-lite | 0.7.3 | MIT | Autorisée |
| ieee754 | 1.2.1 | BSD-3-Clause | Autorisée |
| ignore | 5.3.2, 7.0.9 | MIT | Autorisée |
| imurmurhash | 0.1.4 | MIT | Autorisée |
| inherits | 2.0.4 | ISC | Autorisée |
| internal-slot | 1.1.0 | MIT | Autorisée |
| invariant | 2.2.4 | MIT | Autorisée |
| ipaddr.js | 1.9.1 | MIT | Autorisée |
| is-arguments | 1.2.0 | MIT | Autorisée |
| is-array-buffer | 3.0.5 | MIT | Autorisée |
| is-arrayish | 0.3.4 | MIT | Autorisée |
| is-async-function | 2.1.1 | MIT | Autorisée |
| is-bigint | 1.1.0 | MIT | Autorisée |
| is-boolean-object | 1.2.2 | MIT | Autorisée |
| is-callable | 1.2.7 | MIT | Autorisée |
| is-core-module | 2.17.0 | MIT | Autorisée |
| is-data-view | 1.0.2 | MIT | Autorisée |
| is-date-object | 1.1.0 | MIT | Autorisée |
| is-docker | 2.2.1 | MIT | Autorisée |
| is-document.all | 1.0.0 | MIT | Autorisée |
| is-extglob | 2.1.1 | MIT | Autorisée |
| is-finalizationregistry | 1.1.1 | MIT | Autorisée |
| is-fullwidth-code-point | 3.0.0 | MIT | Autorisée |
| is-generator-function | 1.1.2 | MIT | Autorisée |
| is-glob | 4.0.3 | MIT | Autorisée |
| is-map | 2.0.3 | MIT | Autorisée |
| is-negative-zero | 2.0.3 | MIT | Autorisée |
| is-number | 7.0.0 | MIT | Autorisée |
| is-number-object | 1.1.1 | MIT | Autorisée |
| is-plain-obj | 2.1.0 | MIT | Autorisée |
| is-promise | 4.0.0 | MIT | Autorisée |
| is-regex | 1.2.1 | MIT | Autorisée |
| is-set | 2.0.3 | MIT | Autorisée |
| is-shared-array-buffer | 1.0.4 | MIT | Autorisée |
| is-stream | 2.0.1 | MIT | Autorisée |
| is-string | 1.1.1 | MIT | Autorisée |
| is-symbol | 1.1.1 | MIT | Autorisée |
| is-typed-array | 1.1.15 | MIT | Autorisée |
| is-weakmap | 2.0.2 | MIT | Autorisée |
| is-weakref | 1.1.1 | MIT | Autorisée |
| is-weakset | 2.0.4 | MIT | Autorisée |
| is-wsl | 2.2.0 | MIT | Autorisée |
| isarray | 1.0.0, 2.0.5 | MIT | Autorisée |
| isexe | 2.0.0 | ISC | Autorisée |
| iterare | 1.2.1 | ISC | Autorisée |
| iterate-iterator | 1.0.2 | MIT | Autorisée |
| iterate-value | 1.0.2 | MIT | Autorisée |
| jackspeak | 3.4.3 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| jest-get-type | 29.6.3 | MIT | Autorisée |
| jest-util | 29.7.0 | MIT | Autorisée |
| jest-validate | 29.7.0 | MIT | Autorisée |
| jest-worker | 29.7.0 | MIT | Autorisée |
| jimp-compact | 0.16.1 | MIT | Autorisée |
| jiti | 2.7.0 | MIT | Autorisée |
| jose | 6.2.12 | MIT | Autorisée |
| js-tokens | 4.0.0 | MIT | Autorisée |
| js-yaml | 4.3.2, 5.4.2 | MIT | Autorisée |
| jsc-safe-url | 0.2.4 | 0BSD | Autorisée |
| jsesc | 3.1.0 | MIT | Autorisée |
| json-schema-traverse | 0.4.1 | MIT | Autorisée |
| json-stable-stringify-without-jsonify | 1.0.1 | MIT | Autorisée |
| json5 | 2.2.3 | MIT | Autorisée |
| keyv | 5.6.0 | MIT | Autorisée |
| kleur | 3.0.3 | MIT | Autorisée |
| lan-network | 0.2.1 | MIT | Autorisée |
| lazystream | 1.0.1 | MIT | Autorisée |
| leven | 3.1.0 | MIT | Autorisée |
| levn | 0.4.1 | MIT | Autorisée |
| lightningcss | 1.33.0 | MPL-2.0 | Autorisée (outillage de développement uniquement) |
| lightningcss-* (binaire de plateforme) | 1.33.0 | MPL-2.0 | Autorisée (outillage de développement uniquement) |
| livekit-client | 2.22.4 | Apache-2.0 | Autorisée |
| load-esm | 1.0.3 | MIT | Autorisée |
| locate-path | 6.0.0 | MIT | Autorisée |
| lodash | 4.18.1 | MIT | Autorisée |
| lodash.camelcase | 4.3.0 | MIT | Autorisée |
| lodash.debounce | 4.0.8 | MIT | Autorisée |
| lodash.throttle | 4.1.1 | MIT | Autorisée |
| log-symbols | 2.2.0 | MIT | Autorisée |
| loglevel | 1.9.1, 1.9.2 | MIT | Autorisée |
| long | 5.3.2 | Apache-2.0 | Autorisée |
| loose-envify | 1.4.0 | MIT | Autorisée |
| lru-cache | 11.5.3 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| lru-cache | 5.1.1, 10.4.3 | ISC | Autorisée |
| machina | 7.0.1 | MIT | Autorisée |
| magic-string | 1.4.2 | MIT | Autorisée |
| makeerror | 1.0.12 | BSD-3-Clause | Autorisée |
| math-intrinsics | 1.1.0 | MIT | Autorisée |
| mdn-data | 2.0.14 | CC0-1.0 | Autorisée pour ce seul paquet (exception nominative) |
| media-typer | 0.3.0, 1.1.1 | MIT | Autorisée |
| memoize-one | 5.2.1 | MIT | Autorisée |
| merge-descriptors | 2.0.0 | MIT | Autorisée |
| merge-options | 3.0.4 | MIT | Autorisée |
| merge-stream | 2.0.0 | MIT | Autorisée |
| methods | 1.1.2 | MIT | Autorisée |
| metro | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-babel-transformer | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-cache | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-cache-key | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-config | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-core | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-file-map | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-minify-terser | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-resolver | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-runtime | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-source-map | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-symbolicate | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-transform-plugins | 0.87.1, 0.87.2 | MIT | Autorisée |
| metro-transform-worker | 0.87.1, 0.87.2 | MIT | Autorisée |
| micromatch | 4.0.8 | MIT | Autorisée |
| mime | 1.6.0, 2.6.0 | MIT | Autorisée |
| mime-db | 1.52.0, 1.54.0 | MIT | Autorisée |
| mime-types | 2.1.35, 3.0.2 | MIT | Autorisée |
| mimic-fn | 1.2.0 | MIT | Autorisée |
| minimatch | 10.2.6 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| minimatch | 5.1.9, 9.0.9 | ISC | Autorisée |
| minipass | 7.1.3 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| mkdirp | 3.0.1 | MIT | Autorisée |
| mkdirp-classic | 0.5.3 | MIT | Autorisée |
| ms | 2.0.0, 2.1.2, 2.1.3 | MIT | Autorisée |
| multer | 2.4.0 | MIT | Autorisée |
| multitars | 1.0.2 | MIT | Autorisée |
| nan | 2.29.0 | MIT | Autorisée |
| nanoid | 3.3.19 | MIT | Autorisée |
| natural-compare | 1.4.0 | MIT | Autorisée |
| negotiator | 0.6.3, 0.6.4, 1.1.0 | MIT | Autorisée |
| nestjs-pino | 5.2.0 | MIT | Autorisée |
| node-forge | 1.4.0 | (BSD-3-Clause OR GPL-2.0) | Autorisée |
| node-int64 | 0.4.0 | MIT | Autorisée |
| node-pg-migrate | 9.0.0 | MIT | Autorisée |
| node-releases | 2.0.57 | MIT | Autorisée |
| nodemailer | 10.0.16 | MIT-0 | Autorisée pour ce seul paquet (exception nominative) |
| normalize-path | 3.0.0 | MIT | Autorisée |
| noxcturnal | 0.1.11 | MIT | Autorisée |
| npm-package-arg | 11.0.3 | ISC | Autorisée |
| nth-check | 2.1.1 | BSD-2-Clause | Autorisée |
| nullthrows | 1.1.1 | MIT | Autorisée |
| ob1 | 0.87.1, 0.87.2 | MIT | Autorisée |
| object-assign | 4.1.1 | MIT | Autorisée |
| object-inspect | 1.13.4 | MIT | Autorisée |
| object-keys | 1.1.1 | MIT | Autorisée |
| object.assign | 4.1.7 | MIT | Autorisée |
| obug | 2.2.1 | MIT | Autorisée |
| on-exit-leak-free | 2.1.2 | MIT | Autorisée |
| on-finished | 2.3.0, 2.4.1 | MIT | Autorisée |
| on-headers | 1.1.0 | MIT | Autorisée |
| once | 1.4.0 | ISC | Autorisée |
| onetime | 2.0.1 | MIT | Autorisée |
| open | 8.4.2 | MIT | Autorisée |
| optionator | 0.9.4 | MIT | Autorisée |
| ora | 3.4.0 | MIT | Autorisée |
| own-keys | 1.0.2 | MIT | Autorisée |
| p-limit | 3.1.0 | MIT | Autorisée |
| p-locate | 5.0.0 | MIT | Autorisée |
| package-json-from-dist | 1.0.1 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| parse-png | 2.1.0 | MIT | Autorisée |
| parseurl | 1.3.3 | MIT | Autorisée |
| path-exists | 4.0.0 | MIT | Autorisée |
| path-key | 3.1.1 | MIT | Autorisée |
| path-parse | 1.0.7 | MIT | Autorisée |
| path-scurry | 1.11.1, 2.0.2 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| path-to-regexp | 8.4.2 | MIT | Autorisée |
| pg | 8.23.0 | MIT | Autorisée |
| pg-cloudflare | 1.4.0 | MIT | Autorisée |
| pg-connection-string | 2.14.0 | MIT | Autorisée |
| pg-int8 | 1.0.1 | ISC | Autorisée |
| pg-pool | 3.14.0 | MIT | Autorisée |
| pg-protocol | 1.16.0 | MIT | Autorisée |
| pg-types | 2.2.0 | MIT | Autorisée |
| pgpass | 1.0.5 | MIT | Autorisée |
| picocolors | 1.1.1 | ISC | Autorisée |
| picomatch | 2.3.2, 4.0.7 | MIT | Autorisée |
| pino | 10.3.1 | MIT | Autorisée |
| pino-abstract-transport | 3.0.0 | MIT | Autorisée |
| pino-http | 11.0.0 | MIT | Autorisée |
| pino-std-serializers | 7.1.0 | MIT | Autorisée |
| playwright-core | 1.58.2 | Apache-2.0 | Autorisée |
| plist | 3.1.1 | MIT | Autorisée |
| pngjs | 3.4.0 | MIT | Autorisée |
| possible-typed-array-names | 1.1.0 | MIT | Autorisée |
| postcss | 8.5.28 | MIT | Autorisée |
| postgres-array | 2.0.0 | MIT | Autorisée |
| postgres-bytea | 1.0.1 | MIT | Autorisée |
| postgres-date | 1.0.7 | MIT | Autorisée |
| postgres-interval | 1.2.0 | MIT | Autorisée |
| prelude-ls | 1.2.1 | MIT | Autorisée |
| prettier | 3.9.8 | MIT | Autorisée |
| pretty-format | 29.7.0 | MIT | Autorisée |
| proc-log | 4.2.0 | ISC | Autorisée |
| process | 0.11.10 | MIT | Autorisée |
| process-nextick-args | 2.0.1 | MIT | Autorisée |
| process-warning | 5.1.0 | MIT | Autorisée |
| progress | 2.0.3 | MIT | Autorisée |
| promise | 8.3.0 | MIT | Autorisée |
| promise.allsettled | 1.0.7 | MIT | Autorisée |
| prompts | 2.4.2 | MIT | Autorisée |
| proper-lockfile | 4.1.2 | MIT | Autorisée |
| properties-reader | 3.0.1 | MIT | Autorisée |
| protobufjs | 7.6.6 | BSD-3-Clause | Autorisée |
| proxy-addr | 2.0.8 | MIT | Autorisée |
| pump | 3.0.4 | MIT | Autorisée |
| punycode | 2.3.1 | MIT | Autorisée |
| qified | 0.10.1 | MIT | Autorisée |
| qs | 6.16.0 | BSD-3-Clause | Autorisée |
| quick-format-unescaped | 4.0.4 | MIT | Autorisée |
| range-parser | 1.2.1, 1.3.0 | MIT | Autorisée |
| raw-body | 3.0.2 | MIT | Autorisée |
| react | 19.2.3, 19.3.0 | MIT | Autorisée |
| react-devtools-core | 6.1.5 | MIT | Autorisée |
| react-dom | 19.2.3 | MIT | Autorisée |
| react-freeze | 1.0.4 | MIT | Autorisée |
| react-i18next | 17.0.15 | MIT | Autorisée |
| react-is | 18.3.1, 19.3.0 | MIT | Autorisée |
| react-native | 0.88.1 | MIT | Autorisée |
| react-native-safe-area-context | 5.10.1 | MIT | Autorisée |
| react-native-screens | 4.30.1 | MIT | Autorisée |
| react-native-svg | 15.16.0 | MIT | Autorisée |
| react-native-url-polyfill | 3.0.0 | MIT | Autorisée |
| react-refresh | 0.14.2 | MIT | Autorisée |
| readable-stream | 2.3.8, 3.6.2, 4.7.0 | MIT | Autorisée |
| readdir-glob | 1.1.3 | Apache-2.0 | Autorisée |
| real-require | 0.2.0, 1.0.0 | MIT | Autorisée |
| reflect-metadata | 0.2.2 | Apache-2.0 | Autorisée |
| reflect.getprototypeof | 1.0.10 | MIT | Autorisée |
| regenerate | 1.4.2 | MIT | Autorisée |
| regenerate-unicode-properties | 10.2.2 | MIT | Autorisée |
| regenerator-runtime | 0.13.11 | MIT | Autorisée |
| regexp.prototype.flags | 1.5.4 | MIT | Autorisée |
| regexpu-core | 6.4.0 | MIT | Autorisée |
| regjsgen | 0.8.0 | MIT | Autorisée |
| regjsparser | 0.13.3 | BSD-2-Clause | Autorisée |
| require-directory | 2.1.1 | MIT | Autorisée |
| resolve | 1.22.12 | MIT | Autorisée |
| resolve-from | 5.0.0 | MIT | Autorisée |
| resolve-workspace-root | 2.0.1 | MIT | Autorisée |
| restore-cursor | 2.0.0 | MIT | Autorisée |
| retry | 0.12.0 | MIT | Autorisée |
| rolldown | 1.2.10 | MIT | Autorisée |
| router | 2.2.0 | MIT | Autorisée |
| rxjs | 7.8.2 | Apache-2.0 | Autorisée |
| safe-array-concat | 1.1.4 | MIT | Autorisée |
| safe-buffer | 5.1.2, 5.2.1 | MIT | Autorisée |
| safe-push-apply | 1.0.0 | MIT | Autorisée |
| safe-regex-test | 1.1.0 | MIT | Autorisée |
| safe-stable-stringify | 2.5.0 | MIT | Autorisée |
| safer-buffer | 2.1.2 | MIT | Autorisée |
| sandbox-cli-detector | 0.2.0 | MIT | Autorisée |
| sax | 1.6.1 | BlueOak-1.0.0 | Autorisée (outillage de développement uniquement) |
| scheduler | 0.27.0, 0.28.0 | MIT | Autorisée |
| sdp | 3.2.2 | MIT | Autorisée |
| sdp-transform | 2.15.0 | MIT | Autorisée |
| semver | 6.3.1, 7.8.5 | ISC | Autorisée |
| send | 0.19.2, 1.2.1 | MIT | Autorisée |
| serialize-error | 2.1.0 | MIT | Autorisée |
| serve-static | 1.16.3, 2.2.1 | MIT | Autorisée |
| set-function-length | 1.2.2 | MIT | Autorisée |
| set-function-name | 2.0.2 | MIT | Autorisée |
| set-proto | 1.0.0 | MIT | Autorisée |
| setprototypeof | 1.2.0 | ISC | Autorisée |
| sf-symbols-typescript | 2.2.0 | MIT | Autorisée |
| shebang-command | 2.0.0 | MIT | Autorisée |
| shebang-regex | 3.0.0 | MIT | Autorisée |
| shell-quote | 1.10.0 | MIT | Autorisée |
| side-channel | 1.1.1 | MIT | Autorisée |
| side-channel-list | 1.0.1 | MIT | Autorisée |
| side-channel-map | 1.0.1 | MIT | Autorisée |
| side-channel-weakmap | 1.0.2 | MIT | Autorisée |
| siginfo | 2.0.0 | ISC | Autorisée |
| signal-exit | 3.0.7, 4.1.0 | ISC | Autorisée |
| simple-plist | 1.3.1 | MIT | Autorisée |
| simple-swizzle | 0.2.4 | MIT | Autorisée |
| sisteransi | 1.0.5 | MIT | Autorisée |
| slugify | 1.6.9 | MIT | Autorisée |
| sonic-boom | 4.2.1 | MIT | Autorisée |
| source-map | 0.5.7, 0.6.1 | BSD-3-Clause | Autorisée |
| source-map-js | 1.2.1 | BSD-3-Clause | Autorisée |
| source-map-support | 0.5.21 | MIT | Autorisée |
| split-ca | 1.0.1 | ISC | Autorisée |
| split2 | 4.2.0 | ISC | Autorisée |
| ssh-remote-port-forward | 1.0.4 | MIT | Autorisée |
| ssh2 | 1.17.0 | MIT | Autorisée |
| stackback | 0.0.2 | MIT | Autorisée |
| stackframe | 1.3.4 | MIT | Autorisée |
| stacktrace-parser | 0.1.11 | MIT | Autorisée |
| standard-navigation | 0.0.8 | MIT | Autorisée |
| statuses | 1.5.0, 2.0.2 | MIT | Autorisée |
| std-env | 4.2.0 | MIT | Autorisée |
| stop-iteration-iterator | 1.1.0 | MIT | Autorisée |
| stream-buffers | 2.2.0 | Unlicense | Autorisée (outillage de développement uniquement) |
| streamsearch | 1.1.0 | MIT | Autorisée |
| streamx | 2.28.1 | MIT | Autorisée |
| string_decoder | 1.1.1, 1.3.0 | MIT | Autorisée |
| string-width | 4.2.3, 5.1.2, 7.2.0 | MIT | Autorisée |
| string.prototype.trim | 1.2.11 | MIT | Autorisée |
| string.prototype.trimend | 1.0.10 | MIT | Autorisée |
| string.prototype.trimstart | 1.0.8 | MIT | Autorisée |
| strip-ansi | 5.2.0, 6.0.1, 7.2.0 | MIT | Autorisée |
| strtok3 | 10.3.5 | MIT | Autorisée |
| structured-headers | 0.4.1 | MIT | Autorisée |
| superagent | 10.4.1 | MIT | Autorisée |
| supertest | 7.3.0 | MIT | Autorisée |
| supports-color | 5.5.0, 7.2.0, 8.1.1, 10.2.2 | MIT | Autorisée |
| supports-hyperlinks | 2.3.0 | MIT | Autorisée |
| supports-preserve-symlinks-flag | 1.0.0 | MIT | Autorisée |
| swagger-ui-dist | 5.33.0 | Apache-2.0 | Autorisée |
| tar-fs | 2.1.5, 3.1.3 | MIT | Autorisée |
| tar-stream | 2.2.0, 3.2.1 | MIT | Autorisée |
| teex | 1.0.1 | MIT | Autorisée |
| terminal-link | 2.1.1 | MIT | Autorisée |
| terser | 5.51.2 | BSD-2-Clause | Autorisée |
| testcontainers | 12.1.0 | MIT | Autorisée |
| text-decoder | 1.2.7 | Apache-2.0 | Autorisée |
| thread-stream | 4.2.0 | MIT | Autorisée |
| throat | 5.0.0 | MIT | Autorisée |
| tinybench | 6.1.4 | MIT | Autorisée |
| tinyexec | 1.3.0 | MIT | Autorisée |
| tinyglobby | 0.2.17 | MIT | Autorisée |
| tmp | 0.2.7 | MIT | Autorisée |
| tmpl | 1.0.5 | BSD-3-Clause | Autorisée |
| to-regex-range | 5.0.1 | MIT | Autorisée |
| toidentifier | 1.0.1 | MIT | Autorisée |
| token-types | 6.1.2 | MIT | Autorisée |
| toqr | 0.1.1 | MIT | Autorisée |
| ts-api-utils | 2.5.0 | MIT | Autorisée |
| tslib | 2.8.1 | 0BSD | Autorisée |
| turbo | 2.11.2 | MIT | Autorisée |
| tweetnacl | 0.14.5 | Unlicense | Autorisée (outillage de développement uniquement) |
| type-check | 0.4.0 | MIT | Autorisée |
| type-fest | 0.7.1, 0.21.3 | (MIT OR CC0-1.0) | Autorisée |
| type-is | 1.6.18, 2.1.0 | MIT | Autorisée |
| typed-array-buffer | 1.0.3 | MIT | Autorisée |
| typed-array-byte-length | 1.0.3 | MIT | Autorisée |
| typed-array-byte-offset | 1.0.5 | MIT | Autorisée |
| typed-array-length | 1.0.8 | MIT | Autorisée |
| typed-emitter | 2.1.0 | MIT | Autorisée |
| typescript | 6.0.3 | Apache-2.0 | Autorisée |
| typescript-eslint | 8.70.1 | MIT | Autorisée |
| uid | 2.0.2 | MIT | Autorisée |
| uint8array-extras | 1.5.0 | MIT | Autorisée |
| unbox-primitive | 1.1.0 | MIT | Autorisée |
| undici | 8.11.2 | MIT | Autorisée |
| undici-types | 5.26.5, 7.18.2 | MIT | Autorisée |
| unicode-canonical-property-names-ecmascript | 2.0.1 | MIT | Autorisée |
| unicode-match-property-ecmascript | 2.0.0 | MIT | Autorisée |
| unicode-match-property-value-ecmascript | 2.2.1 | MIT | Autorisée |
| unicode-property-aliases-ecmascript | 2.2.0 | MIT | Autorisée |
| unpipe | 1.0.0 | MIT | Autorisée |
| update-browserslist-db | 1.3.3 | MIT | Autorisée |
| uri-js | 4.4.1 | BSD-2-Clause | Autorisée |
| use-latest-callback | 0.2.6 | MIT | Autorisée |
| use-sync-external-store | 1.7.0 | MIT | Autorisée |
| usehooks-ts | 3.1.1 | MIT | Autorisée |
| util-deprecate | 1.0.2 | MIT | Autorisée |
| utils-merge | 1.0.1 | MIT | Autorisée |
| validate-npm-package-name | 5.0.1 | ISC | Autorisée |
| vary | 1.1.2 | MIT | Autorisée |
| vite | 8.3.1 | MIT | Autorisée |
| vitest | 5.0.1 | MIT | Autorisée |
| vlq | 1.0.1 | MIT | Autorisée |
| walker | 1.0.8 | Apache-2.0 | Autorisée |
| warn-once | 0.1.1 | MIT | Autorisée |
| wcwidth | 1.0.1 | MIT | Autorisée |
| web-streams-polyfill | 4.3.0 | MIT | Autorisée |
| webidl-conversions | 5.0.0 | BSD-2-Clause | Autorisée |
| webrtc-adapter | 9.0.6 | BSD-3-Clause | Autorisée |
| well-known-symbols | 4.1.0 | MIT | Autorisée |
| whatwg-fetch | 3.6.20 | MIT | Autorisée |
| whatwg-url-minimum | 0.2.0 | MIT | Autorisée |
| whatwg-url-without-unicode | 8.0.0-3 | MIT | Autorisée |
| which | 2.0.2 | ISC | Autorisée |
| which-boxed-primitive | 1.1.1 | MIT | Autorisée |
| which-builtin-type | 1.2.1 | MIT | Autorisée |
| which-collection | 1.0.2 | MIT | Autorisée |
| which-typed-array | 1.1.24 | MIT | Autorisée |
| why-is-node-running | 2.3.0 | MIT | Autorisée |
| word-wrap | 1.2.5 | MIT | Autorisée |
| wrap-ansi | 7.0.0, 8.1.0, 9.0.2 | MIT | Autorisée |
| wrappy | 1.0.2 | ISC | Autorisée |
| ws | 7.5.13, 8.22.0 | MIT | Autorisée |
| xcode | 4.0.0 | Apache-2.0 | Autorisée |
| xml2js | 0.6.0 | MIT | Autorisée |
| xmlbuilder | 11.0.1, 15.1.1 | MIT | Autorisée |
| xtend | 4.0.2 | MIT | Autorisée |
| y18n | 5.0.8 | ISC | Autorisée |
| yallist | 3.1.1 | ISC | Autorisée |
| yaml | 2.9.1 | ISC | Autorisée |
| yargs | 17.7.3, 18.0.0 | MIT | Autorisée |
| yargs-parser | 21.1.1, 22.0.0 | ISC | Autorisée |
| yocto-queue | 0.1.0 | MIT | Autorisée |
| zip-stream | 6.0.1 | MIT | Autorisée |
| zod | 3.25.76, 4.6.5 | MIT | Autorisée |

## Outils hors npm

| Outil | Version | Licence | Usage |
|---|---|---|---|
| FFmpeg (build BtbN « lgpl ») | n8.1.3-18-g46d899d7a0 (tag autobuild-2026-10-19-13-06, archive ffmpeg-n8.1.3-18-g46d899d7a0-linux64-lgpl-8.1.tar.xz, SHA-256 92c4e998938ad72f8ec6b1b7e290efa0fef1d48261fb87ac43e942e6a6096bf0 ; copie durable identique : github.com/Choof-CV/ffmpeg-build, version ffmpeg-n8.1.3-18-g46d899d7a0, avec les sources, D-072) | LGPL-3.0-or-later (configuration --enable-version3, sans GPL ni nonfree ; H.264 par OpenH264, BSD-2-Clause) ; bibliothèques incluses dans le build : LICENCE À VÉRIFIER une à une ; brevets H.264 : À VÉRIFIER | Traitement vidéo de l'API (compression, miniature, streaming HLS 360p/540p/720p), programme séparé désigné par VIDEO_FFMPEG_PATH ; décision D-063 |
| actions/checkout | v7.0.1 (3d3c42e5aac5ba805825da76410c181273ba90b1) | MIT | CI GitHub Actions |
| actions/setup-node | v7.0.0 (820762786026740c76f36085b0efc47a31fe5020) | MIT | CI GitHub Actions |
| gitleaks | 8.30.1 | MIT | Détection de secrets (CI et postes de développement), décision D-037 |
| pnpm | 11.27.1 | MIT | Gestionnaire de paquets (via Corepack), décision D-001 |
| Corepack | fourni avec Node.js 24.12.0 | MIT | Activation de la version de pnpm fixée par packageManager |
| Node.js | 24.12.0 | LICENCE À VÉRIFIER (licence composite : code Node.js et composants tiers ; GitHub indique NOASSERTION) | Environnement d'exécution (postes et CI) |
| Image Docker postgres (docker.io/library/postgres) | 18.6-trixie (linux/amd64 sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04) | PostgreSQL (logiciel PostgreSQL, D-040) ; Dockerfiles docker-library/postgres : MIT ; couches Debian 13 « trixie » et autres composants de l'image : LICENCE À VÉRIFIER | PostgreSQL local de développement (LOT 02, D-006) ; base de l'image des sauvegardes du serveur (pg_dump, pg_restore, serveur jetable de l'exercice de restauration, D-073) ; registre Docker Hub, programme Docker Official Images (D-044) ; image épinglée par empreinte (D-043) ; logiciel autorisé |
| Image Docker chrislusf/seaweedfs (docker.io/chrislusf/seaweedfs) | 4.47 (linux/amd64 sha256:f83509b0721dfd8e2e07faf76c0a899f67a8a889c89abe2fa0a5227ba1320362) | Apache-2.0 (logiciel SeaweedFS) ; couches Alpine Linux 3.24.1 et autres composants de l'image : LICENCE À VÉRIFIER | Stockage S3 local de développement (LOT 02, D-041) ; registre Docker Hub, image publiée par le projet github.com/seaweedfs/seaweedfs (D-044) ; image épinglée par empreinte (D-043) ; logiciel autorisé |
| Image Docker axllent/mailpit (docker.io/axllent/mailpit) | v1.31.2 (linux/amd64 sha256:45e5823c8e8f4b948f62e7fac4558490b36992e25f4a8e9e8a8647eecba35624) | MIT (logiciel Mailpit) ; couches Alpine Linux 3.24.2 et dépendances Go incluses dans l'image : LICENCE À VÉRIFIER | E-mail local de développement (LOT 02, D-042) ; registre Docker Hub, image publiée par le projet github.com/axllent/mailpit, attestation SLSA (D-044) ; image épinglée par empreinte (D-043) ; logiciel autorisé |
| Image Docker caddy (docker.io/library/caddy) | 2.11.7-alpine (linux/amd64 sha256:173b26306d711395accaeba8b67afcaad2a085ccb1e6bf26010bfe8c095a5229) | Apache-2.0 (logiciel Caddy) ; Dockerfiles docker-library : MIT ; couches Alpine Linux 3.23.6 et dépendances Go incluses dans l'image : LICENCE À VÉRIFIER | Relais HTTPS du serveur et service de la console d'administration (préproduction et production, D-071) ; registre Docker Hub, programme Docker Official Images (D-044) ; image épinglée par empreinte (D-043) ; logiciel autorisé |
| Image Docker node (docker.io/library/node) | 24.12.0-bookworm-slim (linux/amd64 sha256:6d8047885b91084ceff824c02950be237dafcbfd3d1b6e69d49c919868e806be) | Node.js : LICENCE À VÉRIFIER (licence composite, voir la ligne Node.js) ; Dockerfiles nodejs/docker-node : MIT ; couches Debian 12 « bookworm » et autres composants de l'image (npm, Yarn 1.22.22, Corepack) : LICENCE À VÉRIFIER | Base de l'image de l'API (LOT 03, apps/api/Dockerfile) ; registre Docker Hub, programme Docker Official Images, attestation SLSA (source github.com/nodejs/docker-node@ac625c3b) et SBOM (D-044) ; image épinglée par empreinte (D-043) ; construite le 13/01/2026, plus reconstruite par Docker Official Images |
