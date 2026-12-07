import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import CreateChallenge from "../CreateChallenge";

// #682 — a gentle, never-blocking nudge when the selected group already has a
// Data Dash challenge with the same rule combo.

vi.mock("react-i18next", async () =>
  (await import("@/test/i18nMock")).enMock(),
);

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const stableApi = { get: mocks.get, post: mocks.post };
vi.mock("../../services/api", () => ({ useApi: () => stableApi }));

const NUDGE = "Your group already has a game with these rules!";

function existing(courseId: string, sortRule: string, inferRule: string) {
  return {
    id: `existing-${courseId}`,
    courseId,
    type: "data_dash_challenge",
    title: "Sort by Water need",
    status: "COMPLETE",
    encouragements: 0,
    authorId: "someone-else",
    authorName: null,
    content: { v: 1, cardIds: ["pea", "hosta"], sortRule, inferRule },
  };
}

function serve(
  groups: { courseId: string; courseName: string }[],
  galleries: Record<string, unknown[]>,
) {
  mocks.get.mockImplementation(async (endpoint: string) => {
    if (endpoint === "/student/courses") return groups;
    const match = endpoint.match(/^\/creations\?courseId=(.+)$/);
    if (match) return galleries[match[1]] ?? [];
    throw new Error(`unexpected GET ${endpoint}`);
  });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/student/create-challenge"]}>
      <Routes>
        <Route path="/student/create-challenge" element={<CreateChallenge />} />
        <Route path="/student/challenge/:id" element={<p>Player page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function section(heading: string) {
  return within(
    screen.getByRole("heading", { name: heading }).closest("section")!,
  );
}

/** Build a solvable challenge: 4 plants, sort by water, hide growth speed. */
async function buildWaterGrowthChallenge() {
  await screen.findByRole("heading", { name: "Sorting rule" });
  for (const plant of ["Bean", "Fern", "Pine", "Moss"]) {
    fireEvent.click(screen.getByRole("button", { name: plant }));
  }
  fireEvent.click(
    section("Sorting rule").getByRole("button", { name: "Water need" }),
  );
  fireEvent.click(
    section("Hidden rule to guess").getByRole("button", {
      name: "Growth speed",
    }),
  );
  await screen.findByText("Looks good — your challenge can be solved!");
}

describe("CreateChallenge — same-rules nudge (#682)", () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.post.mockReset();
    mocks.post.mockResolvedValue({ id: "new-1" });
  });

  it("nudges when the group has the same rule combo, and still lets the child make it", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed")],
    });
    renderPage();
    await buildWaterGrowthChallenge();

    expect(await screen.findByText(NUDGE)).toBeTruthy();
    const anyway = screen.getByRole("button", { name: "Make it anyway" });
    expect(
      screen.getByRole("button", { name: "Try a different rule" }),
    ).toBeTruthy();

    // Never blocking: the normal share button stays enabled too.
    const share = screen.getByRole("button", { name: "Share challenge" });
    expect((share as HTMLButtonElement).disabled).toBe(false);
    expect((anyway as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(anyway);

    await screen.findByText("Player page");
    expect(mocks.post).toHaveBeenCalledWith(
      "/creations",
      expect.objectContaining({
        courseId: "c1",
        type: "data_dash_challenge",
        content: {
          v: 1,
          cardIds: ["bean", "fern", "pine", "moss"],
          sortRule: "waterNeed",
          inferRule: "growthSpeed",
        },
      }),
    );
  });

  it("lets the child share with the normal button while the nudge shows", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed")],
    });
    renderPage();
    await buildWaterGrowthChallenge();
    await screen.findByText(NUDGE);

    fireEvent.click(screen.getByRole("button", { name: "Share challenge" }));

    await screen.findByText("Player page");
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("'Try a different rule' moves focus to the sorting rule, and a new rule clears the nudge", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed")],
    });
    renderPage();
    await buildWaterGrowthChallenge();
    await screen.findByText(NUDGE);

    fireEvent.click(
      screen.getByRole("button", { name: "Try a different rule" }),
    );
    expect(document.activeElement).toBe(
      section("Sorting rule").getByRole("button", { name: "Water need" }),
    );
    expect(mocks.post).not.toHaveBeenCalled();

    fireEvent.click(
      section("Hidden rule to guess").getByRole("button", {
        name: "Seed type",
      }),
    );
    await waitFor(() => expect(screen.queryByText(NUDGE)).toBeNull());
  });

  it("shows no nudge when the group only has different rules", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "seedType")],
    });
    renderPage();
    await buildWaterGrowthChallenge();

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/creations?courseId=c1"),
    );
    expect(screen.queryByText(NUDGE)).toBeNull();
    expect(screen.queryByRole("button", { name: "Make it anyway" })).toBeNull();
  });

  it("only compares against the selected group", async () => {
    serve(
      [
        { courseId: "c1", courseName: "Room 1" },
        { courseId: "c2", courseName: "Home group" },
      ],
      { c1: [], c2: [existing("c2", "waterNeed", "growthSpeed")] },
    );
    renderPage();
    await buildWaterGrowthChallenge();

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/creations?courseId=c1"),
    );
    expect(screen.queryByText(NUDGE)).toBeNull();

    fireEvent.change(screen.getByLabelText("Which group?"), {
      target: { value: "c2" },
    });

    expect(await screen.findByText(NUDGE)).toBeTruthy();
  });
});
