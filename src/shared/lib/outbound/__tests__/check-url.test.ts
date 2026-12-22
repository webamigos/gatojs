import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { checkOutboundUrl } from "../check-url";

const octet = fc.integer({ min: 0, max: 255 });

function urlWithUserInfo(userInfo: string): string {
  return ["https://", userInfo, "@", "hooks.example.com/in"].join("");
}

describe("checkOutboundUrl: accepted", () => {
  it("returns the parsed URL", () => {
    const result = checkOutboundUrl("https://hooks.example.com/in?a=1", {});

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toBeInstanceOf(URL);
      expect(result.url.href).toBe("https://hooks.example.com/in?a=1");
    }
  });

  it.each([
    ["a public IPv4 literal", "https://93.184.215.14/x"],
    ["a public IPv6 literal", "https://[2606:4700::1111]/x"],
    ["a public name with a trailing dot", "https://hooks.example.com./x"],
    [
      "localhost as a label of a public name",
      "https://localhost.example.com/x",
    ],
    ["local as a label of a public name", "https://local.example.com/x"],
    ["a name ending in localhost without a dot", "https://a.mylocalhost/x"],
    ["a name ending in local without a dot", "https://a.mylocal/x"],
    ["a name ending in internal without a dot", "https://a.myinternal/x"],
    ["a name ending in home.arpa without a dot", "https://a.myhome.arpa/x"],
  ])("%s: %s", (_case, url) => {
    expect(checkOutboundUrl(url, {}).ok).toBe(true);
  });
});

describe("checkOutboundUrl: invalid-url", () => {
  it.each([[""], ["not a url"], ["hooks.example.com/in"], ["https://"]])(
    "%j is not a URL",
    (url) => {
      expect(checkOutboundUrl(url, {})).toEqual({
        ok: false,
        problem: "invalid-url",
      });
    },
  );

  it("a URL of 2,048 characters is accepted", () => {
    const url = `https://hooks.example.com/${"a".repeat(2022)}`;

    expect(url).toHaveLength(2048);
    expect(checkOutboundUrl(url, {}).ok).toBe(true);
  });

  it("a URL of 2,049 characters is rejected", () => {
    const url = `https://hooks.example.com/${"a".repeat(2023)}`;

    expect(url).toHaveLength(2049);
    expect(checkOutboundUrl(url, {})).toEqual({
      ok: false,
      problem: "invalid-url",
    });
  });

  it("a port above 65535 is rejected", () => {
    expect(checkOutboundUrl("https://hooks.example.com:65536/x", {})).toEqual({
      ok: false,
      problem: "invalid-url",
    });
  });
});

describe("checkOutboundUrl: scheme", () => {
  it.each([
    ["http://hooks.example.com/in"],
    ["ftp://x.example.com"],
    ["wss://hooks.example.com/in"],
    ["gopher://hooks.example.com/in"],
  ])("%s is refused", (url) => {
    expect(checkOutboundUrl(url, {})).toEqual({
      ok: false,
      problem: "scheme",
    });
  });

  it("allowHttp: false refuses http", () => {
    expect(
      checkOutboundUrl("http://hooks.example.com/in", { allowHttp: false }),
    ).toEqual({ ok: false, problem: "scheme" });
  });

  it("allowHttp accepts http and still accepts https", () => {
    expect(
      checkOutboundUrl("http://hooks.example.com/in", { allowHttp: true }).ok,
    ).toBe(true);
    expect(
      checkOutboundUrl("https://hooks.example.com/in", { allowHttp: true }).ok,
    ).toBe(true);
  });

  it.each([["ftp://x.example.com"], ["ws://hooks.example.com/in"]])(
    "allowHttp does not open %s",
    (url) => {
      expect(checkOutboundUrl(url, { allowHttp: true })).toEqual({
        ok: false,
        problem: "scheme",
      });
    },
  );

  it.each([["file:///etc/passwd"], ["javascript:alert(1)"], ["data:,x"]])(
    "%s is refused",
    (url) => {
      expect(checkOutboundUrl(url, { allowHttp: true }).ok).toBe(false);
    },
  );
});

describe("checkOutboundUrl: credentials and fragment", () => {
  it.each([
    ["a user and a password", ["user", "pw"].join(":")],
    ["only a user", "user"],
    ["only a password", ["", "pw"].join(":")],
  ])("%s in the URL are refused", (_case, userInfo) => {
    expect(checkOutboundUrl(urlWithUserInfo(userInfo), {})).toEqual({
      ok: false,
      problem: "credentials",
    });
  });

  it("a public name in the user info does not hide a loopback host", () => {
    const url = ["https://hooks.example.com", "127.0.0.1/x"].join("@");

    expect(checkOutboundUrl(url, {}).ok).toBe(false);
  });

  it.each([
    ["https://hooks.example.com/in#part"],
    ["https://hooks.example.com/in#"],
  ])("%s has a fragment and is an invalid URL", (url) => {
    expect(checkOutboundUrl(url, {})).toEqual({
      ok: false,
      problem: "invalid-url",
    });
  });
});

describe("checkOutboundUrl: host names", () => {
  it.each([
    ["https://localhost/x"],
    ["https://LOCALHOST/x"],
    ["https://loc%61lhost/x"],
    ["https://localhost./x"],
    ["https://app.localhost/x"],
    ["https://app.localhost./x"],
    ["https://printer.local/x"],
    ["https://PRINTER.LOCAL/x"],
    ["https://printer.local./x"],
    ["https://db.internal/x"],
    ["https://metadata.google.internal/x"],
    ["https://metadata.google.internal./x"],
    ["https://nas.home.arpa/x"],
    ["https://nas.home.arpa./x"],
    ["https://intranet/x"],
    ["https://intranet./x"],
    ["https://intranet/x.example.com"],
    ["https://localhost../x"],
    ["https://127.0.0.1../x"],
    ["https://hooks.example.com../x"],
    ["https://hooks..example.com/x"],
    ["https://.example.com/x"],
    ["https://./x"],
  ])("%s is refused", (url) => {
    expect(checkOutboundUrl(url, {})).toEqual({ ok: false, problem: "host" });
  });

  it("allowHttp does not open localhost", () => {
    expect(checkOutboundUrl("http://localhost/x", { allowHttp: true })).toEqual(
      { ok: false, problem: "host" },
    );
  });

  it.each([
    ["https://localhost/x"],
    ["https://app.localhost/x"],
    ["https://printer.local/x"],
    ["https://db.internal/x"],
    ["https://intranet/x"],
  ])("allowPrivateNetworks does not open %s", (url) => {
    expect(checkOutboundUrl(url, { allowPrivateNetworks: true })).toEqual({
      ok: false,
      problem: "host",
    });
  });

  it("an allow list entry does not open a local name", () => {
    expect(
      checkOutboundUrl("https://printer.local/x", {
        allowedHosts: ["printer.local"],
      }),
    ).toEqual({ ok: false, problem: "host" });
  });
});

describe("checkOutboundUrl: IP literals", () => {
  it.each([
    ["loopback", "https://127.0.0.1/x"],
    ["loopback with a trailing dot", "https://127.0.0.1./x"],
    ["loopback in decimal", "https://2130706433/x"],
    ["loopback in octal", "https://0177.0.0.1/x"],
    ["loopback in hex octets", "https://0x7f.0x0.0x0.0x1/x"],
    ["loopback as one hex number", "https://0x7f000001/x"],
    ["loopback in the short form", "https://127.1/x"],
    ["loopback with full-width dots", "https://127。0。0。1/x"],
    ["metadata", "https://169.254.169.254/latest/meta-data"],
    ["metadata in decimal", "https://2852039166/x"],
    ["metadata in hex", "https://0xa9fea9fe/x"],
    ["metadata in octal", "https://0251.0376.0251.0376/x"],
    ["unspecified", "https://0.0.0.0/x"],
    ["unspecified as a single zero", "https://0/x"],
    ["private 10.0.0.0/8", "https://10.0.0.5/x"],
    ["private 172.16.0.0/12", "https://172.16.0.1/x"],
    ["private 192.168.0.0/16", "https://192.168.0.1/x"],
    ["IPv6 loopback", "https://[::1]/x"],
    ["IPv6 loopback in full", "https://[0:0:0:0:0:0:0:1]/x"],
    ["IPv6 unspecified", "https://[::]/x"],
    ["IPv6 unique local", "https://[FD00::1]/x"],
    ["IPv6 link-local", "https://[fe80::1]/x"],
    ["mapped loopback", "https://[::ffff:127.0.0.1]/x"],
    ["mapped metadata", "https://[::FFFF:A9FE:A9FE]/x"],
    ["NAT64 metadata", "https://[64:ff9b::a9fe:a9fe]/x"],
  ])("%s, %s is refused", (_form, url) => {
    expect(checkOutboundUrl(url, {})).toEqual({ ok: false, problem: "host" });
  });

  it.each([
    ["https://127.0.0.1/x"],
    ["https://2130706433/x"],
    ["https://169.254.169.254/x"],
    ["https://[::1]/x"],
    ["https://[::ffff:a9fe:a9fe]/x"],
  ])("allowHttp and allowPrivateNetworks together keep %s refused", (url) => {
    expect(
      checkOutboundUrl(url, { allowHttp: true, allowPrivateNetworks: true }),
    ).toEqual({ ok: false, problem: "host" });
  });

  it.each([
    ["https://10.0.0.5/x"],
    ["https://172.16.0.1/x"],
    ["https://192.168.0.1/x"],
    ["https://100.64.0.1/x"],
    ["https://[fd00::1]/x"],
  ])("allowPrivateNetworks accepts the private literal %s", (url) => {
    expect(checkOutboundUrl(url, { allowPrivateNetworks: true }).ok).toBe(true);
  });

  it.each([
    ["https://[fd00:ec2::254]/x"],
    ["https://100.100.100.200/x"],
    ["https://168.63.129.16/x"],
    ["https://[::ffff:100.100.100.200]/x"],
    ["https://[fec0::1]/x"],
  ])("%s is refused, also with allowPrivateNetworks", (url) => {
    expect(checkOutboundUrl(url, {})).toEqual({ ok: false, problem: "host" });
    expect(checkOutboundUrl(url, { allowPrivateNetworks: true })).toEqual({
      ok: false,
      problem: "host",
    });
  });

  it("allowHttp alone keeps a private literal refused", () => {
    expect(checkOutboundUrl("http://10.0.0.5/x", { allowHttp: true })).toEqual({
      ok: false,
      problem: "host",
    });
  });

  test.prop([octet, octet, octet])(
    "no 10.0.0.0/8 literal is accepted",
    (b, c, d) => {
      expect(checkOutboundUrl(`https://10.${b}.${c}.${d}/x`, {})).toEqual({
        ok: false,
        problem: "host",
      });
    },
  );
});

describe("checkOutboundUrl: ports", () => {
  it.each([
    ["https://hooks.example.com:443/x"],
    ["https://hooks.example.com:1024/x"],
    ["https://hooks.example.com:8079/x"],
    ["https://hooks.example.com:8081/x"],
    ["https://hooks.example.com:8443/x"],
    ["https://hooks.example.com:65535/x"],
  ])("%s is accepted", (url) => {
    expect(checkOutboundUrl(url, {}).ok).toBe(true);
  });

  it.each([
    ["https://hooks.example.com:0/x"],
    ["https://hooks.example.com:22/x"],
    ["https://hooks.example.com:80/x"],
    ["https://hooks.example.com:442/x"],
    ["https://hooks.example.com:444/x"],
    ["https://hooks.example.com:1023/x"],
    ["https://hooks.example.com:8080/x"],
  ])("%s is refused", (url) => {
    expect(checkOutboundUrl(url, {})).toEqual({ ok: false, problem: "port" });
  });

  it.each([
    ["https://hooks.example.com:80/x"],
    ["https://hooks.example.com:8080/x"],
  ])("%s stays refused with allowHttp", (url) => {
    expect(checkOutboundUrl(url, { allowHttp: true })).toEqual({
      ok: false,
      problem: "port",
    });
  });

  it.each([
    ["http://hooks.example.com:80/x"],
    ["http://hooks.example.com:8080/x"],
    ["http://hooks.example.com:3000/x"],
  ])("allowHttp accepts %s", (url) => {
    expect(checkOutboundUrl(url, { allowHttp: true }).ok).toBe(true);
  });

  it.each([
    ["http://hooks.example.com:22/x"],
    ["http://hooks.example.com:79/x"],
    ["http://hooks.example.com:81/x"],
  ])("allowHttp refuses %s", (url) => {
    expect(checkOutboundUrl(url, { allowHttp: true })).toEqual({
      ok: false,
      problem: "port",
    });
  });
});

describe("checkOutboundUrl: allowedHosts", () => {
  it.each([
    ["*.partner.example", "https://a.partner.example/x"],
    ["*.partner.example", "https://A.PARTNER.EXAMPLE/x"],
    ["hooks.example.com", "https://hooks.example.com/x"],
    ["hooks.example.com", "https://hooks.example.com:8443/x"],
    ["*.partner.example", "https://a.b.partner.example/x"],
    ["*.partner.example", "https://a.b.c.partner.example/x"],
    ["*.partner.example", "https://a.partner.example./x"],
    ["hooks.example.com", "https://hooks.example.com./x"],
  ])("%s matches %s", (entry, url) => {
    expect(checkOutboundUrl(url, { allowedHosts: [entry] }).ok).toBe(true);
  });

  it.each([
    ["*.partner.example", "https://partner.example/x"],
    ["*.partner.example", "https://partner.example./x"],
    ["*.partner.example", "https://evilpartner.example/x"],
    ["*.partner.example", "https://a.evilpartner.example/x"],
    ["*.partner.example", "https://a.partner-example/x"],
    ["*.partner.example", "https://a.partner.example.evil.example/x"],
    ["*.partner.example", "https://evil.example/a.partner.example"],
    ["*.partner.example", "https://evil.example/?h=.partner.example"],
    ["*.partner.example", "https://93.184.215.14/x"],
    ["example.com", "https://hooks.example.com/x"],
    ["example.com", "https://evilexample.com/x"],
    ["example.com", "https://example.com.evil.example/x"],
    ["hooks.example.com", "https://hooks-example.com/x"],
    ["hooks.example.com", "https://example.com/x"],
  ])("%s does not match %s", (entry, url) => {
    expect(checkOutboundUrl(url, { allowedHosts: [entry] })).toEqual({
      ok: false,
      problem: "not-allowed",
    });
  });

  it("any entry of the list may match", () => {
    expect(
      checkOutboundUrl("https://hooks.example.com/x", {
        allowedHosts: ["example.org", "hooks.example.com"],
      }).ok,
    ).toBe(true);
  });

  it("an empty list refuses every host", () => {
    expect(
      checkOutboundUrl("https://hooks.example.com/x", { allowedHosts: [] }),
    ).toEqual({ ok: false, problem: "not-allowed" });
    expect(
      checkOutboundUrl("https://93.184.215.14/x", { allowedHosts: [] }),
    ).toEqual({ ok: false, problem: "not-allowed" });
  });

  it("a matching host does not lift the port rule", () => {
    expect(
      checkOutboundUrl("https://hooks.example.com:22/x", {
        allowedHosts: ["hooks.example.com"],
      }),
    ).toEqual({ ok: false, problem: "port" });
  });
});
