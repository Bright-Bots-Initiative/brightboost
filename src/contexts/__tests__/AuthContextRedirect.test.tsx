import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../AuthContext";

vi.mock("react-i18next", async () => {
  const { enMock } = await import("@/test/i18nMock");
  return enMock();
});
vi.mock("@/lib/analytics", () => ({
  identifyUser: vi.fn(),
  resetAnalytics: vi.fn(),
  track: vi.fn(),
}));

const student = { id: "student-1", name: "Student", role: "student" };
const teacher = { id: "teacher-1", name: "Teacher", role: "teacher" };

function Probe({ next }: { next?: string }) {
  const auth = useAuth();
  const location = useLocation();
  return (
    <>
      <output data-testid="location">
        {location.pathname + location.search + location.hash}
      </output>
      <button onClick={() => auth.login("token-s", student, next)}>
        Student sign in
      </button>
      <button onClick={() => auth.login("token-t", teacher, next)}>
        Teacher sign in
      </button>
    </>
  );
}

function mount(entry: string, next?: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <Probe next={next} />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function signIn(name: "Student sign in" | "Teacher sign in") {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
  return screen.getByTestId("location").textContent;
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("post-login destination (#909)", () => {
  it.each([
    "//evil.example/phish",
    "/\\evil.example",
    "\\\\evil.example",
    "/%2F%2Fevil.example",
    "/%5Cevil.example",
    "/.//evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "/\t/evil.example",
  ])(
    "ignores an external ?next=%j and uses the role landing page",
    async (bad) => {
      mount(`/teacher-login?next=${encodeURIComponent(bad)}`);
      expect(await signIn("Teacher sign in")).toBe("/teacher/dashboard");
    },
  );

  it("ignores an external caller-supplied destination", async () => {
    mount("/student-login", "//evil.example");
    expect(await signIn("Student sign in")).toBe("/student/dashboard");
  });

  it("keeps a legitimate student deep link with query and hash", async () => {
    const deepLink = "/student/modules/stem-1?tab=lessons#activity-2";
    mount(`/student-login?next=${encodeURIComponent(deepLink)}`);
    expect(await signIn("Student sign in")).toBe(deepLink);
  });

  it("keeps a legitimate teacher deep link with query", async () => {
    mount("/teacher-login?next=%2Fteacher%2Fclasses%2Fc1%3Fview%3Droster");
    expect(await signIn("Teacher sign in")).toBe(
      "/teacher/classes/c1?view=roster",
    );
  });

  it("keeps the caller-supplied destination ahead of the query param", async () => {
    mount(
      "/teacher-login?next=%2Fteacher%2Fpd",
      "/teacher/classes?create=home",
    );
    expect(await signIn("Teacher sign in")).toBe(
      "/teacher/classes?create=home",
    );
  });
});
