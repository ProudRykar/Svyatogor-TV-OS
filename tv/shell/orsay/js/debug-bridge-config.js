/*
 * Svyatogor TV OS - Debug Bridge local configuration.
 *
 * Default: disabled. Nothing is transmitted until a collector is configured
 * here or the diagnostic screen is opened with ?collector=http://<PC-IP>:8766.
 *
 * For a LAN collector with a token, edit this file before building the widget:
 *
 *   var SvyatogorDebugBridgeConfig = {
 *       enabled: true,
 *       endpoint: "http://192.168.88.254:8766",
 *       token: "<token-from-collector-environment>" // header only, never logged
 *   };
 *
 * Do not commit this file with a real token. The token is sent only in the
 * X-Svyatogor-Token header and is never written to events or error logs.
 */
var SvyatogorDebugBridgeConfig = {
    enabled: true,
    endpoint: "http://192.168.88.254:8766",
    token: "Popka"
};
