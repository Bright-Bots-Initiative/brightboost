import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "../safeRedirect";

const ORIGIN = "https://app.brightboost.test";
const check = (value: string | null | undefined) =>
  safeRedirectPath(value, ORIGIN);

describe("safeRedirectPath (#909)", () => {
  it.each([
    ["/student/dashboard", "/student/dashboard"],
    ["/teacher/dashboard", "/teacher/dashboard"],
    ["/teacher/classes?create=home", "/teacher/classes?create=home"],
    [
      "/student/modules/stem-1/lessons/l2/activities/a3?step=2#hint",
      "/student/modules/stem-1/lessons/l2/activities/a3?step=2#hint",
    ],
    [
      "/teacher/classes/c1?view=roster#students",
      "/teacher/classes/c1?view=roster#students",
    ],
    ["/pathways/tracks/cyber/intro", "/pathways/tracks/cyber/intro"],
    // Encoded query values stay intact; they cannot change the origin.
    [
      "/teacher/classes?back=%2Fstudent%2Fdashboard",
      "/teacher/classes?back=%2Fstudent%2Fdashboard",
    ],
    ["/student/classes?q=a%20b", "/student/classes?q=a%20b"],
    // Dot segments normalize to the same in-app path the router would reach.
    ["/student/modules/../dashboard", "/student/dashboard"],
  ])("keeps the in-app deep link %j", (value, expected) => {
    expect(check(value)).toBe(expected);
  });

  it.each([
    // Protocol-relative and slash forms
    "//evil.example",
    "//evil.example/student/dashboard",
    "///evil.example",
    "/.//evil.example",
    "/student/..//evil.example",
    "/%2e//evil.example",
    // Backslash forms (browsers treat "\" as "/")
    "/\\evil.example",
    "\\\\evil.example",
    "\\/evil.example",
    "/student\\..\\..\\evil.example",
    // Encoded and double-encoded forms
    "/%2F%2Fevil.example",
    "/%2f%2fevil.example",
    "/%2Fevil.example",
    "/%5Cevil.example",
    "/%5cevil.example",
    "%2F%2Fevil.example",
    "/%252F%252Fevil.example",
    "/%255Cevil.example",
    "/%25252525252F%25252525252Fevil.example",
    "/%E0%A4%A",
    // Schemes and absolute URLs
    "https://evil.example",
    "http://evil.example/student/dashboard",
    `${ORIGIN.replace("app.", "app.evil.")}/student/dashboard`,
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "mailto:someone@evil.example",
    "evil.example",
    "student/dashboard",
    // Whitespace and control-character tricks
    " /student/dashboard",
    "/student/dashboard ",
    " //evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    "/%09/evil.example",
    "/%0A/evil.example",
    "/\u0000/evil.example",
    "/ /evil.example",
    // Empty inputs
    "",
    null,
    undefined,
  ])("rejects %j", (value) => {
    expect(check(value)).toBeUndefined();
  });

  it("rejects absolute URLs even on the app's own origin", () => {
    expect(check(`${ORIGIN}/teacher/pd?x=1#top`)).toBeUndefined();
  });

  it("defaults to the current window origin", () => {
    expect(safeRedirectPath("/student/dashboard")).toBe("/student/dashboard");
    expect(safeRedirectPath("//evil.example")).toBeUndefined();
  });
});
