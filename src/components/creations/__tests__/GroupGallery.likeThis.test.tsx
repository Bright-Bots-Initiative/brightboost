import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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

function renderGallery() {
  return render(
    <MemoryRouter>
      <GroupGallery courseId="course-1" canEncourage={false} />
    </MemoryRouter>,
  );
}

describe("GroupGallery — same-premise challenges (#682)", () => {
  beforeEach(() => {
    mocks.get.mockReset();
  });

  it("shows one card with a count for three same-rule challenges, then expands", async () => {
    mocks.get.mockResolvedValue([
      dash("a", "Water A", "waterNeed", "growthSpeed"),
      dash("b", "Water B", "waterNeed", "growthSpeed"),
      dash("c", "Water C", "waterNeed", "growthSpeed"),
      dash("d", "Leaf D", "leafType", "seedType"),
    ]);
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

    // The toggle names the region it controls.
    const panel = document.getElementById(
      toggle.getAttribute("aria-controls") ?? "",
    );
    expect(panel).toBeTruthy();
    expect(panel?.getAttribute("aria-label")).toBe("Games like this");

    toggle.focus();
    fireEvent.click(toggle);

    // Same button, still focused: keyboard users keep their place.
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toContain("Show less");
    const group = within(panel as HTMLElement);
    expect(group.getByText("Water A")).toBeTruthy();
    expect(group.getByText("Water B")).toBeTruthy();
    expect(group.getByText("Water C")).toBeTruthy();
    expect(group.queryByText("Leaf D")).toBeNull();
    // Every card in the group keeps its own Play link.
    expect(group.getAllByRole("link", { name: "Play" })).toHaveLength(3);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Water B")).toBeNull();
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
});
