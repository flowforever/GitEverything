import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommitAuthorAvatar } from "@/components/commit-author-avatar";
import { ForgeUserAvatar } from "@/components/forge-user-avatar";
import { IssueTypeMeta } from "@/features/issues/JiraIssueView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const hostileUrls = [
  "https://tracking.example.test/avatar?private=commit",
  "https://github.com@tracking.example.test/author.png",
  "//tracking.example.test/avatar",
  "http://127.0.0.1:1234/private",
  "file:///private/avatar.png",
  "data:image/svg+xml,<svg/>",
  "https://github.com/author.png",
  "https://avatars.githubusercontent.com/u/123",
];

describe("local-only identity avatars", () => {
  it.each([
    "private@example.test",
    "123+person@users.noreply.github.com",
    "123+dependabot[bot]@users.noreply.github.com",
  ])("never looks up commit email %s", (email) => {
    const fetchSpy = vi.fn();
    const image = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("Image", image);
    const { container, rerender } = render(
      <CommitAuthorAvatar name="Alice" email={email} />,
    );
    expect(screen.getByText("A")).toBeTruthy();
    rerender(<CommitAuthorAvatar name="Bob" email={email} />);
    expect(screen.getByText("B")).toBeTruthy();
    expect(container.querySelector("img, [src], [srcset]")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(image).not.toHaveBeenCalled();
  });

  it.each(hostileUrls)("does not fetch supplied avatar %s", (avatarUrl) => {
    const fetchSpy = vi.fn();
    const image = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("Image", image);
    const { container, rerender } = render(
      <ForgeUserAvatar
        user={{ id: "someone", label: "Alice", avatarUrl, isBot: false }}
        ghHost="tracking.example.test"
      />,
    );
    expect(screen.getByRole("img", { name: "Alice" })).toBeTruthy();
    expect(screen.getByText("A")).toBeTruthy();
    rerender(
      <ForgeUserAvatar
        login="dependabot[bot]"
        avatarUrl=""
        ghHost="github.com"
      />,
    );
    expect(screen.getByRole("img", { name: "dependabot[bot]" })).toBeTruthy();
    expect(screen.getByText("D")).toBeTruthy();
    expect(container.querySelector("img, [src], [srcset]")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(image).not.toHaveBeenCalled();
  });

  it.each(hostileUrls)("never loads Jira issue type icon %s", (iconUrl) => {
    const fetchSpy = vi.fn();
    const image = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("Image", image);
    const { container } = render(
      <IssueTypeMeta iconUrl={iconUrl} name="Bug" />,
    );
    expect(screen.getByText("Bug")).toBeTruthy();
    expect(screen.getByText("B")).toBeTruthy();
    expect(container.querySelector("img, [src], [srcset]")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(image).not.toHaveBeenCalled();
  });

  it("preserves decorative accessibility when adjacent text identifies the user", () => {
    render(<ForgeUserAvatar login="Alice" decorative />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("A")).toBeTruthy();
  });
});
