import sys,os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
root=Path(sys.argv[1]).resolve()
assert root.name=="_site" and (root/"404.html").is_file()
class Site(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def list_directory(self, path):
        self.send_error(404)
    def send_error(self,status,*args):
        if status!=404:
            return super().send_error(status,*args)
        body=(root/"404.html").read_bytes()
        self.send_response(404)
        self.send_header("Content-Type","text/html; charset=utf-8")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        if self.command!="HEAD":
            self.wfile.write(body)
server=ThreadingHTTPServer(("127.0.0.1",int(sys.argv[2])),partial(Site,directory=str(root)))
print("Local production check",root,server.server_address,flush=True)
server.serve_forever()
