# Sources used for the Samsung UE32ES6307 diagnostic report

All URLs retrieved on 2026-11-27. Claims in the report marked "гипотеза" are not
confirmed by these sources for this exact device.

## Device / protocol observations (local, primary evidence)

| File | What it contains |
|---|---|
| `raw/00_environment.txt` | host, nmap version, interfaces, route |
| `raw/01_ping_arp.txt` | ping, neighbor/ARP, traceroute |
| `nmap/nmap_top1000.*` | top-1000 TCP scan |
| `nmap/nmap_fulltcp.*` | full 1-65535 TCP scan |
| `nmap/nmap_versions_known.*` | -sV on 80/443/3697/7676/9090 |
| `nmap/nmap_versions_special.txt` | -sV on 6000/3697/55000/55001 |
| `nmap/nmap_os.stdout.txt` | failed OS fingerprint (no root) |
| `http/index.tsv`, `http/port_*/`, `https/port_443/` | separated headers and bodies |
| `raw/raw_socket_probes.txt` | raw protocol bytes on 443/9090/7676/55000/3697 |
| `raw/raw_banners.txt` | passive banner reads |
| `upnp/ssdp_discovery.txt` | SSDP M-SEARCH responses |
| `upnp/smp_*.headers.txt`, `upnp/smp_*.body.xml` | device descriptions |
| `upnp/scpd_smp_*.body.xml` | SCPD service definitions |
| `upnp/parsed_summary.txt` | parsed devices, services, actions |
| `upnp/user_agent_test.txt`, `upnp/curl_401_debug.txt` | 401 vs 200 investigation |
| `upnp/dial_wsApp.txt` | DIAL `/ws/app/` response |
| `upnp/smp4_get_retry.txt` | failed GET on `/smp_4_` |
| `raw/dns_and_404body.txt` | reverse DNS failures, 404 body |

## External documentation

1. SamyGO Wiki — Samsung TV network remote control protocol
   http://wiki.samygo.tv/index.php?title=Samsung_TV_network_remote_control_protocol
   - Port 55000 is used for network remote control; requires an authentication
     datagram; TV answers granted/denied/waiting; access valid for current TCP
     session only; key codes are separate datagrams after auth.
   - Example nmap output on another Samsung TV also shows 55000 and 55001 open.

2. SamyGO Wiki — How to install custom widgets to TV
   http://wiki.samygo.tv/index.php?title=How_to_install_custom_widgets_to_TV
   - Local HTTP server + `widgetlist.xml` + ZIP widget archive; developer account
     named `develop`; widget synchronization from Smart Hub settings.
   - Page explicitly covers B/C/D series; it is older documentation.

3. Samsung Developers — Smart TV Legacy Platform overview
   https://developer.samsung.com/smarttv/legacy/overview.html
   - WebKit engine for 2012-2014 TVs; SDK 3.5 emulator for the 2012 platform.
   - A JavaScript app requires at least `index.html` and `config.xml`.
   - "Application API" enables TV functions such as volume control and channel
     change from JavaScript.
   - Copying an app from USB works only on the 2012 platform.
   - AllShare/Convergence are REST/UPnP based.

4. Samsung Developers — Legacy API references
   https://developer.samsung.com/smarttv/legacy/api-references.html

5. Home Assistant — Samsung Smart TV integration
   https://www.home-assistant.io/integrations/samsungtv/
   - Uses REST API, WebSocket, or the legacy remote connection depending on model.
   - Power on attempts Wake-on-LAN if MAC known and WOL enabled on the TV.
   - If TV supports UPnP, volume/mute state can be pushed by UPnP events.
   - Subnet/VLAN restrictions apply to WebSocket connections.
   - Tizen / WebSocket models are 2016 and later.

6. openHAB — Samsung TV binding
   https://www.openhab.org/addons/bindings/samsungtv/
   - Pre-2016 TVs use the *Legacy* protocol, likely port 55000; >2016 use
     WebSocket 8001 / secure WebSocket 8002.
   - Discovery via UPnP; channels include volume, mute, sourceName, sourceId,
     channel, programTitle, channelName, keyCode, power.
   - Wake-on-LAN "does not work on TV's <2016".
   - Remote connection must be accepted on the TV within 30 seconds.

7. Gabriel Urdhr — DNS rebinding vulnerability in Samsung SmartTV UPnP
   https://www.gabriel.urdhr.fr/2021/03/22/samsung-tv-upnp-dns-rebinding/
   - Documents SOAP POST to `/smp_4_` for `RunBrowser` and
     `GetCurrentMainTVChannel` on `urn:samsung.com:service:MainTVAgent2:1`,
     including an example response format for `CurrentChannel`.
   - Used only to interpret the SCPD/control URLs, not to send any action.

8. Nmap service probe database (local file)
   `/usr/share/nmap/nmap-service-probes`
   - Line ~9673: exact header match `HTTP/1.0 200 OK / Content-type:
     application/octet-stream / Cache-Control: no-cache` → labelled
     "Samsung UE55D7000 TV http config". This is a generic response fingerprint,
     not a model query.
   - Line ~9960: `Server: Swift1.0` 404 → "Samsung Swift httpd 1.0".
   - Line ~11826: UPnP 400 with empty Content-Type → "AllShare UPnP", OS "Bada".
     This explains the false Bada OS hint.

9. IEEE OUI databases (local files)
   `/usr/share/nmap/nmap-mac-prefixes` → `F47B5E Samsung Electronics`
   `/usr/share/hwdata/oui.txt` → `F4-7B-5E (hex) Samsung Electronics Co.,Ltd`

10. Firmware naming reference (secondary, community/driver site)
    https://drivers.softpedia.com/get/TV-HDTV-Projectors/Samsung/Samsung-UE37ES6300U-SMART-TV-Firmware-TMST10PDEUC10300.shtml
    - Another ES6xxx model uses a `T-MST10PDEUC-...` firmware string, consistent
      with the user-provided `T-MST10PDEUC-2007.0` for an E-series MST10 TV.
      This is a naming consistency check, not network confirmation.

11. Frida issue (community) — https://github.com/frida/frida/issues/2883
    - Refers to Samsung Smart TV OS "Orsay" as Linux on ARM. Community naming only.
