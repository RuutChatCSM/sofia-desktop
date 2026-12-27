import { writeFileSync } from "node:fs";
import { connect } from "./mcp.mjs";

const [output, command, ...args] = process.argv.slice(2);
const driver = await connect(command, args);
const tools = await driver.listTools();
writeFileSync(output, JSON.stringify(tools, null, 2));
console.log(`${tools.length} tools: ${tools.map((tool) => tool.name).join(", ")}`);
driver.close();
