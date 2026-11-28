/*
 * Svyatogor TV OS - Orsay Runtime
 * device-data.js - read-only device facts and provenance.
 *
 * ES5 only. No network, no SEF Open()/Execute(), no Legacy KEY_* commands,
 * no SOAP Set*, no DIAL POST /run, no state changes. Values marked as a
 * snapshot were obtained from the TV itself by the external read-only UPnP /
 * SOAP diagnostic and are labelled with their capture time. Live values are
 * read only through webapis.tv.info when that documented API is detected.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    /*
     * Captured 2026-11-28T02:08:01+03:00 by read-only GET/POST against
     * http://192.168.88.249:7676. No TV state was changed during capture.
     */
    var SNAPSHOT = {
        capturedAt: "2026-11-28T02:08:01+03:00",
        model: {value: "UE32ES6307", id: "0"},
        friendlyName: "[TV]UE32ES6307",
        manufacturer: "Samsung Electronics",
        productCap: "Resolution:1280X720,ImageZoom,ImageRotate,Y2012,IMPROVEAUTH",
        currentSource: {type: "TV", id: "0"},
        sources: [
            {label: "TV", sourceType: "TV", id: "0", connected: true},
            {label: "SCART", sourceType: "SCART", id: "71", connected: true},
            {label: "HDMI 1 / DVI", sourceType: "HDMI1/DVI", id: "67", connected: false},
            {label: "HDMI 2", sourceType: "HDMI2", id: "68", connected: false},
            {label: "HDMI 3", sourceType: "HDMI3", id: "69", connected: false},
            {label: "AV", sourceType: "AV", id: "55", connected: false},
            {label: "COMPONENT", sourceType: "COMPONENT", id: "61", connected: false}
        ],
        media: {
            state: "NO_MEDIA_PRESENT",
            status: "OK",
            speed: "1",
            source: "UPnP SOAP AVTransport.GetTransportInfo /smp_26_ [read-only, captured]"
        }
    };

    function param(value, available, source, confidence, freshness, status) {
        return {
            value: available ? value : null,
            display: available ? String(value) : status,
            available: !!available,
            source: String(source),
            confidence: String(confidence),
            freshness: String(freshness),
            status: String(status)
        };
    }

    function liveRead(runtime, method) {
        var read;
        if (runtime && typeof runtime.readNativeInfo === "function") {
            read = runtime.readNativeInfo(method);
            return {
                value: read.available ? read.value : null,
                available: !!read.available,
                status: read.status || "ERROR",
                detail: read.detail || "",
                source: read.source + (read.status !== "SUCCESS" ?
                    " · " + read.status : "")
            };
        }
        return {value: null, available: false, status: "UNSUPPORTED",
            detail: "Runtime.readNativeInfo unavailable",
            source: "Runtime native read unavailable"};
    }

    function mockParam(value, source) {
        return param("[MOCK] " + value, true, "Mock Mode · " + source,
            "mock-demo", "demo", "MOCK");
    }

    function mockData() {
        return {
            model: mockParam("UE32ES6307", "demo device identity"),
            productCode: mockParam("N/A", "demo product code"),
            firmware: mockParam("2007.0", "demo firmware"),
            country: mockParam("RU", "demo country"),
            timeZone: mockParam("3", "demo timezone"),
            language: mockParam("0", "demo language"),
            version: mockParam("Tizen 2.4", "demo platform version"),
            epochTime: mockParam("1500000000", "demo system time"),
            currentSource: mockParam("HDMI 2", "demo source"),
            sources: {
                value: [
                    {label: "TV", id: "0", connected: false, current: false},
                    {label: "SCART", id: "71", connected: false, current: false},
                    {label: "HDMI 1 / DVI", id: "67", connected: false, current: false},
                    {label: "HDMI 2", id: "68", connected: true, current: true},
                    {label: "HDMI 3", id: "69", connected: false, current: false},
                    {label: "AV", id: "55", connected: false, current: false},
                    {label: "COMPONENT", id: "61", connected: false, current: false}
                ],
                display: "[MOCK] 7 sources",
                available: true,
                source: "Mock Mode · demo source list",
                confidence: "mock-demo",
                freshness: "demo",
                status: "MOCK"
            },
            apps: {
                value: null,
                display: "[MOCK] приложения",
                available: true,
                source: "Mock Mode · demo application list",
                confidence: "mock-demo",
                freshness: "demo",
                status: "MOCK"
            },
            media: {
                value: {state: "NO_MEDIA_PRESENT", status: "OK", speed: "1"},
                display: "[MOCK] NO_MEDIA_PRESENT",
                available: true,
                source: "Mock Mode · demo media state",
                confidence: "mock-demo",
                freshness: "demo",
                status: "MOCK"
            }
        };
    }

    function apiStatus(runtime, mockMode) {
        var summary = null;
        var availableCount = 0;
        var total = 0;

        if (mockMode) {
            return {
                value: null,
                display: "MOCK · 3 / 10",
                available: true,
                source: "Mock Mode · demo API summary",
                confidence: "mock-demo",
                freshness: "demo",
                status: "MOCK"
            };
        }
        if (runtime && runtime.registry && typeof runtime.registry.getSummary === "function") {
            summary = runtime.registry.getSummary();
            availableCount = summary.available.length;
            total = summary.entries.length;
        }
        return {
            value: summary ? summary : null,
            display: availableCount + " / " + total + " ДОСТУПНО",
            available: !!summary,
            source: "APIRegistry.getSummary() [runtime-detected]",
            confidence: summary ? "live-device" : "unavailable",
            freshness: "live",
            status: summary ? "OK" : "Реестр недоступен"
        };
    }

    /**
     * Collects real device facts with explicit provenance for every value.
     */
    function collect(runtime, mockMode) {
        var liveModel;
        var liveProduct;
        var liveFirmware;
        var liveCountry;
        var liveTimeZone;
        var liveLanguage;
        var liveVersion;
        var liveEpochTime;
        var liveDeviceId;
        var providerSource;
        var providerValue;
        var result;

        if (mockMode) {
            result = mockData();
            result.apiStatus = apiStatus(runtime, true);
            result.mock = true;
            result.capturedAt = SNAPSHOT.capturedAt;
            result.parameters = [
                {name: "Модель ТВ", value: result.model},
                {name: "Версия прошивки", value: result.firmware},
                {name: "Регион", value: result.country},
                {name: "Часовой пояс", value: result.timeZone},
                {name: "Язык", value: result.language},
                {name: "Версия платформы", value: result.version},
                {name: "Системное время", value: result.epochTime}
            ];
            return result;
        }

        liveModel = liveRead(runtime, "getModel");
        liveProduct = liveRead(runtime, "getProduct");
        liveFirmware = liveRead(runtime, "getFirmware");
        liveCountry = liveRead(runtime, "getCountry");
        liveTimeZone = liveRead(runtime, "getTimeZone");
        liveLanguage = liveRead(runtime, "getLanguage");
        liveVersion = liveRead(runtime, "getVersion");
        liveEpochTime = liveRead(runtime, "getEpochTime");
        liveDeviceId = liveRead(runtime, "getDeviceID");

        result = {
            mock: false,
            capturedAt: SNAPSHOT.capturedAt,
            model: liveModel.available ?
                param(liveModel.value, true, liveModel.source,
                    "live-device", "live", "OK") :
                param(SNAPSHOT.model.value, true,
                    "UPnP device description /smp_10_ <modelName> [read-only GET, captured " +
                    SNAPSHOT.capturedAt + "]",
                    "device-confirmed-snapshot", SNAPSHOT.capturedAt, "LAST CONFIRMED"),
            productCode: liveProduct.available ?
                param(liveProduct.value, true, liveProduct.source,
                    "live-device", "live", "OK") :
                param(null, false,
                    "webapis.tv.info.getProduct() not detected; SEF TV.GetProductCode forbidden",
                    "unavailable", "none", "НЕДОСТУПНО"),
            firmware: liveFirmware.available ?
                param(liveFirmware.value, true, liveFirmware.source,
                    "live-device", "live", "OK") :
                param(null, false,
                    "webapis.tv.info.getFirmware() not detected; SEF NNavi.GetFirmware forbidden; " +
                    "user-provided value is not device-confirmed",
                    "unavailable", "none", "НЕ ПОДТВЕРЖДЕНО"),
            country: liveCountry.available ?
                param(liveCountry.value, true, liveCountry.source,
                    "live-device", "live", "OK") :
                param(null, false, liveCountry.source + " · " + liveCountry.status,
                    "unavailable", "none", "НЕДОСТУПНО"),
            timeZone: liveTimeZone.available ?
                param(liveTimeZone.value, true, liveTimeZone.source,
                    "live-device", "live", "OK") :
                param(null, false, liveTimeZone.source + " · " + liveTimeZone.status,
                    "unavailable", "none", "НЕДОСТУПНО"),
            language: liveLanguage.available ?
                param(liveLanguage.value, true, liveLanguage.source,
                    "live-device", "live", "OK") :
                param(null, false, liveLanguage.source + " · " + liveLanguage.status,
                    "unavailable", "none", "НЕДОСТУПНО"),
            version: liveVersion.available ?
                param(liveVersion.value, true, liveVersion.source,
                    "live-device", "live", "OK") :
                param(null, false, liveVersion.source + " · " + liveVersion.status,
                    "unavailable", "none", "НЕДОСТУПНО"),
            epochTime: liveEpochTime.available ?
                param(liveEpochTime.value, true, liveEpochTime.source,
                    "live-device", "live", "OK") :
                param(null, false, liveEpochTime.source + " · " + liveEpochTime.status,
                    "unavailable", "none", "НЕДОСТУПНО"),
            currentSource: {
                value: {type: SNAPSHOT.currentSource.type, id: SNAPSHOT.currentSource.id},
                display: SNAPSHOT.currentSource.type,
                available: true,
                source: "UPnP SOAP MainTVAgent2.GetSourceList /smp_12_ [read-only, captured " +
                    SNAPSHOT.capturedAt + "]",
                confidence: "device-confirmed-snapshot",
                freshness: SNAPSHOT.capturedAt,
                status: "LAST CONFIRMED"
            },
            sources: {
                value: SNAPSHOT.sources,
                display: SNAPSHOT.sources.length + " источников",
                available: true,
                source: "UPnP SOAP MainTVAgent2.GetSourceList /smp_12_ [read-only, captured " +
                    SNAPSHOT.capturedAt + "]",
                confidence: "device-confirmed-snapshot",
                freshness: SNAPSHOT.capturedAt,
                status: "LAST CONFIRMED"
            },
            apps: {
                value: null,
                display: "Нет доступных приложений",
                available: false,
                source: "no read-only Orsay application inventory API detected",
                confidence: "unavailable",
                freshness: "none",
                status: "НЕДОСТУПНО"
            },
            media: {
                value: {state: SNAPSHOT.media.state, status: SNAPSHOT.media.status,
                        speed: SNAPSHOT.media.speed},
                display: SNAPSHOT.media.state,
                available: true,
                source: SNAPSHOT.media.source + " " + SNAPSHOT.capturedAt,
                confidence: "device-confirmed-snapshot",
                freshness: SNAPSHOT.capturedAt,
                status: "LAST CONFIRMED"
            },
            deviceId: liveDeviceId.available ?
                param(liveDeviceId.value, true, liveDeviceId.source,
                    "live-device", "live", "OK") :
                param(null, false, "webapis.tv.info.getDeviceID() not detected",
                    "unavailable", "none", "НЕДОСТУПНО")
        };

        // TVManager providers are preferred when the host registers one; this
        // keeps the snapshot as a documented fallback, not a hidden override.
        if (runtime && runtime.tv && typeof runtime.tv.getCurrentSource === "function") {
            try {
                providerValue = runtime.tv.getCurrentSource();
            } catch (error) {
                providerValue = null;
            }
            if (providerValue) {
                providerSource = "TVManager.getCurrentSource() provider [runtime-detected]";
                result.currentSource = param(providerValue, true, providerSource,
                    "live-device", "live", "OK");
            }
        }

        result.apiStatus = apiStatus(runtime, false);
        result.parameters = [
            {name: "Модель ТВ", value: result.model},
            {name: "Product Code", value: result.productCode},
            {name: "Версия прошивки", value: result.firmware},
            {name: "Регион", value: result.country},
            {name: "Часовой пояс", value: result.timeZone},
            {name: "Язык", value: result.language},
            {name: "Версия платформы", value: result.version},
            {name: "Системное время", value: result.epochTime},
            {name: "Текущий источник", value: result.currentSource},
            {name: "Список источников", value: result.sources},
            {name: "Состояние API", value: result.apiStatus},
            {name: "Приложения", value: result.apps},
            {name: "Медиасостояние", value: result.media}
        ];
        return result;
    }

    namespace.DeviceData = {
        collect: collect,
        getSnapshot: function () { return SNAPSHOT; }
    };

}(Svyatogor.Runtime));
