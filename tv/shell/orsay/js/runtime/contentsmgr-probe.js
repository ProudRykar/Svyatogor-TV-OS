/*
 * Svyatogor TV OS - Orsay Runtime
 * contentsmgr-probe.js - ENTER-gated, read-only ContentsMgr SEF Stage 0 probe.
 *
 * ES5 only. This module never runs a probe on page load. It never opens a
 * plugin, calls Execute, inserts an object, or touches the TV in Mock Mode.
 * On a real widget every action happens only from Diagnostics' ENTER routing.
 *
 * Established signatures (from libSefLegacyEmp.so, Ghidra headless):
 *   SAMSUNG-INFOLINK-SEF host: Open(name, "1.000", name)  [core.js plugin2]
 *   CEmpEngineContentsMgr::Execute(std::string& out, cmd, p1, p2, p3, p4)
 *   "GetDeviceListNum": command only, 0 parsed params;
 *       CEmpTaskContentsMgr::GetDeviceListNum(int*) via dispatcher @0x7dfbc;
 *       result is SetReturnValueInteger (JS number).
 *   "GetMountPath": command + two decimal strings (deviceIndex, partitionIndex)
 *       parsed with strtol in dispatcher @0x7e528;
 *       CEmpTaskContentsMgr::GetMountPath(int, int, char*) @0x8a514;
 *       result is SetReturnValueASCII (JS string).
 *
 * GetMountPath is deliberately NOT called: no valid device/partition IDs are
 * collected by this Stage 0 probe. No write, playback or unknown command is
 * ever issued.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var SEF_ID = "probeContentsMgrSef";
    var SEF_CONTAINER_ID = "diag-contentsmgr-sef-container";
    var TARGET = "ContentsMgr";
    var VERSION = "1.000";

    var TESTS = [
        {
            id: "sef-host",
            title: "01 · SAMSUNG-INFOLINK-SEF HOST",
            note: "registry lookup + typeof only · no Open/Execute"
        },
        {
            id: "create-object",
            title: "02 · CREATE SEF OBJECT",
            note: "insert dedicated OBJECT on ENTER · no Open"
        },
        {
            id: "open",
            title: "03 · OPEN CONTENCSMGR",
            note: 'Open("ContentsMgr","1.000","ContentsMgr") on ENTER'
        },
        {
            id: "methods",
            title: "04 · EXECUTE / OPEN PRESENCE",
            note: "typeof only · SefClientHasMethod is not assumed on JS object"
        },
        {
            id: "device-count",
            title: "05 · GETDEVICELISTNUM",
            note: "Execute(cmd) with 0 params · read-only integer result"
        },
        {
            id: "mount-path",
            title: "06 · GETMOUNTPATH · BLOCKED",
            note: "signature known · no valid device/partition IDs collected"
        }
    ];

    var state = {
        selected: 0,
        results: [],
        sefObject: null,
        objectCreated: false,
        openCalled: false,
        openSucceeded: false,
        deviceCount: null
    };

    function freshResult(mockMode) {
        return {
            status: mockMode ? "MOCK · NOT RUN" : "NOT RUN",
            details: mockMode ? "Synthetic row. No TV object or SEF call is available in Mock Mode." :
                "Select with LEFT/RIGHT; press ENTER to run this probe."
        };
    }

    function reset(mockMode) {
        var index;

        state.selected = 0;
        state.sefObject = null;
        state.objectCreated = false;
        state.openCalled = false;
        state.openSucceeded = false;
        state.deviceCount = null;
        state.results = [];
        for (index = 0; index < TESTS.length; index += 1) {
            state.results[index] = freshResult(mockMode);
        }
    }

    function setResult(index, status, details) {
        if (index < 0 || index >= state.results.length) {
            return;
        }
        state.results[index] = {
            status: String(status || ""),
            details: String(typeof details === "undefined" || details === null ? "" : details)
        };
    }

    function preview(text, limit) {
        var maximum = typeof limit === "number" ? limit : 500;
        var value = String(typeof text === "undefined" || text === null ? "" : text);
        if (value.length > maximum) {
            return value.substring(0, maximum) + " ...[truncated]";
        }
        return value;
    }

    function methodType(object, name) {
        if (!object) {
            return "unavailable";
        }
        try {
            return typeof object[name];
        } catch (error) {
            return "error: " + describeError(error);
        }
    }

    function describeError(error) {
        var parts = [];
        var name;
        var message;
        var stack;

        try {
            if (error && typeof error === "object") {
                name = error.name ? String(error.name) : "Error";
                message = error.message ? String(error.message) : String(error);
                stack = error.stack ? String(error.stack) : "";
                parts.push(name + ": " + message);
                if (stack && stack !== message) {
                    parts.push("stack: " + stack);
                }
            } else {
                parts.push(String(error));
            }
            return preview(parts.join("\n"), 900);
        } catch (nested) {
            return "unknown error";
        }
    }

    function describeValue(value) {
        var kind = typeof value;
        var text = "undefined";

        try {
            if (kind === "string" || kind === "number" || kind === "boolean") {
                text = String(value);
            } else if (value === null) {
                text = "null";
            } else {
                text = Object.prototype.toString.call(value);
            }
            return "typeof=" + kind + "\nraw=" + preview(text, 500);
        } catch (error) {
            return "typeof=" + kind + "\ndescribe error=" + describeError(error);
        }
    }

    function requireObject(index) {
        if (!state.sefObject) {
            setResult(index, "BLOCKED · OBJECT NOT CREATED",
                "Run row 02 first. No SEF object was touched.");
            return false;
        }
        return true;
    }

    function requireOpen(index) {
        if (!requireObject(index)) {
            return false;
        }
        if (!state.openCalled || !state.openSucceeded) {
            setResult(index, "BLOCKED · TARGET NOT OPENED",
                "Run row 03 first. Open(" + TARGET + ') must complete without an exception; ' +
                "no Execute() call was made.");
            return false;
        }
        if (methodType(state.sefObject, "Execute") !== "function") {
            setResult(index, "BLOCKED · EXECUTE ABSENT",
                "typeof Execute is not function. No Execute() call was made.");
            return false;
        }
        return true;
    }

    function sefHostProbe(index, runtime) {
        var entry = null;
        var host = null;
        var parts = [];

        if (runtime && runtime.registry && typeof runtime.registry.get === "function") {
            entry = runtime.registry.get("sef");
        }
        if (runtime && runtime.registry && typeof runtime.registry.getSEFObject === "function") {
            host = runtime.registry.getSEFObject();
        }

        parts.push("registry sef entry=" + (entry ? "present" : "absent"));
        parts.push("registry available=" + (entry && entry.available ? "true" : "false"));
        parts.push("registry note=" + (entry ? preview(entry.note, 240) : "n/a"));
        parts.push("host object=" + (host ? "present" : "absent"));
        parts.push("host.Open=" + methodType(host, "Open"));
        parts.push("host.Execute=" + methodType(host, "Execute"));
        setResult(index, host ? "SEF HOST REPORTED · NOTHING OPENED" :
            "SEF HOST UNAVAILABLE",
            parts.join("\n") +
            "\n\nThis row only reports the existing SAMSUNG-INFOLINK-SEF declaration. " +
            "Open() was not called.");
    }

    function createObjectProbe(index) {
        var container;
        var object;

        if (!state.sefObject) {
            state.sefObject = document.getElementById(SEF_ID);
        }
        if (state.sefObject) {
            state.objectCreated = false;
            setResult(index, "OBJECT ALREADY PRESENT · NOTHING OPENED",
                "id=" + SEF_ID + "\nclassid=" +
                preview(state.sefObject.getAttribute ? state.sefObject.getAttribute("classid") : "", 120) +
                "\ntypeof Open=" + methodType(state.sefObject, "Open") +
                "\ntypeof Execute=" + methodType(state.sefObject, "Execute") +
                "\n\nThe dedicated SEF object already exists. No Open() call was made.");
            return;
        }

        try {
            container = document.getElementById(SEF_CONTAINER_ID);
        } catch (lookupError) {
            setResult(index, "OBJECT CREATE FAILED",
                "getElementById(" + SEF_CONTAINER_ID + ") threw: " + describeError(lookupError));
            return;
        }
        if (!container) {
            setResult(index, "BLOCKED · NO SEF CONTAINER",
                "Missing #" + SEF_CONTAINER_ID + ". Nothing was inserted.");
            return;
        }

        try {
            /* Mirrors decoded Apps Framework core.js plugin2(): the OBJECT is
               created through innerHTML, then looked up by id. */
            container.innerHTML = '<OBJECT id="' + SEF_ID +
                '" classid="clsid:SAMSUNG-INFOLINK-SEF" ' +
                'style="width:0px;height:0px;display:block;"></OBJECT>';
            object = document.getElementById(SEF_ID);
        } catch (insertError) {
            setResult(index, "OBJECT CREATE FAILED",
                "SEF OBJECT insertion threw: " + describeError(insertError));
            return;
        }

        if (!object) {
            setResult(index, "OBJECT NOT CREATED",
                "The OBJECT markup was inserted but getElementById(" + SEF_ID +
                ") returned nothing. No Open() call was made.");
            return;
        }

        state.sefObject = object;
        state.objectCreated = true;
        setResult(index, "OBJECT CREATED · NOTHING OPENED",
            "id=" + SEF_ID + "\nclassid=clsid:SAMSUNG-INFOLINK-SEF" +
            "\ntypeof Open=" + methodType(object, "Open") +
            "\ntypeof Execute=" + methodType(object, "Execute") +
            "\n\nCreation was requested by this ENTER only. Open() was not called.");
    }

    function openProbe(index) {
        var result;

        if (!requireObject(index)) {
            return;
        }
        if (methodType(state.sefObject, "Open") !== "function") {
            setResult(index, "BLOCKED · OPEN ABSENT",
                "typeof Open is not function. No SEF Open() call was made.");
            return;
        }

        state.openCalled = true;
        try {
            /* Exact call shape from decoded core.js plugin2(). */
            result = state.sefObject.Open(TARGET, VERSION, TARGET);
            state.openSucceeded = true;
        } catch (error) {
            state.openSucceeded = false;
            setResult(index, "OPEN FAILED",
                "Open(" + TARGET + ',"' + VERSION + '",' + TARGET + ") threw:\n" +
                describeError(error));
            return;
        }

        setResult(index, "OPEN RETURNED · NO EXCEPTION",
            "call: Open(" + TARGET + ',"' + VERSION + '",' + TARGET + ")\n" +
            describeValue(result) +
            "\n\nA non-throwing Open() is recorded as attempted access. " +
            "It does not prove that ContentsMgr commands will execute.");
    }

    function methodSurfaceProbe(index) {
        if (!requireObject(index)) {
            return;
        }
        setResult(index, "METHOD TYPES REPORTED · NO METHOD CALLED",
            "typeof Open=" + methodType(state.sefObject, "Open") + "\n" +
            "typeof Execute=" + methodType(state.sefObject, "Execute") + "\n" +
            "typeof HasMethod=" + methodType(state.sefObject, "HasMethod") + "\n" +
            "typeof SefClientHasMethod=" + methodType(state.sefObject, "SefClientHasMethod") +
            "\n\nSefClientHasMethod is an NPClass callback symbol in libSefPlugin.so, " +
            "not a confirmed JS property. It is only typed here, never called.");
    }

    function deviceListNumProbe(index) {
        var result;
        var numeric;

        if (!requireOpen(index)) {
            return;
        }

        try {
            /* Dispatcher parses no params for this command. */
            result = state.sefObject.Execute("GetDeviceListNum");
        } catch (error) {
            setResult(index, "EXECUTE FAILED",
                'Execute("GetDeviceListNum") threw:\n' + describeError(error));
            return;
        }

        numeric = typeof result === "number" && result >= 0 ? result : null;
        state.deviceCount = numeric;
        setResult(index, numeric !== null ? "DEVICE COUNT RETURNED" : "EXECUTE RETURNED · VALUE UNPARSED",
            'call: Execute("GetDeviceListNum")\n' +
            describeValue(result) +
            "\n\nsignature: command only; CEmpEngineContentsMgr::Execute dispatcher " +
            "@0x7dfbc -> CEmpTaskContentsMgr::GetDeviceListNum(int*) " +
            "@0x798a8; result via SetReturnValueInteger." +
            (numeric !== null ? "\n\nparsed deviceCount=" + numeric :
                "\n\nRaw value was not a non-negative JS number; no count is claimed."));
    }

    function mountPathProbe(index) {
        setResult(index, "BLOCKED · NO VALID IDS",
            'Command "GetMountPath" is present in the dispatcher (@0x7e528), but this ' +
            "Stage 0 probe does not collect a device ID or partition ID.\n\n" +
            "signature: Execute(cmd, deviceIndexString, partitionIndexString); " +
            "both strings are parsed with strtol(base 10). " +
            "CEmpTaskContentsMgr::GetMountPath(int,int,char*) @0x8a514 writes a " +
            "0x400-byte buffer and the engine returns it as an ASCII string.\n\n" +
            "No Execute() call was made. Guessed indices are not used.");
    }

    function mockResult(index) {
        var notes = [
            "No registry lookup or SEF typeof check was performed.",
            "No OBJECT was inserted into the DOM.",
            "Open('ContentsMgr','1.000','ContentsMgr') was not called.",
            "No Execute/Open/HasMethod typeof check was performed on a TV object.",
            'Execute("GetDeviceListNum") was not called.',
            'GetMountPath was not called.'
        ];

        setResult(index, "MOCK · NOT EXECUTED",
            "Synthetic only. " + (notes[index] || "No TV operation.") +
            " PC Mock never reports success against a real ContentsMgr.");
    }

    namespace.ContentsMgrProbe = {
        reset: function (mockMode) {
            reset(!!mockMode);
        },

        getTestCount: function () {
            return TESTS.length;
        },

        getSelected: function () {
            return state.selected;
        },

        select: function (delta) {
            var count = TESTS.length;
            state.selected = (state.selected + delta + count) % count;
            return state.selected;
        },

        getTests: function () {
            var rows = [];
            var index;

            for (index = 0; index < TESTS.length; index += 1) {
                rows.push({
                    id: TESTS[index].id,
                    title: TESTS[index].title,
                    note: TESTS[index].note,
                    status: state.results[index] ? state.results[index].status : "NOT RUN",
                    details: state.results[index] ? state.results[index].details : "",
                    selected: index === state.selected
                });
            }
            return rows;
        },

        run: function (index, mockMode, onUpdate, runtime) {
            var test;

            if (index < 0 || index >= TESTS.length) {
                return null;
            }
            if (mockMode) {
                mockResult(index);
                if (onUpdate) {
                    onUpdate();
                }
                return state.results[index];
            }

            test = TESTS[index];
            if (test.id === "sef-host") {
                sefHostProbe(index, runtime);
            } else if (test.id === "create-object") {
                createObjectProbe(index);
            } else if (test.id === "open") {
                openProbe(index);
            } else if (test.id === "methods") {
                methodSurfaceProbe(index);
            } else if (test.id === "device-count") {
                deviceListNumProbe(index);
            } else if (test.id === "mount-path") {
                mountPathProbe(index);
            }
            if (onUpdate) {
                onUpdate();
            }
            return state.results[index];
        }
    };

}(Svyatogor.Runtime));
