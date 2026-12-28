/** @jsxImportSource react */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { BackgroundProcess } from "../src/app/lib/codex-session";
import { processFolder, processName, processOutput, processUrl } from "../src/react-app/domains/session/panel/process-view";
import { RunningList } from "../src/react-app/domains/session/surface/activity-status";

const devServer: BackgroundProcess = {
  itemId: "call-1",
  processId: "proc-1",
  command: "pnpm --filter @sofia/app dev",
  cwd: "/repo/sofia-app",
  status: "running",
  aggregatedOutput: "ready in 320ms",
};
const served = { ...devServer, aggregatedOutput: "\u001b[32mLocal:\u001b[0m http://127.0.0.1:4173/\n" };
const nothing = () => undefined;

function render(processes: BackgroundProcess[]) {
  return renderToStaticMarkup(
    <RunningList processes={processes} stopping={null} onOutput={nothing} onOpenUrl={nothing} onStop={nothing} onStopAll={nothing} />,
  );
}

describe("what Sofia left running", () => {
  test("a server is listed by name, with Stop, and its log stays out of the list", () => {
    const markup = render([devServer]);
    expect(markup).toContain("Dev server");
    expect(markup).toContain("sofia-app");
    expect(markup).toContain('aria-label="Show output of Dev server"');
    expect(markup).toContain(">Stop<");
    expect(markup).not.toContain("Stop all");
    expect(markup).not.toContain("ready in 320ms");
  });

  test("Open appears only once a server printed its address", () => {
    expect(render([devServer])).not.toContain(">Open<");
    expect(render([served])).toContain(">Open<");
    expect(render([served])).toContain("127.0.0.1:4173");
  });

  test("several offer Stop all", () => {
    const markup = render([devServer, { ...devServer, itemId: "call-2", processId: "proc-2", command: "cargo watch -x test" }]);
    expect(markup.match(/data-testid="background-process-row"/g)).toHaveLength(2);
    expect(markup).toContain("Stop all");
  });

  test("names, folders, addresses and output are read from the process", () => {
    expect(processName({ command: "python reconcile.py" })).toBe("python reconcile.py");
    expect(processName({ command: "x", title: "Running the dev server" })).toBe("Dev server");
    expect(processFolder({ ...devServer, cwd: "C:\\work\\site" })).toBe("site");
    expect(processUrl(served)).toBe("http://127.0.0.1:4173/");
    expect(processUrl(devServer)).toBeNull();
    expect(processOutput(served)).toBe("Local: http://127.0.0.1:4173/");
  });
});
