/*
 * Svyatogor TV OS - Application Runtime
 * svyatogor-apps.js - descriptors for the first three internal applications.
 *
 * These are registrations only. They reuse the existing Home, System and
 * Diagnostics implementations through their documented entry pages; no
 * functionality is copied and no iframe is used. Lifecycle methods are
 * intentionally omitted because ApplicationRuntime supports optional hooks.
 *
 * ES5 only. No network request and no external widget launch is performed.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    function registerBuiltInApplications(application, config) {
        var version = config && config.appVersion ?
            String(config.appVersion) : "1.0.0";
        var descriptors = [
            {
                id: "home",
                name: "Home",
                description: "Главный экран Svyatogor и навигация по разделам",
                icon: "icon-svyatogor-home",
                version: version,
                entry: "index.html",
                metadata: {
                    source: "js/main.js",
                    controller: "Main",
                    type: "shell",
                    access: "read-only shell"
                }
            },
            {
                id: "system",
                name: "System",
                description: "Read-only системная информация устройства",
                icon: "icon-svyatogor-system",
                version: version,
                entry: "system.html",
                metadata: {
                    source: "js/system.js",
                    controller: "System",
                    type: "system-screen",
                    access: "read-only"
                }
            },
            {
                id: "diagnostics",
                name: "Diagnostics",
                description: "Read-only диагностика Runtime и доступных API",
                icon: "icon-svyatogor-diagnostics",
                version: version,
                entry: "diagnostics.html",
                metadata: {
                    source: "js/runtime/diagnostics.js",
                    controller: "Diagnostics",
                    type: "diagnostics-screen",
                    access: "read-only"
                }
            }
        ];
        var registered = [];
        var i;
        var result;

        if (!application || typeof application.register !== "function") {
            return registered;
        }
        for (i = 0; i < descriptors.length; i += 1) {
            result = application.register(descriptors[i]);
            if (result.ok) {
                registered.push(result.id);
            }
        }
        return registered;
    }

    namespace.registerBuiltInApplications = registerBuiltInApplications;

}(Svyatogor.Runtime));
