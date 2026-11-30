/*
 * Svyatogor TV OS - Orsay Runtime
 * widget-manager-diagnostics.js - grouped read-only widget-manager probes.
 *
 * This module never runs a probe on page load. It is called only from the
 * Diagnostics screen after the user selects a row and presses ENTER. Mock Mode
 * returns synthetic text and does not touch Common, XMLHttpRequest, FileSystem
 * or any TV API. No app is launched, no ID is probed, and no state is changed.
 *
 * ES5 only.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var TESTS = [
        {
            id: "api-shape",
            title: "01 · WIDGET API METHODS",
            note: "typeof only · no method called"
        },
        {
            id: "search-path",
            title: "02 · SEARCH WIDGET LIST PATH",
            note: "getSearchWidgetListPath() only · no file read"
        },
        {
            id: "channel-path",
            title: "03 · CHANNEL WIDGET LIST PATH",
            note: "getChannelWidgetListPath() only · no file read"
        },
        {
            id: "search-preview",
            title: "04 · SEARCH LIST TEXT PREVIEW",
            note: "GET only · requires test 02 · bounded escaped text"
        },
        {
            id: "channel-preview",
            title: "05 · CHANNEL LIST TEXT PREVIEW",
            note: "GET only · requires test 03 · bounded escaped text"
        },
        {
            id: "file-presence",
            title: "06 · FILE API PRESENCE",
            note: "typeof/constructor only · no file opened"
        },
        {
            id: "own-config-read",
            title: "07 · OWN WIDGET CONFIG READ",
            note: "openFile($WIDGET/config.xml, r) · read only"
        },
        {
            id: "dial-descriptor",
            title: "08 · DIAL DESCRIPTOR GET",
            note: "GET /ws/app/ only · no POST, no launch"
        }
    ];

    var state = {
        selected: 0,
        results: [],
        searchPath: "",
        channelPath: ""
    };

    function freshResult(mockMode) {
        return {
            status: mockMode ? "MOCK · NOT RUN" : "NOT RUN",
            details: mockMode ? "Synthetic row. No TV operation is available in Mock Mode." :
                "Select with LEFT/RIGHT; press ENTER to run this probe."
        };
    }

    function reset(mockMode) {
        var index;

        state.selected = 0;
        state.searchPath = "";
        state.channelPath = "";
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

    function describeError(error) {
        try {
            return String(error && error.message ? error.message : error);
        } catch (nested) {
            return "unknown error";
        }
    }

    function preview(text) {
        var value = String(typeof text === "undefined" || text === null ? "" : text);
        if (value.length > 500) {
            return value.substring(0, 500) + " ...[truncated]";
        }
        return value;
    }

    function methodType(object, name) {
        if (!object) {
            return "unavailable";
        }
        return typeof object[name];
    }

    function getWidget() {
        var widget;

        if (typeof Common === "undefined" || !Common.API || !Common.API.Widget) {
            return null;
        }
        try {
            widget = new Common.API.Widget();
            return widget;
        } catch (error) {
            return null;
        }
    }

    function pathProbe(index, methodName, field) {
        var widget = getWidget();
        var value;

        if (!widget) {
            setResult(index, "UNAVAILABLE · NO WIDGET OBJECT",
                "Common.API.Widget is absent or its constructor failed. Nothing was called.");
            return;
        }
        if (typeof widget[methodName] !== "function") {
            setResult(index, "NOT PRESENT · METHOD ABSENT",
                "typeof " + methodName + " is not function. No call was made.");
            return;
        }

        try {
            value = widget[methodName]();
        } catch (error) {
            setResult(index, "CALL FAILED", methodName + " threw: " + describeError(error));
            return;
        }

        if (typeof value === "string" && value.length > 0) {
            state[field] = value;
            setResult(index, "PATH RETURNED · CONTENT NOT READ",
                methodName + " returned:\n" + preview(value) +
                "\n\nUse the matching TEXT PREVIEW row with a separate ENTER. A path is not an installed-app list.");
        } else {
            setResult(index, "NO USABLE PATH",
                methodName + " returned " + (typeof value) + " with no usable string. No file was read.");
        }
    }

    function getPreview(index, path, label, onUpdate) {
        var request;

        if (!path) {
            setResult(index, "BLOCKED · PATH NOT CAPTURED",
                "Run the matching PATH row first and press ENTER. No request was sent.");
            return;
        }
        if (typeof XMLHttpRequest === "undefined") {
            setResult(index, "UNAVAILABLE · NO XMLHTTPREQUEST",
                "The browser has no XMLHttpRequest. No request was sent.");
            return;
        }

        try {
            request = new XMLHttpRequest();
        } catch (error) {
            setResult(index, "REQUEST FAILED", "XMLHttpRequest construction failed: " + describeError(error));
            return;
        }

        setResult(index, "REQUEST SENT · WAITING", label + " path: " + preview(path));
        if (onUpdate) {
            onUpdate();
        }

        request.onreadystatechange = function () {
            var text;
            var ok;

            if (request.readyState !== 4) {
                return;
            }
            text = typeof request.responseText === "string" ? request.responseText : "";
            ok = request.status === 0 || request.status === 200;
            setResult(index, ok ? "TEXT RECEIVED · NOT AN INVENTORY CLAIM" :
                ("HTTP " + request.status + " · NO TEXT"),
                label + " path: " + preview(path) +
                "\nstatus: " + request.status +
                "\nlength: " + text.length +
                "\npreview: " + preview(text) +
                "\n\nNo IDs were parsed and no installed-app list is claimed.");
            if (onUpdate) {
                onUpdate();
            }
        };

        try {
            request.open("GET", path, true);
            request.send(null);
        } catch (sendError) {
            setResult(index, "REQUEST FAILED",
                "GET failed: " + describeError(sendError) + "\npath: " + preview(path));
            if (onUpdate) {
                onUpdate();
            }
        }
    }

    function filePresenceProbe(index) {
        var fileSystemType = typeof FileSystem;
        var fileSystem = null;
        var constructionError = "";
        var parts = [];
        var sfType = "unavailable";
        var webapisType = "unavailable";

        if (fileSystemType === "function") {
            try {
                fileSystem = new FileSystem();
            } catch (error) {
                constructionError = describeError(error);
            }
        }

        parts.push("FileSystem=" + fileSystemType);
        parts.push("openFile=" + methodType(fileSystem, "openFile"));
        parts.push("openCommonFile=" + methodType(fileSystem, "openCommonFile"));
        parts.push("readDir=" + methodType(fileSystem, "readDir"));
        parts.push("readDir(USB only per SDK)");
        parts.push("curWidget.id=" +
            (typeof curWidget !== "undefined" && curWidget && typeof curWidget.id === "string" ?
                "present" : "absent"));

        if (typeof sf !== "undefined" && sf && sf.core) {
            sfType = typeof sf.core.readFile;
        }
        if (typeof webapis !== "undefined" && webapis && webapis.filesystem) {
            webapisType = typeof webapis.filesystem.resolve;
        }
        parts.push("sf.core.readFile=" + sfType);
        parts.push("webapis.filesystem.resolve=" + webapisType);

        setResult(index, "PRESENCE REPORTED · NOTHING OPENED",
            parts.join("\n") +
            (constructionError ? "\nconstructor error: " + constructionError : "") +
            "\n\nNo file path was opened and no directory was listed.");
    }

    function ownConfigRead(index) {
        var fileSystem;
        var fileObject;
        var text;
        var readMethod;

        if (typeof FileSystem !== "function") {
            setResult(index, "UNAVAILABLE · FILESYSTEM ABSENT",
                "Documented MST10 FileSystem constructor is not present. No file was opened.");
            return;
        }
        try {
            fileSystem = new FileSystem();
        } catch (error) {
            setResult(index, "UNAVAILABLE · CONSTRUCTOR FAILED",
                "new FileSystem() threw: " + describeError(error));
            return;
        }
        if (typeof fileSystem.openFile !== "function") {
            setResult(index, "UNAVAILABLE · OPENFILE ABSENT",
                "FileSystem.openFile is not a function. No file was opened.");
            return;
        }

        try {
            fileObject = fileSystem.openFile("$WIDGET/config.xml", "r");
        } catch (openError) {
            setResult(index, "READ FAILED", "openFile threw: " + describeError(openError));
            return;
        }
        if (!fileObject) {
            setResult(index, "UNAVAILABLE · FILE OBJECT NULL",
                "openFile('$WIDGET/config.xml','r') returned no object.");
            return;
        }

        readMethod = typeof fileObject.readAll === "function" ? "readAll" :
            (typeof fileObject.readLine === "function" ? "readLine" : "");
        if (!readMethod) {
            setResult(index, "UNAVAILABLE · NO READ METHOD",
                "The file object has no documented readAll/readLine method.");
            return;
        }

        try {
            text = fileObject[readMethod]();
        } catch (readError) {
            setResult(index, "READ FAILED", readMethod + " threw: " + describeError(readError));
            return;
        }
        if (typeof fileObject.close === "function") {
            try {
                fileObject.close();
            } catch (closeError) {
                /* Closing is optional; the read result is still reported. */
            }
        }

        setResult(index, "OWN FILE READ · TEST DATA ONLY",
            "path: $WIDGET/config.xml\nmode: r\nmethod: " + readMethod +
            "\nlength: " + (typeof text === "string" ? text.length : "unknown") +
            "\npreview: " + preview(text) +
            "\n\nThis reads this widget's own config only. It is not an installed-app inventory.");
    }

    function dialDescriptorProbe(index, onUpdate) {
        var url = "/ws/app/";
        var request;

        if (typeof XMLHttpRequest === "undefined") {
            setResult(index, "UNAVAILABLE · NO XMLHTTPREQUEST",
                "The browser has no XMLHttpRequest. No request was sent.");
            return;
        }
        try {
            request = new XMLHttpRequest();
        } catch (error) {
            setResult(index, "REQUEST FAILED", "XMLHttpRequest construction failed: " + describeError(error));
            return;
        }

        setResult(index, "REQUEST SENT · WAITING", "GET " + url + " · relative host");
        if (onUpdate) {
            onUpdate();
        }

        request.onreadystatechange = function () {
            var text;
            var ok;

            if (request.readyState !== 4) {
                return;
            }
            text = typeof request.responseText === "string" ? request.responseText : "";
            ok = request.status === 0 || request.status === 200;
            setResult(index, ok ? "DESCRIPTOR TEXT RECEIVED · NO LAUNCH" :
                ("HTTP " + request.status + " · NO TEXT"),
                "GET " + url +
                "\nstatus: " + request.status +
                "\nlength: " + text.length +
                "\npreview: " + preview(text) +
                "\n\nNo DIAL POST was sent. App launch and stop remain blocked.");
            if (onUpdate) {
                onUpdate();
            }
        };

        try {
            request.open("GET", url, true);
            request.send(null);
        } catch (sendError) {
            setResult(index, "REQUEST FAILED", "GET " + url + " threw: " + describeError(sendError));
            if (onUpdate) {
                onUpdate();
            }
        }
    }

    function mockResult(index) {
        var notes = [
            "No typeof check was performed against a TV object.",
            "getSearchWidgetListPath() was not called.",
            "getChannelWidgetListPath() was not called.",
            "No file or URL was requested.",
            "No file or URL was requested.",
            "No FileSystem constructor was called.",
            "No file was opened.",
            "No HTTP request was sent."
        ];

        setResult(index, "MOCK · NOT EXECUTED",
            "Synthetic only. " + (notes[index] || "No TV operation.") +
            " Enable a real device session to run this ENTER-gated probe.");
    }

    namespace.WidgetManagerDiagnostics = {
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

        run: function (index, mockMode, onUpdate) {
            var test;

            if (index < 0 || index >= TESTS.length) {
                return null;
            }
            if (mockMode) {
                mockResult(index);
                return state.results[index];
            }

            test = TESTS[index];
            if (test.id === "api-shape") {
                pathProbeMethodTypes(index);
            } else if (test.id === "search-path") {
                pathProbe(index, "getSearchWidgetListPath", "searchPath");
            } else if (test.id === "channel-path") {
                pathProbe(index, "getChannelWidgetListPath", "channelPath");
            } else if (test.id === "search-preview") {
                getPreview(index, state.searchPath, "SEARCH", onUpdate);
            } else if (test.id === "channel-preview") {
                getPreview(index, state.channelPath, "CHANNEL", onUpdate);
            } else if (test.id === "file-presence") {
                filePresenceProbe(index);
            } else if (test.id === "own-config-read") {
                ownConfigRead(index);
            } else if (test.id === "dial-descriptor") {
                dialDescriptorProbe(index, onUpdate);
            }
            return state.results[index];
        }
    };

    function pathProbeMethodTypes(index) {
        var widget = getWidget();
        var names = [
            "sendReadyEvent", "sendExitEvent", "sendReturnEvent",
            "blockNavigation", "putInnerHTML",
            "runSearchWidget", "getSearchWidgetListPath", "getChannelWidgetListPath"
        ];
        var parts = [];
        var i;
        var browserPresent;

        if (!widget) {
            setResult(index, "UNAVAILABLE · NO WIDGET OBJECT",
                "Common.API.Widget is absent or its constructor failed. No method was called.");
            return;
        }

        for (i = 0; i < names.length; i += 1) {
            parts.push(names[i] + "=" + typeof widget[names[i]]);
        }
        browserPresent = typeof widget.runSearchWidget === "function";
        setResult(index, browserPresent ? "METHODS REPORTED · NO METHOD CALLED" :
            "PARTIAL METHODS · NO METHOD CALLED",
            "Documented MST10 methods plus community-only names:\n" + parts.join("\n") +
            "\n\nOnly the exact 29_fullbrowser launch has ever been confirmed on this TV. " +
            "Method presence does not prove an installed app or inventory support.");
    }

}(Svyatogor.Runtime));
