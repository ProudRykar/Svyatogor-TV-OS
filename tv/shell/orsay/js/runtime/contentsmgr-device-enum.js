/*
 * Svyatogor TV OS - Orsay Runtime
 * contentsmgr-device-enum.js - read-only ContentsMgr device enumeration.
 *
 * ES5 only. No call is made on page load. Every SEF action is triggered by a
 * separate ENTER action from the dedicated ContentsMgr Device Enumeration
 * screen. The object and Open() call are reused from the Stage 0 probe module;
 * this file never creates a second SEF mechanism.
 *
 * Dispatcher evidence (libSefLegacyEmp.so, Ghidra addresses):
 *   0x7dfbc GetDeviceListNum, 0x7e008 GetDevicekey, 0x7e118 GetDeviceName,
 *   0x7e130 GetVenderNameWithPatitionKey, 0x7e1e4 GetDeviceTypeWithPatitionKey,
 *   0x7e338 GetFileSystem, 0x7e384 GetTotalSize, 0x7e410 GetAvailSize,
 *   0x7e474 GetPartitionNum, 0x7e4c0 GetPartitionKey, 0x7e528 GetMountPath.
 *
 * Only the allow-listed read-only commands below are ever passed to Execute.
 * Mount paths are called only after a device count, device keys, partition
 * counts and partition keys have all been returned successfully.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var SEF_ID = "probeContentsMgrSef";
    var MAX_DEVICES = 32;
    var MAX_PARTITIONS = 32;

    var STAGES = [
        {
            id: "reuse",
            title: "01 · REUSE STAGE 0 SEF OBJECT",
            note: "create + Open via ContentsMgrProbe; no new SEF path"
        },
        {
            id: "device-count",
            title: "02 · GETDEVICELISTNUM",
            note: "Execute(cmd) · count from SetReturnValueInteger"
        },
        {
            id: "device-keys",
            title: "03 · DEVICE KEYS",
            note: "GetDevicekey(index) for confirmed indices only"
        },
        {
            id: "device-names",
            title: "04 · DEVICE NAMES",
            note: "GetDeviceName(index) · ASCII result"
        },
        {
            id: "partition-counts",
            title: "05 · PARTITION COUNTS",
            note: "GetPartitionNum(index) · bounded by device count"
        },
        {
            id: "partition-keys",
            title: "06 · PARTITION KEYS",
            note: "GetPartitionKey(deviceIndex, partitionIndex)"
        },
        {
            id: "partition-meta",
            title: "07 · PARTITION METADATA",
            note: "vendor / type / fs / total / avail by partition key"
        },
        {
            id: "mount-paths",
            title: "08 · MOUNT PATHS",
            note: "GetMountPath(deviceIndex, partitionIndex) after keys"
        },
        {
            id: "diagnostic-log",
            title: "09 · WRITE DIAGNOSTIC LOG",
            note: "runtime.log + on-screen log · no SEF call"
        }
    ];

    var ALLOWED_COMMANDS = {
        "GetDeviceListNum": true,
        "GetDevicekey": true,
        "GetDeviceName": true,
        "GetPartitionNum": true,
        "GetPartitionKey": true,
        "GetVenderNameWithPatitionKey": true,
        "GetDeviceTypeWithPatitionKey": true,
        "GetFileSystem": true,
        "GetTotalSize": true,
        "GetAvailSize": true,
        "GetMountPath": true
    };

    var state = {
        selected: 0,
        results: [],
        sefObject: null,
        opened: false,
        halted: "",
        deviceCount: null,
        devices: [],
        callLog: []
    };

    function freshResult(mockMode) {
        return {
            status: mockMode ? "MOCK · NOT EXECUTED" : "NOT RUN",
            details: mockMode ?
                "Synthetic row. This screen inserts no OBJECT, opens no target and calls no SEF command in Mock Mode." :
                "Select with LEFT/RIGHT; press ENTER to run this stage."
        };
    }

    function reset(mockMode) {
        var index;

        state.selected = 0;
        state.results = [];
        state.sefObject = null;
        state.opened = false;
        state.halted = "";
        state.deviceCount = null;
        state.devices = [];
        state.callLog = [];
        for (index = 0; index < STAGES.length; index += 1) {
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

    function describeError(error) {
        var parts = [];

        try {
            if (error && typeof error === "object") {
                parts.push((error.name ? String(error.name) : "Error") + ": " +
                    (error.message ? String(error.message) : String(error)));
                if (error.stack && String(error.stack) !== String(error.message)) {
                    parts.push("stack: " + String(error.stack));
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
            return "typeof=" + kind + "\nraw=" + preview(text, 400);
        } catch (error) {
            return "typeof=" + kind + "\ndescribe error=" + describeError(error);
        }
    }

    function requireStage(index, stageId) {
        var position;

        if (state.halted) {
            setResult(index, "STOP · ENUMERATION HALTED",
                "Reason: " + state.halted + "\nNo further SEF command was called.");
            return false;
        }
        for (position = 0; position < STAGES.length; position += 1) {
            if (STAGES[position].id === stageId) {
                if (state.results[position] && state.results[position].status === "NOT RUN" &&
                    state.results[position].details.indexOf("press ENTER") !== -1) {
                    setResult(index, "BLOCKED · STAGE NOT COMPLETE",
                        "Run stage " + (position + 1) + " first: " + STAGES[position].title);
                    return false;
                }
                if (state.results[position] && state.results[position].status.indexOf("STOP") === 0) {
                    setResult(index, "STOP · PREVIOUS STAGE HALTED",
                        state.results[position].status + "\n" + state.results[position].details);
                    return false;
                }
                if (state.results[position] && state.results[position].status.indexOf("BLOCKED") === 0) {
                    setResult(index, "BLOCKED · STAGE NOT COMPLETE",
                        "Run stage " + (position + 1) + " successfully first: " + STAGES[position].title);
                    return false;
                }
                return true;
            }
        }
        return true;
    }

    function halt(index, reason, detail) {
        state.halted = String(reason || "UNSPECIFIED");
        setResult(index, "STOP · " + state.halted, String(detail || "No further SEF command was called."));
        return false;
    }

    function describeCall(command, args) {
        var parts = [command];
        var index;

        for (index = 0; index < args.length; index += 1) {
            parts.push('"' + String(args[index]) + '"');
        }
        return "Execute(" + parts.join(",") + ")";
    }

    function execute(index, command, args) {
        var call = describeCall(command, args);
        var result;

        if (!ALLOWED_COMMANDS[command]) {
            halt(index, "UNKNOWN COMMAND", "Command is not on the read-only allow-list: " + command);
            return null;
        }
        if (!state.sefObject || typeof state.sefObject.Execute !== "function") {
            halt(index, "EXECUTE UNAVAILABLE", "ContentsMgr object or Execute() is missing. " + call);
            return null;
        }

        state.callLog.push(call);
        try {
            result = state.sefObject.Execute.apply(state.sefObject, [command].concat(args));
        } catch (error) {
            halt(index, "EXECUTE FAILED", call + " threw:\n" + describeError(error));
            return null;
        }
        return {command: command, call: call, value: result};
    }

    function toInteger(value) {
        var text;

        if (typeof value === "number") {
            if (isFinite(value) && Math.floor(value) === value) {
                return value;
            }
            return null;
        }
        if (typeof value === "string") {
            text = String(value);
            if (/^-?\d+$/.test(text)) {
                return parseInt(text, 10);
            }
        }
        return null;
    }

    function reuseStage0(index, runtime) {
        var module = namespace.ContentsMgrProbe;
        var rows;
        var objectRow;
        var openRow;

        if (!module || typeof module.run !== "function" || typeof module.getTests !== "function") {
            halt(index, "STAGE 0 MODULE ABSENT",
                "The existing ContentsMgrProbe module is required; no new SEF path was created.");
            return;
        }

        try {
            module.run(1, false, null, runtime);
            module.run(2, false, null, runtime);
        } catch (error) {
            halt(index, "STAGE 0 REUSE FAILED", "Stage 0 create/open threw:\n" + describeError(error));
            return;
        }

        rows = module.getTests();
        objectRow = rows[1] || {};
        openRow = rows[2] || {};
        state.sefObject = document.getElementById(SEF_ID);

        if (!state.sefObject || typeof state.sefObject.Execute !== "function") {
            halt(index, "SEF OBJECT UNAVAILABLE",
                "id=" + SEF_ID + "\ncreate status=" + objectRow.status +
                "\nExecute typeof is not function. No Execute() call was made.");
            return;
        }
        if (String(openRow.status || "").indexOf("OPEN RETURNED") === -1) {
            halt(index, "TARGET NOT OPENED",
                "open status=" + openRow.status + "\n" + preview(openRow.details, 500) +
                "\nNo Execute() call was made.");
            return;
        }

        state.opened = true;
        setResult(index, "STAGE 0 OBJECT REUSED · CONTENTS MGR OPENED",
            "id=" + SEF_ID + "\n" + objectRow.status + "\n" + openRow.status +
            "\n\nNo new OBJECT was inserted by this screen. " +
            'Open("ContentsMgr","1.000","ContentsMgr") is owned by the Stage 0 module.');
    }

    function stageDeviceCount(index) {
        var response;
        var count;

        if (!requireStage(index, "reuse")) {
            return;
        }
        response = execute(index, "GetDeviceListNum", []);
        if (!response) {
            return;
        }
        count = toInteger(response.value);
        if (count === null || count < 0) {
            halt(index, "INVALID DEVICE COUNT",
                response.call + "\n" + describeValue(response.value) +
                "\nNo device index was derived; enumeration stopped.");
            return;
        }
        if (count > MAX_DEVICES) {
            halt(index, "DEVICE COUNT LIMIT EXCEEDED",
                response.call + "\nreported=" + count + "\nlimit=" + MAX_DEVICES +
                "\nNo guessed index was used.");
            return;
        }

        state.deviceCount = count;
        state.devices = [];
        setResult(index, count === 0 ? "DEVICE COUNT RETURNED · 0" : "DEVICE COUNT RETURNED",
            response.call + "\n" + describeValue(response.value) +
            "\n\nparsed deviceCount=" + count +
            "\nIndices will be exactly 0.." + Math.max(0, count - 1) + ".");
    }

    function stageDeviceKeys(index) {
        var response;
        var key;
        var device;
        var details;

        if (!requireStage(index, "device-count") || state.deviceCount === null) {
            return;
        }
        if (state.deviceCount === 0) {
            setResult(index, "NO DEVICES · NO CALL", "deviceCount=0 · GetDevicekey was not called.");
            return;
        }

        details = [];
        for (device = 0; device < state.deviceCount; device += 1) {
            response = execute(index, "GetDevicekey", [String(device)]);
            if (!response) {
                return;
            }
            key = toInteger(response.value);
            if (key === null || key < 0) {
                halt(index, "INVALID DEVICE KEY",
                    "deviceIndex=" + device + "\n" + response.call + "\n" +
                    describeValue(response.value) + "\nNo partition call was made.");
                return;
            }
            state.devices[device] = {
                index: device,
                key: key,
                name: "",
                partitionCount: null,
                partitions: []
            };
            details.push("deviceIndex=" + device + " → deviceKey=" + key);
        }
        setResult(index, "DEVICE KEYS RETURNED", details.join("\n"));
    }

    function stageDeviceNames(index) {
        var response;
        var device;
        var details;

        if (!requireStage(index, "device-keys")) {
            return;
        }
        details = [];
        for (device = 0; device < state.devices.length; device += 1) {
            response = execute(index, "GetDeviceName", [String(state.devices[device].index)]);
            if (!response) {
                return;
            }
            if (typeof response.value !== "string") {
                halt(index, "INVALID DEVICE NAME",
                    "deviceIndex=" + state.devices[device].index + "\n" + response.call + "\n" +
                    describeValue(response.value));
                return;
            }
            state.devices[device].name = response.value;
            details.push("deviceIndex=" + state.devices[device].index +
                ' → "' + response.value + '"');
        }
        setResult(index, details.length ? "DEVICE NAMES RETURNED" : "NO DEVICES · NO CALL",
            details.length ? details.join("\n") : "deviceCount=0 · GetDeviceName was not called.");
    }

    function stagePartitionCounts(index) {
        var response;
        var count;
        var device;
        var details;

        if (!requireStage(index, "device-names")) {
            return;
        }
        details = [];
        for (device = 0; device < state.devices.length; device += 1) {
            response = execute(index, "GetPartitionNum", [String(state.devices[device].index)]);
            if (!response) {
                return;
            }
            count = toInteger(response.value);
            if (count === null || count < 0) {
                halt(index, "INVALID PARTITION COUNT",
                    "deviceIndex=" + state.devices[device].index + "\n" + response.call + "\n" +
                    describeValue(response.value) + "\nNo partition index was derived.");
                return;
            }
            if (count > MAX_PARTITIONS) {
                halt(index, "PARTITION COUNT LIMIT EXCEEDED",
                    "deviceIndex=" + state.devices[device].index + "\nreported=" + count +
                    "\nlimit=" + MAX_PARTITIONS + "\nNo guessed partition index was used.");
                return;
            }
            state.devices[device].partitionCount = count;
            details.push("deviceIndex=" + state.devices[device].index + " → partitions=" + count);
        }
        setResult(index, details.length ? "PARTITION COUNTS RETURNED" : "NO DEVICES · NO CALL",
            details.length ? details.join("\n") : "deviceCount=0 · GetPartitionNum was not called.");
    }

    function stagePartitionKeys(index) {
        var response;
        var key;
        var device;
        var partition;
        var details;

        if (!requireStage(index, "partition-counts")) {
            return;
        }
        details = [];
        for (device = 0; device < state.devices.length; device += 1) {
            for (partition = 0; partition < state.devices[device].partitionCount; partition += 1) {
                response = execute(index, "GetPartitionKey", [
                    String(state.devices[device].index),
                    String(partition)
                ]);
                if (!response) {
                    return;
                }
                key = toInteger(response.value);
                if (key === null || key < 0) {
                    halt(index, "INVALID PARTITION KEY",
                        "deviceIndex=" + state.devices[device].index +
                        "\npartitionIndex=" + partition + "\n" + response.call + "\n" +
                        describeValue(response.value) + "\nNo partition metadata call was made.");
                    return;
                }
                state.devices[device].partitions[partition] = {
                    index: partition,
                    key: key,
                    vendor: null,
                    type: null,
                    fileSystem: null,
                    totalRaw: null,
                    totalSize: null,
                    availRaw: null,
                    availSize: null,
                    mountPath: null
                };
                details.push("deviceIndex=" + state.devices[device].index +
                    " partitionIndex=" + partition + " → partitionKey=" + key);
            }
        }
        setResult(index, details.length ? "PARTITION KEYS RETURNED" : "NO PARTITIONS · NO CALL",
            details.length ? details.join("\n") : "No partition index was confirmed.");
    }

    function stagePartitionMeta(index) {
        var device;
        var partition;
        var part;
        var response;
        var parsed;
        var details;

        if (!requireStage(index, "partition-keys")) {
            return;
        }
        details = [];
        for (device = 0; device < state.devices.length; device += 1) {
            for (partition = 0; partition < state.devices[device].partitions.length; partition += 1) {
                part = state.devices[device].partitions[partition];

                response = execute(index, "GetVenderNameWithPatitionKey", [String(part.key)]);
                if (!response) {
                    return;
                }
                if (typeof response.value !== "string") {
                    halt(index, "INVALID VENDOR NAME", response.call + "\n" + describeValue(response.value));
                    return;
                }
                part.vendor = response.value;

                response = execute(index, "GetDeviceTypeWithPatitionKey", [String(part.key)]);
                if (!response) {
                    return;
                }
                parsed = toInteger(response.value);
                if (parsed === null || parsed <= 0) {
                    halt(index, "INVALID PARTITION TYPE", response.call + "\n" + describeValue(response.value));
                    return;
                }
                part.type = parsed;

                response = execute(index, "GetFileSystem", [String(part.key)]);
                if (!response) {
                    return;
                }
                parsed = toInteger(response.value);
                if (parsed === null) {
                    halt(index, "INVALID FILE SYSTEM VALUE", response.call + "\n" + describeValue(response.value));
                    return;
                }
                part.fileSystem = parsed;

                response = execute(index, "GetTotalSize", [String(part.key)]);
                if (!response) {
                    return;
                }
                if (typeof response.value !== "string") {
                    halt(index, "INVALID TOTAL SIZE", response.call + "\n" + describeValue(response.value));
                    return;
                }
                part.totalRaw = response.value;
                part.totalSize = toInteger(response.value);
                if (part.totalSize === null) {
                    halt(index, "UNPARSED TOTAL SIZE", response.call + "\n" + describeValue(response.value));
                    return;
                }

                response = execute(index, "GetAvailSize", [String(part.key)]);
                if (!response) {
                    return;
                }
                if (typeof response.value !== "string") {
                    halt(index, "INVALID AVAIL SIZE", response.call + "\n" + describeValue(response.value));
                    return;
                }
                part.availRaw = response.value;
                part.availSize = toInteger(response.value);
                if (part.availSize === null) {
                    halt(index, "UNPARSED AVAIL SIZE", response.call + "\n" + describeValue(response.value));
                    return;
                }

                details.push("deviceIndex=" + state.devices[device].index +
                    " partitionIndex=" + partition + " partitionKey=" + part.key +
                    ' vendor="' + part.vendor + '" type=' + part.type +
                    " fs=" + part.fileSystem + ' total="' + part.totalRaw +
                    '" avail="' + part.availRaw + '"');
            }
        }
        setResult(index, details.length ? "PARTITION METADATA RETURNED" : "NO PARTITIONS · NO CALL",
            details.length ? details.join("\n") :
                "No confirmed partition key was available; no metadata command was called.");
    }

    function stageMountPaths(index) {
        var response;
        var device;
        var partition;
        var part;
        var details;

        if (!requireStage(index, "partition-keys")) {
            return;
        }
        if (requireStage(index, "partition-meta") === false) {
            return;
        }
        details = [];
        for (device = 0; device < state.devices.length; device += 1) {
            for (partition = 0; partition < state.devices[device].partitions.length; partition += 1) {
                part = state.devices[device].partitions[partition];
                response = execute(index, "GetMountPath", [
                    String(state.devices[device].index),
                    String(partition)
                ]);
                if (!response) {
                    return;
                }
                if (typeof response.value !== "string") {
                    halt(index, "INVALID MOUNT PATH",
                        "deviceIndex=" + state.devices[device].index +
                        "\npartitionIndex=" + partition + "\n" + response.call + "\n" +
                        describeValue(response.value));
                    return;
                }
                part.mountPath = response.value;
                details.push("deviceIndex=" + state.devices[device].index +
                    " partitionIndex=" + partition + " → " + JSON.stringify(part.mountPath));
            }
        }
        setResult(index, details.length ? "MOUNT PATHS RETURNED" : "NO PARTITIONS · NO CALL",
            details.length ? details.join("\n") :
                "No confirmed partition index was available; GetMountPath was not called.");
    }

    function buildLogLines() {
        var lines = [];
        var device;
        var partition;
        var part;
        var current;

        lines.push("CONTENTSMGR DEVICE ENUMERATION · READ-ONLY");
        lines.push("deviceCount=" + (state.deviceCount === null ? "unknown" : state.deviceCount));
        for (device = 0; device < state.devices.length; device += 1) {
            current = state.devices[device];
            lines.push("DEV index=" + current.index + " key=" + current.key +
                ' name="' + current.name + '" partitionCount=' + current.partitionCount);
            for (partition = 0; partition < current.partitions.length; partition += 1) {
                part = current.partitions[partition];
                lines.push("  PART index=" + part.index + " key=" + part.key +
                    ' vendor="' + part.vendor + '" type=' + part.type +
                    " fs=" + part.fileSystem +
                    ' totalRaw="' + part.totalRaw + '" totalParsed=' + part.totalSize +
                    ' availRaw="' + part.availRaw + '" availParsed=' + part.availSize +
                    ' mount="' + part.mountPath + '"');
            }
        }
        lines.push("executeCalls=" + state.callLog.length);
        for (device = 0; device < state.callLog.length; device += 1) {
            lines.push("  " + state.callLog[device]);
        }
        return lines;
    }

    function stageDiagnosticLog(index, runtime) {
        var lines;
        var detail;

        if (!requireStage(index, "mount-paths")) {
            return;
        }
        lines = buildLogLines();
        if (runtime && typeof runtime.log === "function") {
            for (detail = 0; detail < lines.length; detail += 1) {
                runtime.log("info", lines[detail], "ContentsMgrDeviceEnum");
            }
        }
        setResult(index, "DIAGNOSTIC LOG WRITTEN",
            "lines=" + lines.length + "\n" +
            "runtime.log(level='info', context='ContentsMgrDeviceEnum') called for each line." +
            "\n\n" + lines.join("\n"));
    }

    function mockResult(index) {
        setResult(index, "MOCK · NOT EXECUTED",
            "Synthetic only. Stage " + (index + 1) +
            " was not run. This screen inserts no OBJECT, opens no target and " +
            "reports no real devices in Mock Mode.");
    }

    namespace.ContentsMgrDeviceEnum = {
        reset: function (mockMode) {
            reset(!!mockMode);
        },

        getStageCount: function () {
            return STAGES.length;
        },

        getSelected: function () {
            return state.selected;
        },

        select: function (delta) {
            var count = STAGES.length;
            state.selected = (state.selected + delta + count) % count;
            return state.selected;
        },

        getStages: function () {
            var rows = [];
            var index;

            for (index = 0; index < STAGES.length; index += 1) {
                rows.push({
                    id: STAGES[index].id,
                    title: STAGES[index].title,
                    note: STAGES[index].note,
                    status: state.results[index] ? state.results[index].status : "NOT RUN",
                    details: state.results[index] ? state.results[index].details : "",
                    selected: index === state.selected
                });
            }
            return rows;
        },

        getDevices: function () {
            return state.devices;
        },

        getDeviceCount: function () {
            return state.deviceCount;
        },

        getCallLog: function () {
            return state.callLog;
        },

        getLogLines: function () {
            return buildLogLines();
        },

        isHalted: function () {
            return state.halted;
        },

        run: function (index, mockMode, onUpdate, runtime) {
            var stage;

            if (index < 0 || index >= STAGES.length) {
                return null;
            }
            if (mockMode) {
                mockResult(index);
                if (onUpdate) {
                    onUpdate();
                }
                return state.results[index];
            }

            stage = STAGES[index];
            if (stage.id === "reuse") {
                reuseStage0(index, runtime);
            } else if (stage.id === "device-count") {
                stageDeviceCount(index);
            } else if (stage.id === "device-keys") {
                stageDeviceKeys(index);
            } else if (stage.id === "device-names") {
                stageDeviceNames(index);
            } else if (stage.id === "partition-counts") {
                stagePartitionCounts(index);
            } else if (stage.id === "partition-keys") {
                stagePartitionKeys(index);
            } else if (stage.id === "partition-meta") {
                stagePartitionMeta(index);
            } else if (stage.id === "mount-paths") {
                stageMountPaths(index);
            } else if (stage.id === "diagnostic-log") {
                stageDiagnosticLog(index, runtime);
            }
            if (onUpdate) {
                onUpdate();
            }
            return state.results[index];
        }
    };

}(Svyatogor.Runtime));
