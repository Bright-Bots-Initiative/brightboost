import { describe, expect, it } from "vitest";
import { loginDestination } from "../loginDestination";

describe("post-login navigation", () => {
  const home = "/student/dashboard";
  it.each([
    "https://example.invalid",
    "//example.invalid",
    "/\\example.invalid",
    "%2F%2Fexample.invalid",
    "/student/%252f%252fexample.invalid",
    "/student/../teacher/settings",
    "/student/\nmodules",
    "/student//modules",
    "/teacher/dashboard",
    "/student/unknown",
    "/admin/metrics",
  ])("falls back for %s", (value) => {
    expect(loginDestination(value, home)).toBe(home);
  });
  it.each([
    [
      "/student/modules/maze-maps/lessons/l1/activities/a1?from=class#map",
      home,
    ],
    ["/teacher/classes/abc-12/gallery", "/teacher/dashboard"],
    ["/pathways/tracks/cyber/module1", "/pathways"],
    ["/pathways/facilitator/cohorts/abc", "/pathways/facilitator"],
  ])("retains %s", (path, fallback) =>
    expect(loginDestination(path, fallback)).toBe(path),
  );
});
