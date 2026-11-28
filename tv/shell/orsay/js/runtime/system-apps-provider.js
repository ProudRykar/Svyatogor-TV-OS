/*
 * Svyatogor TV OS - read-only system apps and native media discovery provider.
 *
 * ES5 only. This module never launches an application, never calls SEF
 * Open()/Execute(), never sends Legacy KEY_*, DIAL /run or SOAP Set*. It only
 * records candidates with a real published source and checks whether native
 * objects/methods are exposed in the current widget document. Presence here is
 * NOT a claim that a method works on UE32ES6307. Manual launch of the only
 * device-confirmed app stays in ExternalAppsProvider; this provider does not
 * duplicate that guarded call.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var CANDIDATES = [
        {
            id: "browser-example",
            appId: "29_fullbrowser",
            name: "Samsung Full Browser",
            purpose: "Открыть http://www.google.com в системном браузере",
            category: "CONFIRMED",
            source: "StackOverflow 2013 community example; физический тест Stage 10.1 " +
                "на UE32ES6307 / T-MST10PDEUC-2007.0",
            compatibility: "Подтверждено на целевом устройстве",
            likelihood: "CONFIRMED_ON_DEVICE",
            constraints: "runSearchWidget() меняет состояние ТВ; запуск только после ENTER " +
                "и повторного подтверждения на диагностической странице",
            launchable: true
        },
        {
            id: "allshare-community",
            appId: "36_allshare",
            name: "AllShare Play / Samsung Link",
            purpose: "Медиа-встроенное приложение Samsung (AllShare Play / Samsung Link)",
            category: "UNVERIFIED",
            source: "SamyGO forum thread 9306, пример реального " +
                "/mtd_rwcommon/common/WidgetMgr/info.xml: widget id=\"36_allshare\"",
            compatibility: "Legacy D/E/F/H community evidence; E-series test reported",
            likelihood: "UNVERIFIED_ON_UE32ES6307",
            constraints: "Нет официального appID и нет подтверждения runSearchWidget() на этом ТВ. " +
                "Требуется установленный виджет. Автоматический запуск запрещён.",
            launchable: false
        },
        {
            id: "youtube-community",
            appId: "111299001912",
            name: "YouTube (legacy)",
            purpose: "Классический YouTube-виджет Samsung",
            category: "UNVERIFIED",
            source: "openHAB Samsung TV binding и SamyGO D-series thread 11804: " +
                "appId 111299001912",
            compatibility: "Legacy pre-Tizen ID family",
            likelihood: "LOW · сервис мог быть отключён после 2017 года",
            constraints: "Нет подтверждения на UE32ES6307; аккаунт/сеть и присутствие виджета " +
                "не проверены. Запуск отключён.",
            launchable: false
        }
    ];

    var NATIVE_FEATURES = [
        {
            id: "cimageviewer",
            label: "CImageViewer.js",
            value: "$MANAGER_WIDGET/Common/API/CImageViewer.js",
            source: "Samsung Legacy API: CImageViewer Module.pdf (2011-2014 models)"
        },
        {
            id: "cimageviewer-methods",
            label: "CImageViewer methods",
            value: "play · show · stop · clearScreen · hide · destroy · setFrameArea",
            source: "Samsung Legacy API: CImageViewer Module.pdf"
        },
        {
            id: "webapis-imageview",
            label: "webapis.imageview",
            value: "getImageView",
            source: "Samsung Legacy API: imageview_151.pdf"
        },
        {
            id: "sf-imageviewer",
            label: "sf.service.ImageViewer",
            value: "InitPlayer · StartPlayback · Play · Stop · Pause · Resume · SetDisplayArea",
            source: "Samsung Legacy API: sf.service.ImageViewer.pdf"
        },
        {
            id: "player",
            label: "Player / VideoPlayer",
            value: "window.Player · sf.service.VideoPlayer · webapis.avplay",
            source: "Samsung Legacy API: PLAYER_172.pdf, SF.SERVICE.VIDEOPLAYER.pdf, AVPLAY.pdf"
        },
        {
            id: "display",
            label: "Display / TV Window / PIG",
            value: "webapis.tv.window · sf.service.PIG · SCREEN · DisplayControl",
            source: "Samsung Legacy API: TV.WINDOW.pdf, SF.SERVICE.PIG.pdf, SCREEN.pdf, DISPLAYCONTROL.pdf"
        }
    ];

    function readPath(root, parts) {
        var value = root;
        var i;

        for (i = 0; i < parts.length; i += 1) {
            if (!value) {
                return null;
            }
            value = value[parts[i]];
        }
        return typeof value === "undefined" ? null : value;
    }

    function methodNames(object, names) {
        var count = 0;
        var i;

        if (!object) {
            return {present: false, count: 0};
        }
        for (i = 0; i < names.length; i += 1) {
            if (typeof object[names[i]] === "function") {
                count += 1;
            }
        }
        return {present: true, count: count};
    }

    function featureResult(feature, present, count, note) {
        return {
            id: feature.id,
            label: feature.label,
            value: feature.value,
            source: feature.source,
            status: present ? "PRESENT" : "NOT_PRESENT",
            count: count,
            note: note
        };
    }

    function inspectFeature(feature) {
        var names;
        var result;
        var display;

        if (feature.id === "cimageviewer") {
            return featureResult(feature, typeof window.CImageViewer === "function", 0,
                "Constructor presence only; no image was displayed");
        }
        if (feature.id === "cimageviewer-methods") {
            names = ["play", "show", "stop", "clearScreen", "hide", "destroy", "setFrameArea"];
            result = methodNames(typeof window.CImageViewer === "function" ?
                window.CImageViewer.prototype : null, names);
            return featureResult(feature, result.present && result.count > 0, result.count,
                "Method presence only; CImageViewer requires media source and is not called");
        }
        if (feature.id === "webapis-imageview") {
            result = methodNames(readPath(window, ["webapis", "imageview"]), ["getImageView"]);
            return featureResult(feature, result.count > 0, result.count,
                "Read-only presence check; getImageView was not called");
        }
        if (feature.id === "sf-imageviewer") {
            names = ["InitPlayer", "StartPlayback", "Play", "Stop", "Pause", "Resume", "SetDisplayArea"];
            result = methodNames(readPath(window, ["sf", "service", "ImageViewer"]), names);
            return featureResult(feature, result.present && result.count > 0, result.count,
                "Method presence only; playback was not started");
        }
        if (feature.id === "player") {
            display = {
                player: typeof window.Player !== "undefined",
                videoPlayer: !!readPath(window, ["sf", "service", "VideoPlayer"]),
                avplay: !!readPath(window, ["webapis", "avplay"])
            };
            return featureResult(feature, display.player || display.videoPlayer || display.avplay,
                (display.player ? 1 : 0) + (display.videoPlayer ? 1 : 0) + (display.avplay ? 1 : 0),
                "Presence only; SEF Open()/Execute() and playback are not used");
        }
        display = {
            tvWindow: !!readPath(window, ["webapis", "tv", "window"]),
            pig: !!readPath(window, ["sf", "service", "PIG"]),
            screen: !!readPath(window, ["webapis", "screen"]) ||
                !!readPath(window, ["sf", "service", "Screen"]),
            displayControl: !!readPath(window, ["sf", "service", "DisplayControl"]) ||
                !!readPath(window, ["webapis", "displaycontrol"])
        };
        return featureResult(feature, display.tvWindow || display.pig || display.screen ||
            display.displayControl,
            (display.tvWindow ? 1 : 0) + (display.pig ? 1 : 0) + (display.screen ? 1 : 0) +
                (display.displayControl ? 1 : 0),
            "Presence only; display overlays and source changes are not used");
    }

    var SystemAppsProvider = {
        CANDIDATES: CANDIDATES,
        NATIVE_FEATURES: NATIVE_FEATURES,

        getCandidates: function () {
            var list = [];
            var i;
            var item;

            for (i = 0; i < CANDIDATES.length; i += 1) {
                item = CANDIDATES[i];
                list.push({
                    id: item.id,
                    appId: item.appId,
                    name: item.name,
                    purpose: item.purpose,
                    category: item.category,
                    source: item.source,
                    compatibility: item.compatibility,
                    likelihood: item.likelihood,
                    constraints: item.constraints,
                    launchable: item.launchable
                });
            }
            return list;
        },

        inspect: function (mockMode) {
            var features = [];
            var i;

            for (i = 0; i < NATIVE_FEATURES.length; i += 1) {
                if (mockMode === true) {
                    features.push({
                        id: NATIVE_FEATURES[i].id,
                        label: NATIVE_FEATURES[i].label,
                        value: NATIVE_FEATURES[i].value,
                        source: NATIVE_FEATURES[i].source,
                        status: "NOT_PROBED",
                        count: 0,
                        note: "Mock Mode does not probe native TV objects"
                    });
                } else {
                    features.push(inspectFeature(NATIVE_FEATURES[i]));
                }
            }
            return {
                mockMode: mockMode === true,
                features: features,
                note: mockMode === true ? "MOCK · NO NATIVE API PROBE" :
                    "READ-ONLY PRESENCE CHECK · NO NATIVE METHOD WAS CALLED"
            };
        },

        getManualScenario: function () {
            return {
                title: "CImageViewer JPEG (ручной тест)",
                api: "new CImageViewer('SvyatogorTest')",
                setup: "setFrameArea(0, 0, 960, 540);",
                call: "play('$WIDGET/assets/imageviewer-test.jpg', 960, 540); show();",
                cleanup: "stop(); clearScreen(); hide(); destroy();",
                constraint: "Для CImageViewer нужен источник TV = Media (<srcctl>y</srcctl> " +
                    "или TVMW SetMediaSource). Это изменение состояния ТВ, поэтому сценарий " +
                    "не выполняется автоматически и не вызывается этим виджетом.",
                source: "Samsung Legacy API: CImageViewer Module.pdf"
            };
        }
    };

    namespace.SystemAppsProvider = SystemAppsProvider;
}(Svyatogor.Runtime));
