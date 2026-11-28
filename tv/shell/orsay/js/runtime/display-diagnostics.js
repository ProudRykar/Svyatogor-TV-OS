/*
 * Svyatogor TV OS - Orsay Runtime
 * display-diagnostics.js - read-only display/resolution investigation.
 *
 * ES5 only. No SEF Open()/Execute(), no Legacy Remote, no SOAP, no network,
 * no TV settings changes. The shell is authored directly in the confirmed
 * 960x540 Orsay viewport: no transform or zoom is applied to #app.
 * The physical LCD panel resolution is NEVER inferred from the viewport.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    function present(value) {
        return typeof value !== "undefined" && value !== null && value !== "";
    }

    function sizeText(width, height) {
        if (!present(width) || !present(height)) {
            return "N/A";
        }
        return String(width) + " x " + String(height);
    }

    function rounded(value) {
        var number = Number(value);
        if (isNaN(number)) {
            return value;
        }
        return Math.round(number * 100) / 100;
    }

    function readRoot() {
        var result = {
            css: {available: false, width: null, height: null, source: "#app not found"},
            actual: {available: false, width: null, height: null, source: "#app not found"}
        };
        var root = document.getElementById("app");
        var computed = null;
        var rect = null;

        if (!root) {
            return result;
        }

        try {
            if (window.getComputedStyle) {
                computed = window.getComputedStyle(root, null);
            }
        } catch (error) {
            computed = null;
        }

        if (computed && present(computed.width) && present(computed.height)) {
            result.css = {
                available: true,
                width: computed.width,
                height: computed.height,
                source: "getComputedStyle(#app).width/height"
            };
        } else if (present(root.style.width) && present(root.style.height)) {
            result.css = {
                available: true,
                width: root.style.width,
                height: root.style.height,
                source: "#app.style.width/height"
            };
        } else if (root.offsetWidth || root.offsetHeight) {
            result.css = {
                available: true,
                width: root.offsetWidth,
                height: root.offsetHeight,
                source: "#app.offsetWidth/offsetHeight"
            };
        }

        try {
            rect = root.getBoundingClientRect ? root.getBoundingClientRect() : null;
        } catch (error) {
            rect = null;
        }

        if (rect && (rect.width || rect.height)) {
            result.actual = {
                available: true,
                width: rounded(rect.width),
                height: rounded(rect.height),
                source: "#app.getBoundingClientRect() (native 1:1, no transform)"
            };
        }
        return result;
    }

    function readWebApiString(runtime, method) {
        var result = {value: null, source: "", available: false};
        var api = null;
        var value;

        if (!runtime || !runtime.registry || !runtime.registry.isAvailable("tv.info")) {
            result.source = "webapis.tv.info not detected on this TV";
            return result;
        }
        try {
            api = window.webapis && window.webapis.tv && window.webapis.tv.info ?
                window.webapis.tv.info : null;
        } catch (error) {
            result.source = "webapis.tv.info lookup failed: " + String(error);
            return result;
        }
        if (!api || typeof api[method] !== "function") {
            result.source = "webapis.tv.info." + method + "() not present";
            return result;
        }
        try {
            value = api[method]();
            if (present(value)) {
                result.value = String(value);
                result.available = true;
            }
            result.source = "webapis.tv.info." + method + "() [read-only]";
        } catch (error) {
            result.source = "webapis.tv.info." + method + "() error: " + String(error);
        }
        return result;
    }

    function collect(runtime) {
        var documentElement = document.documentElement || document.body || {};
        var raw = {
            screenWidth: window.screen ? window.screen.width : null,
            screenHeight: window.screen ? window.screen.height : null,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            clientWidth: documentElement.clientWidth,
            clientHeight: documentElement.clientHeight
        };
        var root = readRoot();
        var model = readWebApiString(runtime, "getModel");
        var product = readWebApiString(runtime, "getProduct");
        var rows = [];
        var conclusions;
        var dpr = null;
        var dprSource;
        var viewWidth;
        var viewHeight;
        var viewSource;

        function add(name, value, source) {
            rows.push({name: name, value: String(value), source: String(source)});
        }

        add("screen.width x screen.height",
            sizeText(raw.screenWidth, raw.screenHeight), "window.screen.width/height");
        add("window.innerWidth x window.innerHeight",
            sizeText(raw.innerWidth, raw.innerHeight), "window.innerWidth/innerHeight");
        add("documentElement.clientWidth x clientHeight",
            sizeText(raw.clientWidth, raw.clientHeight), "document.documentElement");

        try {
            dpr = window.devicePixelRatio;
        } catch (error) {
            dpr = null;
        }
        dprSource = present(dpr) ? "window.devicePixelRatio" :
            "window.devicePixelRatio not supported";
        add("devicePixelRatio", present(dpr) ? String(rounded(dpr)) : "NOT SUPPORTED", dprSource);

        add("Root CSS size (#app)",
            sizeText(root.css.width, root.css.height), root.css.source);
        add("Root rendered size (#app)",
            sizeText(root.actual.width, root.actual.height), root.actual.source);
        add("Interface transform", "NONE (native 1:1)",
            "#app has no scale()/zoom; transform removed");
        add("Interface scale", "1.0000", "native CSS px, no artificial downscale");

        if (raw.clientWidth && raw.clientHeight) {
            viewWidth = raw.clientWidth;
            viewHeight = raw.clientHeight;
            viewSource = "document.documentElement.clientWidth/clientHeight";
        } else if (raw.innerWidth && raw.innerHeight) {
            viewWidth = raw.innerWidth;
            viewHeight = raw.innerHeight;
            viewSource = "window.innerWidth/innerHeight";
        } else {
            viewWidth = raw.screenWidth || 960;
            viewHeight = raw.screenHeight || 540;
            viewSource = "screen.width/screen.height fallback";
        }

        add("VIEWPORT RESOLUTION", sizeText(viewWidth, viewHeight), viewSource);
        add("PRESUMED VIDEO OUTPUT",
            sizeText(viewWidth, viewHeight), "derived from widget viewport, NOT panel proof");
        add("TV model", model.available ? model.value : "UNAVAILABLE", model.source);
        add("Product Code", product.available ? product.value : "UNAVAILABLE", product.source);
        add("Panel type", "UNAVAILABLE",
            "TV.GetDisplayPanelType needs SEF Open(), which is forbidden by policy");
        add("PHYSICAL LCD PANEL RESOLUTION", "NOT CONFIRMED",
            "no allowed read-only Orsay API exposes panel pixel dimensions");

        conclusions = {
            viewport: sizeText(viewWidth, viewHeight),
            css: root.css.available ? sizeText(root.css.width, root.css.height) : "N/A",
            rendered: root.actual.available ? sizeText(root.actual.width, root.actual.height) : "N/A",
            videoOutput: sizeText(viewWidth, viewHeight) + " (предположение по viewport)",
            panelConfirmed: false,
            panel: "Физическое разрешение LCD-матрицы НЕ ПОДТВЕРЖДЕНО; viewport/DPR — не доказательство."
        };
        return {rows: rows, conclusions: conclusions};
    }

    namespace.DisplayDiagnostics = {
        collect: collect,
        readWebApiString: readWebApiString
    };

}(Svyatogor.Runtime));
