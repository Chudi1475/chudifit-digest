import { WebClient } from "@slack/web-api";

const slack = new WebClient(process.env.SLACK_BOT_TOKEN);
const CHANNEL = process.env.SLACK_CHANNEL_ID ?? "";

export async function postDigest(weekLabel: string, body: string) {
  if (!CHANNEL) {
    console.log("[slack] no channel configured, skipping post");
    return;
  }
  await slack.chat.postMessage({
    channel: CHANNEL,
    text: `weekly digest: ${weekLabel}`,
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: `weekly digest — ${weekLabel}` },
      },
      {
        type: "section",
        text: { type: "mrkdwn", text: body.slice(0, 2900) },
      },
      ...(body.length > 2900
        ? [
            {
              type: "section" as const,
              text: { type: "mrkdwn" as const, text: body.slice(2900, 5800) },
            },
          ]
        : []),
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `<https://github.com/Chudi1475/chudifit-digest|source> · run ${process.env.GITHUB_RUN_ID ?? "local"}`,
          },
        ],
      },
    ],
  });
}
