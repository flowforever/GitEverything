import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FileTreeFolderGlyph } from "@/components/file-tree-row";
import {
  ReviewFileIcon,
  reviewFileIconKind,
} from "@/features/pulls/ReviewFileIcon";

describe("GitLab file icons", () => {
  it.each([
    ["src/index.ts", "typescript"],
    ["src/Editor.tsx", "react"],
    ["src/Editor.jsx", "react"],
    ["src/index.JS", "javascript"],
    ["src/config.d.ts", "typescript-def"],
    ["src/Editor.test.tsx", "test-jsx"],
    ["src/index.spec.ts", "test-ts"],
    ["src/feature.component.ts", "angular-component"],
    ["app.sln.dotsettings.user", "settings"],
    ["./package.json", "nodejs"],
    ["./package-lock.json", "nodejs"],
    ["Cargo.toml", "settings"],
    [".gitlab-ci.yml", "gitlab"],
    ["tsconfig.json", "json"],
    ["Dockerfile", "file"],
    ["dockerfile", "docker"],
    ["LICENSE", "certificate"],
    ["readme.md", "readme"],
    ["README.md", "markdown"],
    [".env.example", "tune"],
    ["logo.svg", "image"],
    ["data.unknown", "file"],
    ["constructor", "file"],
    ["x.__proto__", "file"],
    ["src/my/file.test.constructor", "file"],
  ])("maps %s to %s with a bundled image", (filename, kind) => {
    expect(reviewFileIconKind(filename)).toBe(kind);
    const { container } = render(<ReviewFileIcon path={filename} />);
    const icon = container.querySelector("img");
    expect(icon).toHaveAttribute("data-review-file-icon", kind);
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon?.getAttribute("src")).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(icon).toHaveClass("size-4", "shrink-0");
  });

  it("switches the neutral folder outline when expanded", () => {
    const { container, rerender } = render(
      <FileTreeFolderGlyph expanded={false} />,
    );
    const folder = () => container.querySelector("[data-review-folder-icon]");
    const shape = () => folder()?.querySelector("path")?.getAttribute("d");
    const closed = shape();
    expect(folder()).toHaveAttribute("data-review-folder-icon", "folder");
    expect(folder()).toHaveClass("size-4", "text-muted-foreground");
    rerender(<FileTreeFolderGlyph expanded />);
    expect(folder()).toHaveAttribute("data-review-folder-icon", "folder-open");
    expect(folder()).toHaveClass("size-4", "text-muted-foreground");
    expect(shape()).not.toBe(closed);
    expect(shape()).toBeTruthy();
  });
});
