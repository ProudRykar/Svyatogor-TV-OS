/*
 * Svyatogor TV OS - Application Runtime
 * svyatogor-apps.js - descriptors for internal applications.
 *
 * These are registrations only. They reuse the existing Home, System and
 * Diagnostics implementations through their documented entry pages; no
 * functionality is copied and no iframe is used. Lifecycle methods are
 * intentionally omitted because ApplicationRuntime supports optional hooks.
 * VK Music is registered as a Stage 0 feasibility screen in the same Runtime;
 * it is not a separate application system and it performs no VK request.
 * USB Music is registered as another internal screen; it uses the documented
 * Orsay USB picker and creates no second registration or input path.
 * Svyatogor Music Player is registered as the full native-player application:
 * it reuses the confirmed FileSystem and SAMSUNG-INFOLINK-PLAYER lifecycle in
 * isolated runtime modules and creates no second input path.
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
                name: "Svyatogor",
                description: "Главный экран и выбор разделов",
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
                name: "Система",
                description: "Информация о телевизоре и все проверки в одном месте",
                icon: "icon-svyatogor-system",
                version: version,
                entry: "section-system.html",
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
            },
            {
                id: "vk-music",
                name: "VK Music",
                description: "Stage 0: проверка ограничений и аудио на Orsay",
                icon: "icon-svyatogor-vkmusic",
                version: version,
                entry: "vk-music.html",
                metadata: {
                    source: "js/vk-music.js",
                    controller: "VkMusic",
                    type: "stage0-screen",
                    access: "read-only",
                    vkCatalog: "UNSUPPORTED"
                }
            },
            {
                id: "usb-music",
                name: "USB Музыка",
                description: "Музыка с USB: папки, MP3 и HTML5 Audio",
                icon: "icon-svyatogor-usbmusic",
                version: version,
                entry: "usb-music.html",
                metadata: {
                    source: "js/usb-music.js",
                    controller: "UsbMusic",
                    type: "media-screen",
                    access: "documented-usb-picker",
                    id3: "QA_ONLY_WITHOUT_BYTE_ACCESS"
                }
            },
            {
                id: "music-player",
                name: "Svyatogor Music Player",
                description: "Полноценный плеер: USB-библиотека, очередь и Native Player",
                icon: "icon-svyatogor-musicplayer",
                version: version,
                entry: "music-player.html",
                metadata: {
                    source: "js/music-player.js",
                    controller: "MusicPlayerApp",
                    type: "music-application",
                    access: "filesystem-readdir-and-direct-player",
                    audio: "NATIVE_PLAYER_ONLY"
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
