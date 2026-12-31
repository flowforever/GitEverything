import assert from "node:assert/strict";
import test from "node:test";
import process from "node:process";
import { fileURLToPath } from "node:url";

test("platform capability SDK declarations type-check closed known payload and reject direct provider argument", async (context) => {
  let ts;
  try {
    ts = (await import("typescript")).default;
  } catch (error) {
    if (
      process.env.GD_EXPECT_DEPS !== "1" &&
      error?.code === "ERR_MODULE_NOT_FOUND" &&
      /Cannot find package [\x27\x22]typescript[\x27\x22]/.test(error.message)
    ) {
      context.skip(
        "TypeScript dependency absent in installless guard; installed project TSC includes the persistent fixture.",
      );
      return;
    }
    throw error;
  }
  const fixture = fileURLToPath(
    new URL("../src/test/capability-services.types.ts", import.meta.url),
  );
  const options = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    types: [],
    skipLibCheck: false,
  };
  const program = ts.createProgram([fixture], options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.deepEqual(
    diagnostics.map((d) =>
      ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    ),
    [],
  );
});
