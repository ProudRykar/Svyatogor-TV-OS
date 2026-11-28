import socket, time, datetime
TARGET="192.168.88.249"
LOCAL="192.168.88.254"
MCAST="239.255.255.250"
PORT=1900
st_list=["ssdp:all", "upnp:rootdevice"]
s=socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(LOCAL))
s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
s.bind((LOCAL, 0))
print("SSDP discovery started", datetime.datetime.now().isoformat())
for st in st_list:
    msg=("M-SEARCH * HTTP/1.1\r\nHOST: %s:%d\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: %s\r\n\r\n" % (MCAST,PORT,st)).encode()
    print("--- SENDING ST:", st)
    s.sendto(msg,(MCAST,PORT))
    s.sendto(msg,(TARGET,PORT))  # unicast directly to the TV only
    time.sleep(2)
s.settimeout(5)
end=time.time()+5
seen=0
while time.time()<end:
    try:
        data,addr=s.recvfrom(8192)
        seen+=1
        print("--- RESPONSE from",addr,"---")
        print(data.decode(errors="replace"))
    except socket.timeout:
        break
print("responses:",seen)
