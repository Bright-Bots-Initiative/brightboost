import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import GroupGallery from "../GroupGallery";

// #682 — several same-premise challenges collapse into one card with a
// "See all 3 like this" toggle, so the group gallery stays easy to scan.

vi.mock("react-i18next", async () =>
  (await import("@/test/i18nMock")).enMock(),
);

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const stableApi = { get: mocks.get, post: mocks.post };
vi.mock("../../../services/api", () => ({ useApi: () => stableApi }));

function dash(id: string, title: string, sortRule: string, inferRule: string) {
  return {
    id,
    type: "data_dash_challenge",
    title,
    status: "COMPLETE",
    encouragements: 0,
    authorId: `author-${id}`,
    authorName: null,
    content: { v: 1, cardIds: ["bean", "fern"], sortRule, inferRule },
  };
}

const THREE_ALIKE_AND_ONE_OTHER = [
  dash("a", "Water A", "waterNeed", "growthSpeed"),
  dash("b", "Water B", "waterNeed", "growthSpeed"),
  dash("c", "Water C", "waterNeed", "growthSpeed"),
  dash("d", "Leaf D", "leafType", "seedType"),
];

function renderGallery(canEncourage = false) {
  return render(
    <MemoryRouter>
      <GroupGallery courseId="course-1" canEncourage={canEncourage} />
    </MemoryRouter>,
  );
}

function playLinkFor(id: string) {
  return screen
    .getAllByRole("link", { name: "Play" })
    .find((a) => a.getAttribute("href") === `/student/challenge/${id}`);
}

describe("GroupGallery — same-premise challenges (#682)", () => {
  beforeEach(() => {
    mocks.get.mockReset();
  });

  it("shows one card with a count for three same-rule challenges, then expands", async () => {
    const user = userEvent.setup();
    mocks.get.mockResolvedValue(THREE_ALIKE_AND_ONE_OTHER);
    renderGallery();

    const toggle = await screen.findByRole("button", {
      name: /See all 3 like this/,
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    // Collapsed: only the newest of the three (API order) is shown, plus the
    // unrelated challenge.
    expect(screen.getByText("Water A")).toBeTruthy();
    expect(screen.queryByText("Water B")).toBeNull();
    expect(screen.queryByText("Water C")).toBeNull();
    expect(screen.getByText("Leaf D")).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(2);

    // The toggle controls a named, hidden region for the other cards.
    const panel = document.getElementById(
      toggle.getAttribute("aria-controls") ?? "",
    ) as HTMLElement;
    expect(panel).toBeTruthy();
    expect(panel.getAttribute("aria-label")).toBe("Games like this");
    expect(panel.hidden).toBe(true);

    await user.click(toggle);

    // Same button, still focused: keyboard users keep their place.
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toContain("Show less");
    expect(panel.hidden).toBe(false);
    const others = within(panel);
    expect(others.getByText("Water B")).toBeTruthy();
    expect(others.getByText("Water C")).toBeTruthy();
    expect(others.queryByText("Water A")).toBeNull(); // first card stays above
    expect(others.queryByText("Leaf D")).toBeNull();
    // Every card keeps its own Play link.
    expect(screen.getAllByRole("link", { name: "Play" })).toHaveLength(4);

    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    expect(screen.queryByText("Water B")).toBeNull();
  });

  it("moves keyboard focus from the toggle into the cards it opened", async () => {
    const user = userEvent.setup();
    mocks.get.mockResolvedValue(THREE_ALIKE_AND_ONE_OTHER);
    renderGallery();

    const toggle = await screen.findByRole("button", {
      name: /See all 3 like this/,
    });
    // Tab order collapsed: first card's Play, then the toggle.
    await user.tab();
    expect(document.activeElement).toBe(playLinkFor("a"));
    await user.tab();
    expect(document.activeElement).toBe(toggle);

    await user.keyboard("{Enter}");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    await user.tab();
    expect(document.activeElement).toBe(playLinkFor("b"));
    await user.tab();
    expect(document.activeElement).toBe(playLinkFor("c"));
    await user.tab();
    expect(document.activeElement).toBe(playLinkFor("d"));
  });

  it("does not group challenges whose hidden rule differs", async () => {
    mocks.get.mockResolvedValue([
      dash("a", "Sort by Water need", "waterNeed", "growthSpeed"),
      dash("b", "Sort by Water need", "waterNeed", "seedType"),
    ]);
    renderGallery();

    expect(await screen.findAllByText("Sort by Water need")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /like this/ })).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("leaves a single challenge as a plain card", async () => {
    mocks.get.mockResolvedValue([
      dash("a", "Only One", "waterNeed", "growthSpeed"),
    ]);
    renderGallery();

    expect(await screen.findByText("Only One")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /like this/ })).toBeNull();
  });

  it("keeps every card (and its boost button) separate in the adult view", async () => {
    mocks.get.mockResolvedValue(THREE_ALIKE_AND_ONE_OTHER);
    renderGallery(true);

    expect(await screen.findByText("Water C")).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(4);
    expect(
      screen.getAllByRole("button", { name: "Give a boost ⭐" }),
    ).toHaveLength(4);
    expect(screen.queryByRole("button", { name: /like this/ })).toBeNull();
  });
});
