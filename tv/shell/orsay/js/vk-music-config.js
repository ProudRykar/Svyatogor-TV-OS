/*
 * Svyatogor TV OS - VK Music Stage 0 configuration.
 *
 * ES5 only. This file contains no secret and no VK token. Set baseUrl to the
 * companion service address before building a widget for the physical TV, or
 * override it with ?companion=http://<host>:8765 for local QA.
 *
 * Leave baseUrl empty to keep every network probe closed. The widget never
 * contacts VK and never calls the companion service on page load.
 */
var SvyatogorVkMusicConfig = {
    baseUrl: "",
    audioFiles: [
        {id: "wav", name: "WAV · PCM 16-bit", file: "tone-wav.wav", mime: "audio/wav"},
        {id: "mp3", name: "MP3 · 128 kbps", file: "tone-mp3.mp3", mime: "audio/mpeg"},
        {id: "aac", name: "AAC · MP4 container", file: "tone-aac.m4a", mime: "audio/mp4"}
    ]
};
