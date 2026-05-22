import "dotenv/config";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { stripeServer } from "./tools/stripe.ts";
import { calendlyServer } from "./tools/calendly.ts";
import { windsorServer } from "./tools/windsor.ts";
import { supabaseServer } from "./tools/supabase.ts";
import {
  brandRulesPostToolUse,
  brandRulesUserPrompt,
} from "./hooks/brand-rules.ts";
import { initTelemetry, shutdownTelemetry, withSpan } from "./telemetry.ts";

export async function runAgent(prompt: string, opts: { maxTurns?: number } = {}) {
  initTelemetry();

  return withSpan("agent.run", async (span) => {
    const transcript: string[] = [];
    let inputTokens = 0;
    let outputTokens = 0;

    const result = query({
      prompt,
      options: {
        cwd: process.cwd(),
        settingSources: ["project"],
        permissionMode: "bypassPermissions",
        maxTurns: opts.maxTurns ?? 40,
        mcpServers: {
          stripe: stripeServer,
          calendly: calendlyServer,
          windsor: windsorServer,
          supabase: supabaseServer,
        },
        hooks: {
          PostToolUse: [{ hooks: [brandRulesPostToolUse] }],
          UserPromptSubmit: [{ hooks: [brandRulesUserPrompt] }],
        },
        systemPrompt: {
          type: "preset",
          preset: "claude_code",
          append:
            "you are running headless on a schedule. when the orchestrator prompt asks for the weekly digest, dispatch sub-agents in parallel, then call the digest-writer, then save via supabase.save_digest. emit the final markdown as your last assistant message.",
        },
      },
    });

    for await (const msg of result) {
      if (msg.type === "assistant") {
        for (const block of msg.message.content) {
          if (block.type === "text") transcript.push(block.text);
        }
      }
      if (msg.type === "result") {
        if ("usage" in msg && msg.usage) {
          inputTokens = msg.usage.input_tokens ?? 0;
          outputTokens = msg.usage.output_tokens ?? 0;
        }
        span.setAttribute("agent.input_tokens", inputTokens);
        span.setAttribute("agent.output_tokens", outputTokens);
        span.setAttribute(
          "agent.total_cost_usd",
          "total_cost_usd" in msg ? msg.total_cost_usd : 0
        );
      }
    }

    await shutdownTelemetry();
    return transcript.join("\n\n");
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const prompt =
    process.argv.slice(2).join(" ") ||
    "give me a quick health check: confirm each tool server is reachable.";
  runAgent(prompt)
    .then((out) => {
      console.log(out);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
