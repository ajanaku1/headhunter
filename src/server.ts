import { config } from "dotenv";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { hunt } from "./services/scanner.js";
import { profileUser } from "./services/profiler.js";
import { evaluate } from "./services/evaluator.js";
import { strategize } from "./services/strategist.js";
import type { HuntRequest, EvaluateRequest, StrategizeRequest, ProfileRequest } from "./types.js";

config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = join(__dirname, "..", "public");

const app = new Hono();

// Middleware
app.use("*", cors());

// x402 Payment setup
const evmAddress = process.env.EVM_ADDRESS as `0x${string}`;
const facilitatorUrl = process.env.FACILITATOR_URL || "https://x402.org/facilitator";

if (evmAddress && facilitatorUrl) {
  const facilitatorClient = new HTTPFacilitatorClient({ url: facilitatorUrl });
  const network = "eip155:84532"; // Base Sepolia testnet

  app.use(
    paymentMiddleware(
      {
        "POST /hunt": {
          accepts: [
            {
              scheme: "exact",
              price: "$0.02",
              network,
              payTo: evmAddress,
            },
          ],
          description: "Find bounties matching your skills — scans GitHub, Algora, and more",
          mimeType: "application/json",
        },
        "POST /evaluate": {
          accepts: [
            {
              scheme: "exact",
              price: "$0.08",
              network,
              payTo: evmAddress,
            },
          ],
          description: "Deep-analyze a specific bounty — risk score, competition check, effort estimate",
          mimeType: "application/json",
        },
        "POST /strategize": {
          accepts: [
            {
              scheme: "exact",
              price: "$0.15",
              network,
              payTo: evmAddress,
            },
          ],
          description: "Generate a full solution blueprint with implementation steps and PR template",
          mimeType: "application/json",
        },
      },
      new x402ResourceServer(facilitatorClient).register(network, new ExactEvmScheme()),
    ),
  );
  console.log("  x402 payments enabled (Base Sepolia)");
} else {
  console.log("  x402 payments disabled (set EVM_ADDRESS and FACILITATOR_URL to enable)");
}

// Serve landing page for browsers, JSON API info for agents
app.get("/", (c) => {
  const accept = c.req.header("accept") || "";
  if (accept.includes("text/html")) {
    try {
      const html = readFileSync(join(publicDir, "index.html"), "utf-8");
      return c.html(html);
    } catch {
      // fall through to JSON
    }
  }
  return c.json({
    name: "HeadHunter",
    version: "1.0.0",
    description: "AI bounty hunter — finds, evaluates, and plans solutions for open-source bounties",
    x402: !!evmAddress,
    endpoints: {
      "/hunt": { method: "POST", price: "$0.02", description: "Find bounties matching your skills" },
      "/evaluate": { method: "POST", price: "$0.08", description: "Deep-analyze a specific bounty" },
      "/strategize": { method: "POST", price: "$0.15", description: "Generate a solution blueprint" },
      "/profile": { method: "POST", price: "Free", description: "Extract developer skill profile" },
    },
  });
});

// POST /hunt — Bounty discovery
app.post("/hunt", async (c) => {
  try {
    const body = await c.req.json<HuntRequest>();
    const result = await hunt(body);
    return c.json(result);
  } catch (err) {
    console.error("Hunt error:", err);
    return c.json(
      { error: "Hunt failed", message: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});

// POST /evaluate — Deep bounty analysis
app.post("/evaluate", async (c) => {
  try {
    const body = await c.req.json<EvaluateRequest>();
    if (!body.bounty_url) {
      return c.json({ error: "bounty_url is required" }, 400);
    }
    const result = await evaluate(body.bounty_url);
    return c.json(result);
  } catch (err) {
    console.error("Evaluate error:", err);
    return c.json(
      { error: "Evaluation failed", message: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});

// POST /strategize — Solution blueprint
app.post("/strategize", async (c) => {
  try {
    const body = await c.req.json<StrategizeRequest>();
    if (!body.bounty_url) {
      return c.json({ error: "bounty_url is required" }, 400);
    }
    const result = await strategize(body.bounty_url, body.depth);
    return c.json(result);
  } catch (err) {
    console.error("Strategize error:", err);
    return c.json(
      { error: "Strategy generation failed", message: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});

// POST /profile — Developer skill extraction (free, no x402)
app.post("/profile", async (c) => {
  try {
    const body = await c.req.json<ProfileRequest>();
    if (!body.github_username) {
      return c.json({ error: "github_username is required" }, 400);
    }
    const result = await profileUser(body.github_username);
    return c.json(result);
  } catch (err) {
    console.error("Profile error:", err);
    return c.json(
      { error: "Profile extraction failed", message: err instanceof Error ? err.message : "Unknown error" },
      500
    );
  }
});

const port = parseInt(process.env.PORT || "3402", 10);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`
  ╦ ╦┌─┐┌─┐┌┬┐╦ ╦┬ ┬┌┐┌┌┬┐┌─┐┬─┐
  ╠═╣├┤ ├─┤ ││╠═╣│ ││││ │ ├┤ ├┬┘
  ╩ ╩└─┘┴ ┴─┴┘╩ ╩└─┘┘└┘ ┴ └─┘┴└─

  Bounty hunter ready on port ${info.port}
  Endpoints: /hunt ($0.02) | /evaluate ($0.08) | /strategize ($0.15) | /profile (free)
  `);
});

export default app;
