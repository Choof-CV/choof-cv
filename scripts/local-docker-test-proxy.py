import select
import socket
import socketserver

# Loopback-only test helper, forwarding the existing WSL Docker socket.
class Forward(socketserver.BaseRequestHandler):
    def handle(self):
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as upstream:
            upstream.connect('/var/run/docker.sock')
            streams = [self.request, upstream]
            while True:
                ready, _, _ = select.select(streams, [], [])
                for stream in ready:
                    data = stream.recv(65536)
                    if not data:
                        return
                    target = upstream if stream is self.request else self.request
                    target.sendall(data)

class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

with Server(('127.0.0.1', 23755), Forward) as server:
    print('Local disposable-test Docker proxy ready on loopback:23755', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
