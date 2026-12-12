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

// #682 — a gentle, never-blocking nudge when the selected group's gallery
// already has a Data Dash challenge with the same rule combo. The copy says
// whether the match is the child's own or a classmate's.

vi.mock("react-i18next", async () =>
  (await import("@/test/i18nMock")).enMock(),
);

const ME = "kid-me";
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const stableApi = { get: mocks.get, post: mocks.post };
const stableAuth = { user: { id: "kid-me", name: "Me", role: "student" } };
vi.mock("../../services/api", () => ({ useApi: () => stableApi }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => stableAuth }));

const GROUP_NUDGE = "Your group already has a game with these rules!";
const OWN_NUDGE = "You already made a game with these rules!";

function existing(
  courseId: string,
  sortRule: string,
  inferRule: string,
  authorId = "someone-else",
) {
  return {
    id: `existing-${courseId}-${authorId}`,
    courseId,
    type: "data_dash_challenge",
    title: "Sort by Water need",
    status: authorId === ME ? "IN_PROGRESS" : "COMPLETE",
    encouragements: 0,
    authorId,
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

/** Pick plants, sort by water, hide growth speed. 4 plants is solvable. */
async function buildWaterGrowthChallenge(
  plants = ["Bean", "Fern", "Pine", "Moss"],
) {
  await screen.findByRole("heading", { name: "Sorting rule" });
  for (const plant of plants) {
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
}

async function buildSolvableWaterGrowthChallenge() {
  await buildWaterGrowthChallenge();
  await screen.findByText("Looks good — your challenge can be solved!");
}

describe("CreateChallenge — same-rules nudge (#682)", () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.post.mockReset();
    mocks.post.mockResolvedValue({ id: "new-1" });
  });

  it("nudges about a classmate's game with the same rules, and still lets the child make it", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed")],
    });
    renderPage();
    await buildSolvableWaterGrowthChallenge();

    expect(await screen.findByText(GROUP_NUDGE)).toBeTruthy();
    expect(screen.queryByText(OWN_NUDGE)).toBeNull();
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

  it("says 'You already made' when the only match is the child's own game", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed", ME)],
    });
    renderPage();
    await buildSolvableWaterGrowthChallenge();

    expect(await screen.findByText(OWN_NUDGE)).toBeTruthy();
    expect(screen.queryByText(GROUP_NUDGE)).toBeNull();
    // Still never blocking.
    expect(
      (
        screen.getByRole("button", {
          name: "Make it anyway",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(
      (
        screen.getByRole("button", {
          name: "Share challenge",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("uses the group copy when a classmate's game matches as well as the child's own", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [
        existing("c1", "waterNeed", "growthSpeed", ME),
        existing("c1", "waterNeed", "growthSpeed"),
      ],
    });
    renderPage();
    await buildSolvableWaterGrowthChallenge();

    expect(await screen.findByText(GROUP_NUDGE)).toBeTruthy();
    expect(screen.queryByText(OWN_NUDGE)).toBeNull();
  });

  it("lets the child share with the normal button while the nudge shows", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed")],
    });
    renderPage();
    await buildSolvableWaterGrowthChallenge();
    await screen.findByText(GROUP_NUDGE);

    fireEvent.click(screen.getByRole("button", { name: "Share challenge" }));

    await screen.findByText("Player page");
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("'Try a different rule' moves focus to the sorting rule, and a new rule clears the nudge", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed")],
    });
    renderPage();
    await buildSolvableWaterGrowthChallenge();
    await screen.findByText(GROUP_NUDGE);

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
    await waitFor(() => expect(screen.queryByText(GROUP_NUDGE)).toBeNull());
  });

  it("shows no nudge when the group only has different rules", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "seedType")],
    });
    renderPage();
    await buildSolvableWaterGrowthChallenge();

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/creations?courseId=c1"),
    );
    expect(screen.queryByText(GROUP_NUDGE)).toBeNull();
    expect(screen.queryByRole("button", { name: "Make it anyway" })).toBeNull();
  });

  it("shows no nudge while the challenge can't be solved yet, even with the same rules", async () => {
    serve([{ courseId: "c1", courseName: "Room 1" }], {
      c1: [existing("c1", "waterNeed", "growthSpeed")],
    });
    renderPage();
    await buildWaterGrowthChallenge(["Bean", "Fern", "Pine"]); // too few plants

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/creations?courseId=c1"),
    );
    expect(
      screen.queryByText("Looks good — your challenge can be solved!"),
    ).toBeNull();
    expect(screen.queryByText(GROUP_NUDGE)).toBeNull();
    expect(screen.queryByText(OWN_NUDGE)).toBeNull();

    // Adding the fourth plant makes it solvable, and the nudge appears.
    fireEvent.click(screen.getByRole("button", { name: "Moss" }));
    expect(await screen.findByText(GROUP_NUDGE)).toBeTruthy();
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
    await buildSolvableWaterGrowthChallenge();

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/creations?courseId=c1"),
    );
    expect(screen.queryByText(GROUP_NUDGE)).toBeNull();

    fireEvent.change(screen.getByLabelText("Which group?"), {
      target: { value: "c2" },
    });

    expect(await screen.findByText(GROUP_NUDGE)).toBeTruthy();
  });

  it("clears the nudge when switching from a matching group to one without a match", async () => {
    serve(
      [
        { courseId: "c1", courseName: "Room 1" },
        { courseId: "c2", courseName: "Home group" },
      ],
      { c1: [existing("c1", "waterNeed", "growthSpeed")], c2: [] },
    );
    renderPage();
    await buildSolvableWaterGrowthChallenge();
    expect(await screen.findByText(GROUP_NUDGE)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Which group?"), {
      target: { value: "c2" },
    });

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith("/creations?courseId=c2"),
    );
    await waitFor(() => expect(screen.queryByText(GROUP_NUDGE)).toBeNull());
    expect(screen.queryByText(OWN_NUDGE)).toBeNull();
  });
});
