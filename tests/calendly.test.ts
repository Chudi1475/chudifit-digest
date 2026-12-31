import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { calendlyServer } from "../src/tools/calendly.ts";

// Shape of Calendly v2 scheduled events: event_type is a URI, name is the label.
const ACTIVE = [
  {
    uri: "https://api.calendly.com/scheduled_events/1",
    status: "active",
    name: "Free Consult Call",
    event_type: "https://api.calendly.com/event_types/AAA111",
    start_time: "2020-01-01T15:00:00Z",
    end_time: "2020-01-01T15:30:00Z",
    invitees_counter: { total: 1, active: 1, limit: 1 },
  },
  {
    uri: "https://api.calendly.com/scheduled_events/2",
    status: "active",
    name: "Coaching Check-in",
    event_type: "https://api.calendly.com/event_types/BBB222",
    start_time: "2020-01-02T15:00:00Z",
    end_time: "2020-01-02T15:30:00Z",
    invitees_counter: { total: 1, active: 1, limit: 1 },
  },
];

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function stubCalendly() {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const status = new URL(String(input)).searchParams.get("status");
    const collection = status === "active" ? ACTIVE : [];
    return new Response(JSON.stringify({ collection, pagination: {} }), { status: 200 });
  }) as typeof fetch;
}

async function call(name: string) {
  const tools = (calendlyServer as any).instance._registeredTools;
  const res = await tools[name].handler({ offset: 1 }, {});
  return JSON.parse(res.content[0].text);
}

test("consult_funnel counts consults by event name", async () => {
  stubCalendly();
  const out = await call("consult_funnel");
  assert.equal(out.consults_booked, 1);
});

test("sessions groups by readable event name", async () => {
  stubCalendly();
  const out = await call("sessions");
  assert.deepEqual(out.by_event_type, { "Free Consult Call": 1, "Coaching Check-in": 1 });
  assert.equal(out.booked, 2);
  assert.equal(out.canceled, 0);
});
