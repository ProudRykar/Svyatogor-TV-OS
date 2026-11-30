# VK Music Companion Service — Stage 0

This is a local, read-only Stage 0 service. It is not a VK Music client and it
does not contain a VK catalog implementation.

## Why it is Stage 0 only

The current official VK API method catalog does not publish `audio.get`,
`audio.search`, playlist or stream methods for a third-party application. The
old `audio.*` documentation pages are no longer available. Using the internal
API of the official VK Music client would require bypassing access controls,
subscription rules or DRM and is explicitly out of scope. Therefore this
service returns `501 CATALOG_UNAVAILABLE` for every `/api/music/*` request and
`501 AUTH_NOT_IMPLEMENTED` for authorization actions.

It does not:

- ask for a VK password;
- store a VK token, code or secret;
- contact VK;
- log a full request target containing an OAuth `code`;
- return simulated search, library or playlist results;
- download or distribute music.

## Run

From the repository root:

```sh
python3 companion/vk_music_companion.py
```

Default bind is `127.0.0.1:8765`. To let the TV reach it on the LAN:

```sh
VK_MUSIC_HOST=0.0.0.0 python3 companion/vk_music_companion.py
```

Environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `VK_MUSIC_HOST` | `127.0.0.1` | Bind address |
| `VK_MUSIC_PORT` | `8765` | Bind port |
| `VK_MUSIC_AUDIO_DIR` | `tv/shell/orsay/assets/audio` | Directory with generated test tones |
| `VK_MUSIC_ALLOWED_ORIGINS` | local origins plus `null` | Comma-separated CORS allow-list |

Remove `null` from `VK_MUSIC_ALLOWED_ORIGINS` if a widget `file:` origin must not
be allowed. A request with an `Origin` header that is not on the list gets `403`.

## Endpoints

| Method | Path | Stage 0 behavior |
|---|---|---|
| `GET` | `/api/health` | `200` with stage/catalog/auth status |
| `GET` | `/api/auth/status` | `200` with `NOT_IMPLEMENTED` |
| `GET` | `/api/auth/login` | `501 AUTH_NOT_IMPLEMENTED` |
| `GET` | `/api/auth/callback` | `501 AUTH_NOT_IMPLEMENTED`; no code is read |
| `POST` | `/api/auth/logout` | `501 AUTH_NOT_IMPLEMENTED` |
| `GET` | `/api/music/*` | `501 CATALOG_UNAVAILABLE` |
| `GET` / `HEAD` | `/audio/<name>` | Rights-cleared generated tone, optional single `Range` |
| `OPTIONS` | any path | CORS preflight only |

## Test on the PC

```sh
python3 -m unittest discover -s tests/companion -v
python3 -m py_compile companion/vk_music_companion.py
```

The test suite starts the real service on an ephemeral loopback port and checks
health, explicit 501 responses, CORS rejection, audio GET and a `206` range
response. It never calls VK.
