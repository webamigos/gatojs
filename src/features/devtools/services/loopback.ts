export function isLoopbackRequest(headers: Headers): boolean {
  const host = String(headers.get("host"));
  const peer = String(headers.get("x-forwarded-for"));
  const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
  const loopbackPeers = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  return loopbackHost.test(host) && loopbackPeers.includes(peer);
}
