import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { WorkspaceToolbar } from "@/components/workspace-toolbar";
import { TabPanel } from "@/features/repository/TabPanel";

function Search() {
  const [value, setValue] = useState("");
  return (
    <input
      aria-label="Toolbar search"
      value={value}
      onChange={(e) => setValue(e.target.value)}
    />
  );
}

describe("WorkspaceToolbar", () => {
  it("keeps the same search element and value while docking and undocking", async () => {
    const target = document.createElement("div");
    document.body.append(target);
    const user = userEvent.setup();
    const view = render(
      <WorkspaceToolbar>
        <Search />
      </WorkspaceToolbar>,
    );
    const search = screen.getByRole("textbox", { name: "Toolbar search" });
    await user.type(search, "definition");
    view.rerender(
      <WorkspaceToolbar host={target}>
        <Search />
      </WorkspaceToolbar>,
    );
    expect(within(target).getByRole("textbox")).toBe(search);
    expect(search).toHaveValue("definition");
    expect(search).toHaveFocus();
    view.rerender(
      <WorkspaceToolbar>
        <Search />
      </WorkspaceToolbar>,
    );
    expect(target).toBeEmptyDOMElement();
    expect(screen.getByRole("textbox")).toBe(search);
    expect(search).toHaveValue("definition");
    target.remove();
  });

  it("detaches a hidden panel's toolbar without losing its own search", async () => {
    const target = document.createElement("div");
    document.body.append(target);
    const user = userEvent.setup();
    function tabs(first: boolean) {
      return (
        <>
          <TabPanel active={first}>
            <WorkspaceToolbar host={first ? target : null}>
              <Search />
            </WorkspaceToolbar>
          </TabPanel>
          <TabPanel active={!first}>
            <WorkspaceToolbar host={!first ? target : null}>
              <button type="button">Repo actions</button>
            </WorkspaceToolbar>
          </TabPanel>
        </>
      );
    }
    const view = render(tabs(true));
    await user.type(within(target).getByRole("textbox"), "original");
    view.rerender(tabs(false));
    expect(within(target).queryByRole("textbox")).toBeNull();
    expect(
      within(target).getByRole("button", { name: "Repo actions" }),
    ).toBeVisible();
    view.rerender(tabs(true));
    expect(within(target).queryByRole("button")).toBeNull();
    expect(within(target).getByRole("textbox")).toHaveValue("original");
    target.remove();
  });
});
