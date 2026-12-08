// @vitest-environment node
import express from "express";
import { ipKeyGenerator } from "express-rate-limit";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  authLimiter,
  classDiscoveryLimiter,
  classLoginAccountLimiter,
  classLoginIpLimiter,
  gameActionLimiter,
  homeAccessProofLimiter,
  pathwaysLoginIpLimiter,
  pathwaysRegisterIpLimiter,
  sensitiveOpsLimiter,
} from "./security";

/**
 * #882 (DEP-02) — distinct clients must never share an address bucket,
 * whatever form their address arrives in.
 *
 * Every address-keyed limiter reaches its key through `ipKeyGenerator`: the
 * library's default key generator calls it (this covers `apiLimiter` in
 * `server.ts` and the `/api/context` limiter as well as the ones below), and
 * `classLoginAccountKey` calls it for its address fallback. The account-,
 * cohort- and learner-keyed limiters never see an address and are not listed.
 *
 * Addresses are synthetic: TEST-NET-3 (203.0.113.0/24, RFC 5737) and the IPv6
 * documentation prefix (2001:db8::/32, RFC 3849). Nothing here logs or keeps
 * an address beyond the in-memory store the limiters already use.
 *
 * RED evidence — this suite against express-rate-limit 8.2.1 (main ef9b6123):
 * 31 of 52 fail, every one involving an IPv4-mapped address; plain IPv4 and
 * IPv6 pass. `ipKeyGenerator` treated `::ffff:203.0.113.1` as IPv6 and masked
 * it to `/56`, so every IPv4 client in mapped form got the key `::/56`: one
 * bucket for all of them, and one client spending the login budget locked
 * every other mapped client out. 8.2.2 fixed the dotted form only — 20 of 52
 * still fail there, every one involving the hexadecimal mapped form
 * (`::ffff:cb00:7101`) — so the pin needs 8.6.2 or later, which detects mapped
 * addresses by range. With `classLoginAccountKey` keyed on the raw `req.ip`
 * string instead, 1 fails: its single-budget case.
 *
 * Not covered, and unchanged from 8.2.1: 8.7.5 still keys the SIIT form
 * `::ffff:0:a.b.c.d`, the NAT64 form `64:ff9b::a.b.c.d` and the deprecated
 * IPv4-compatible hexadecimal form `::cb00:7101` by `/56`, so every client in
 * one of those forms shares a bucket. Node reports an IPv4 client on a
 * dual-stack socket as `::ffff:a.b.c.d`, which is covered.
 */

const limiters = {
  authLimiter,
  pathwaysRegisterIpLimiter,
  pathwaysLoginIpLimiter,
  homeAccessProofLimiter,
  classDiscoveryLimiter,
  classLoginIpLimiter,
  // No body names a class member, so this takes the address fallback.
  classLoginAccountLimiter,
  sensitiveOpsLimiter,
  gameActionLimiter,
};
type LimiterName = keyof typeof limiters;

// One trusted hop, as `server.ts` sets it, so each case chooses its client
// address with `X-Forwarded-For`.
const app = express().set("trust proxy", 1);
for (const [name, limiter] of Object.entries(limiters)) {
  // A refused attempt, so limiters that skip successful requests count it too.
  app.get(`/${name}`, limiter, (_req, res) => {
    res.status(401).end();
  });
}
const hit = (name: LimiterName, address: string) =>
  request(app).get(`/${name}`).set("X-Forwarded-For", address);
const remaining = (res: request.Response) =>
  Number(res.headers["ratelimit-remaining"]);

// The stores outlive each case, so every case takes addresses no other uses.
let lastHost = 0;
const nextHost = () => ++lastHost;

const forms = [
  {
    form: "plain IPv4",
    address: (host: number) => `203.0.113.${host}`,
  },
  {
    form: "IPv4-mapped IPv6",
    address: (host: number) => `::ffff:203.0.113.${host}`,
  },
  {
    form: "IPv4-mapped IPv6, hexadecimal",
    address: (host: number) =>
      `::ffff:cb00:71${host.toString(16).padStart(2, "0")}`,
  },
  {
    // Different /56 networks; a /56 is the documented unit for IPv6.
    form: "IPv6",
    address: (host: number) => `2001:db8:${host.toString(16)}::1`,
  },
];

describe("ipKeyGenerator", () => {
  it.each(forms)("keys distinct $form clients apart", ({ address }) => {
    expect(ipKeyGenerator(address(1))).not.toBe(ipKeyGenerator(address(2)));
  });

  it("keys an IPv4 client the same in plain and mapped form", () => {
    const key = ipKeyGenerator("203.0.113.7");
    expect(ipKeyGenerator("::ffff:203.0.113.7")).toBe(key);
    expect(ipKeyGenerator("::ffff:cb00:7107")).toBe(key);
  });

  it("keeps one /56 IPv6 network in one bucket", () => {
    expect(ipKeyGenerator("2001:db8:0:1::1")).toBe(
      ipKeyGenerator("2001:db8:0:1::2"),
    );
    expect(ipKeyGenerator("2001:db8:0:100::1")).not.toBe(
      ipKeyGenerator("2001:db8:0:200::1"),
    );
  });
});

describe.each(Object.keys(limiters) as LimiterName[])("%s", (name) => {
  it.each(forms)(
    "gives each $form client its own budget",
    async ({ address }) => {
      const first = address(nextHost());
      const neighbour = address(nextHost());

      const opening = await hit(name, first);
      const limit = Number(opening.headers["ratelimit-limit"]);
      expect(remaining(opening)).toBe(limit - 1);
      expect(remaining(await hit(name, first))).toBe(limit - 2);

      // The neighbour starts with the whole budget…
      expect(remaining(await hit(name, neighbour))).toBe(limit - 1);
      // …and has taken nothing from the first client's.
      expect(remaining(await hit(name, first))).toBe(limit - 3);
    },
  );

  // A key built from the raw `req.ip` string passes the case above but splits
  // one client's budget across the forms of its address; this one fails then.
  it("charges one IPv4 client a single budget in every form", async () => {
    const host = nextHost();
    const [plain, mapped, hex] = forms.map(({ address }) => address(host));

    const opening = await hit(name, plain);
    const limit = Number(opening.headers["ratelimit-limit"]);
    expect(remaining(opening)).toBe(limit - 1);
    expect(remaining(await hit(name, mapped))).toBe(limit - 2);
    expect(remaining(await hit(name, hex))).toBe(limit - 3);
  });
});

describe("one mapped client exhausting the login budget", () => {
  it("does not lock out a second mapped client", async () => {
    const first = `::ffff:203.0.113.${nextHost()}`;
    const neighbour = `::ffff:203.0.113.${nextHost()}`;

    const opening = await hit("authLimiter", first);
    const limit = Number(opening.headers["ratelimit-limit"]);
    for (let i = 1; i < limit; i++) {
      expect((await hit("authLimiter", first)).status).toBe(401);
    }
    expect((await hit("authLimiter", first)).status).toBe(429);

    expect((await hit("authLimiter", neighbour)).status).toBe(401);
  });
});
