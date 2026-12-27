// Minimal MCP stdio client, enough to drive either candidate the same way.
import { spawn } from "node:child_process";

export async function connect(command, args, env = {}) {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
  const pending = new Map();
  let buffer = "";
  let stderr = "";
  let nextId = 1;
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-8_000); });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
      else waiter.resolve(message.result);
    }
  });
  const failAll = (reason) => {
    for (const waiter of pending.values()) waiter.reject(new Error(`${reason}: ${stderr}`));
    pending.clear();
  };
  child.on("error", (error) => failAll(error.message));
  child.on("exit", (code) => failAll(`driver exited with ${code}`));

  const request = (method, params = {}, timeout = 30_000) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out: ${stderr}`)); }, timeout);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });

  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "driver-comparison", version: "1" },
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  return {
    listTools: async () => (await request("tools/list")).tools,
    call: (name, args = {}, timeout) => request("tools/call", { name, arguments: args }, timeout),
    close: () => child.kill(),
  };
}
