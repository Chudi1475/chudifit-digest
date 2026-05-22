import { z } from "zod";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } }
);

export const supabaseServer = createSdkMcpServer({
  name: "supabase",
  version: "1.0.0",
  tools: [
    tool(
      "save_digest",
      "Persist a generated digest. The week field is the Sunday-Saturday range label, e.g. 'may 11 to may 17'.",
      {
        week: z.string(),
        body_md: z.string(),
        metrics_json: z.record(z.string(), z.unknown()),
      },
      async ({ week, body_md, metrics_json }) => {
        const { data, error } = await supabase
          .from("digests")
          .insert({
            week_label: week,
            body_md,
            metrics: metrics_json,
            created_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (error) {
          return {
            content: [{ type: "text", text: `error: ${error.message}` }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ saved: true, id: data?.id }),
            },
          ],
        };
      }
    ),

    tool(
      "previous_digest",
      "Fetch last week's saved digest so the writer can reference deltas.",
      {},
      async () => {
        const { data, error } = await supabase
          .from("digests")
          .select("week_label, body_md, metrics")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) {
          return {
            content: [{ type: "text", text: `error: ${error.message}` }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: "text",
              text: data ? JSON.stringify(data, null, 2) : "no prior digest",
            },
          ],
        };
      }
    ),

    tool(
      "log_run",
      "Record an agent run for observability (timing, token counts, status).",
      {
        run_id: z.string(),
        status: z.enum(["ok", "partial", "failed"]),
        duration_ms: z.number(),
        input_tokens: z.number().optional(),
        output_tokens: z.number().optional(),
        notes: z.string().optional(),
      },
      async (input) => {
        const { error } = await supabase.from("agent_runs").insert({
          ...input,
          created_at: new Date().toISOString(),
        });
        if (error) {
          return {
            content: [{ type: "text", text: `error: ${error.message}` }],
            isError: true,
          };
        }
        return { content: [{ type: "text", text: "logged" }] };
      }
    ),
  ],
});
