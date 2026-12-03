# Client for Blender's official MCP add-on (null-byte delimited JSON).
# Usage: python bl.py exec file.py   |   python bl.py code "python source"
import json, socket, sys
def run(code, timeout=900):
    s = socket.create_connection(("127.0.0.1", 9876), timeout=timeout)
    s.sendall((json.dumps({"type": "execute", "code": code, "strict_json": False}) + "\0").encode())
    buf = b""
    while b"\0" not in buf:
        c = s.recv(1 << 16)
        if not c: break
        buf += c
    s.close()
    return json.loads(buf.split(b"\0")[0].decode("utf-8"))
src = open(sys.argv[2], encoding="utf-8").read() if sys.argv[1] == "exec" else sys.argv[2]
r = run(src)
out = json.dumps(r, indent=1)
print(out[:20000])
