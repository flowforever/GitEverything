import { render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HighlightedCode } from "@/features/diff/HighlightedCode";

describe("read-only source language coverage", () => {
  it.each([
    ["example.ts", "const value: number = 1;"],
    ["example.js", "const value = 1;"],
    ["example.py", "def hello():\n    return 1"],
    ["example.go", "package main\nfunc main() {}"],
    ["example.java", "public class Example {}"],
    ["example.cpp", "int main() { return 0; }"],
    ["example.cs", "public class Example {}"],
    ["example.json", '{ "enabled": true }'],
    ["example.yaml", "enabled: true"],
    ["example.html", "<main>Example</main>"],
    ["example.css", ".item { color: red; }"],
    ["example.sql", "SELECT id FROM example"],
    ["example.sh", "if true; then echo hello; fi"],
    ["example.dart", "void main() { print('hello'); }"],
    ["example.scala", "object Main { val x = 1 }"],
    ["Dockerfile", "FROM alpine:latest"],
    ["example.ps1", 'Write-Host "hello"'],
  ])("highlights %s while preserving exact source", (path, text) => {
    const { container } = render(
      <HighlightedCode path={path} content={text} lineNumbers findSource />,
    );
    const pre = container.querySelector("pre");
    expect(pre?.textContent).toBe(text);
    expect(pre?.querySelector("span")).not.toBeNull();
    expect(
      container.querySelector("[data-source-line-numbers]")?.textContent,
    ).toBe(text.includes("\n") ? "1\n2" : "1");
  });

  it.each([
    ["example.tsx", 'const value = <div className="example">Hello</div>;'],
    ["example.jsx", "const value = <span>Hello</span>;"],
    ["example.rs", 'fn main() { println!("hello"); }'],
    ["example.vue", "<template><div>Hello</div></template>"],
    ["example.toml", '[package]\nname = "example"'],
  ])("uses existing TextMate syntax for %s", async (path, text) => {
    const { container } = render(
      <HighlightedCode path={path} content={text} lineNumbers findSource />,
    );
    await waitFor(
      () => expect(container.querySelector("pre span[style]")).not.toBeNull(),
      { timeout: 10000 },
    );
    expect(container.querySelector("pre")?.textContent).toBe(text);
  });

  it("keeps unknown languages readable, with no embedded active markup", () => {
    const text = "<script>not an executable document</script>\nsecond";
    const { container } = render(
      <HighlightedCode
        path="example.unknown-extension"
        content={text}
        lineNumbers
        findSource
      />,
    );
    expect(container.querySelector("pre")?.textContent).toBe(text);
    expect(container.querySelector("script")).toBeNull();
  });
});
