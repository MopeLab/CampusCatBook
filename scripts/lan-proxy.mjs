import http from "node:http";
import os from "node:os";

const ip = process.env.LAN_IP;
const addresses = Object.values(os.networkInterfaces()).flat();
if (
  !addresses.some(
    (a) => a?.family === "IPv4" && a.address === ip && !a.internal,
  )
)
  throw Error("请将 LAN_IP 设为本机局域网网卡的 IPv4 地址");

http
  .createServer((req, res) => {
    if (
      !["GET", "HEAD"].includes(req.method) ||
      !req.url.startsWith("/api/v1/")
    ) {
      res.writeHead(404).end();
      return;
    }
    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port: 18090,
        path: req.url,
        method: req.method,
        headers: req.headers["if-none-match"]
          ? { "if-none-match": req.headers["if-none-match"] }
          : {},
      },
      (reply) => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
        reply.on("error", () => res.destroy());
      },
    );
    res.on("close", () => upstream.destroy());
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    upstream.end();
  })
  .listen(8090, ip, () =>
    console.log("局域网图鉴 API　http://" + ip + ":8090/api/v1"),
  );
