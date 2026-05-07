import { PTSLClient } from '../grpc/client.js';
import { CommandId } from '../grpc/commands.js';

/**
 * Pro Tools event subscription tools (PT 2025.06+).
 *
 * Workflow:
 *   1. subscribe_track_events  → register interest in track-level state changes
 *   2. poll_events             → drain events for a time window, return array
 *   3. unsubscribe_events      → cancel subscriptions when done
 *
 * Design notes:
 *   - PTSL has only ONE Poll session per connection — concurrent poll_events is rejected
 *     with closedReason='busy' so the caller knows the second call did nothing.
 *   - Subscribe is per-track for track events (track_id required in event_data_json).
 *   - Subscription state lives PT-side, but is keyed to the PTSL connection's session_id.
 *     If the MCP server restarts, the new session_id will not see old subscriptions →
 *     the caller must re-subscribe after every MCP-server restart.
 */

const DEFAULT_TRACK_EVENTS = [
  'EId_TrackMuteStateChanged',
  'EId_TrackSoloStateChanged',
  'EId_TrackNameChanged',
];

// Caps to protect against runaway requests (DoS prevention).
const MAX_TRACKS_PER_CALL = 64;
const MAX_EVENTS_PER_TRACK = 16;
const TRACK_ID_REGEX = /^\{[0-9a-fA-F-]{8,80}\}$/;

export const eventsTools = [
  {
    name: 'subscribe_track_events',
    description:
      'Subscribe to PTSL events for one or more tracks (mute / solo / name changes by default). ' +
      'Per-track filter is required for track events. Idempotent — re-subscribing has no effect. ' +
      'NOTE: subscriptions are tied to the PTSL connection; re-subscribe after every MCP server restart.',
    inputSchema: {
      type: 'object',
      properties: {
        track_ids: {
          type: 'array',
          items: { type: 'string' },
          description: `List of track UUIDs to monitor. Get from get_track_list. Cap: ${MAX_TRACKS_PER_CALL} per call.`,
        },
        events: {
          type: 'array',
          items: { type: 'string' },
          description: `EventId strings to subscribe. Default: ${DEFAULT_TRACK_EVENTS.join(', ')}. Cap: ${MAX_EVENTS_PER_TRACK}.`,
        },
      },
      required: ['track_ids'],
    },
  },
  {
    name: 'poll_events',
    description:
      'Drain Pro Tools events for a time window (default 3000 ms) or until max_events is reached, ' +
      'then return the collected array. Concurrent poll_events calls are rejected with ' +
      'closedReason="busy" (PTSL allows only one Poll per session).',
    inputSchema: {
      type: 'object',
      properties: {
        window_ms: {
          type: 'number',
          description: 'How long to collect events (default 3000, max 10000)',
          default: 3000,
        },
        max_events: {
          type: 'number',
          description: 'Cap on events returned (default 100, max 500)',
          default: 100,
        },
      },
    },
  },
  {
    name: 'unsubscribe_events',
    description:
      'Cancel event subscriptions. Without args = cancels every subscription this MCP-server session ' +
      'has issued (uses internal bookkeeping). With track_ids/events specified, cancels just those.',
    inputSchema: {
      type: 'object',
      properties: {
        track_ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Track UUIDs to unsubscribe (optional, default = unsubscribe all tracked subscriptions)',
        },
        events: {
          type: 'array',
          items: { type: 'string' },
          description: `EventId strings to unsubscribe (optional, default = ${DEFAULT_TRACK_EVENTS.join(', ')})`,
        },
      },
    },
  },
];

export async function handleEventsTool(toolName: string, args: any, client: PTSLClient): Promise<any> {
  switch (toolName) {
    case 'subscribe_track_events':
      return await subscribeTrackEvents(client, args);
    case 'poll_events':
      return await pollEvents(client, args);
    case 'unsubscribe_events':
      return await unsubscribeEvents(client, args);
    default:
      throw new Error(`Unknown events tool: ${toolName}`);
  }
}

function validateAndBuildEntries(
  trackIds: any,
  events: any
): { entries: Array<{ event_id: string; event_data_json: string }>; error?: string } {
  if (!Array.isArray(trackIds)) return { entries: [], error: 'track_ids must be an array' };
  if (trackIds.length === 0) return { entries: [], error: 'track_ids must contain at least one UUID' };
  if (trackIds.length > MAX_TRACKS_PER_CALL) return { entries: [], error: `track_ids exceeds cap (${MAX_TRACKS_PER_CALL})` };
  for (const t of trackIds) {
    if (typeof t !== 'string') return { entries: [], error: 'track_ids must be strings' };
    if (!TRACK_ID_REGEX.test(t)) return { entries: [], error: `Invalid track_id format: "${t.slice(0, 60)}"` };
  }
  const evtList = (Array.isArray(events) && events.length > 0)
    ? events.slice(0, MAX_EVENTS_PER_TRACK)
    : DEFAULT_TRACK_EVENTS;
  for (const e of evtList) {
    if (typeof e !== 'string' || !e.startsWith('EId_')) {
      return { entries: [], error: `Invalid event_id: "${String(e).slice(0, 40)}"` };
    }
  }
  const entries: Array<{ event_id: string; event_data_json: string }> = [];
  for (const trackId of trackIds) {
    for (const evt of evtList) {
      entries.push({
        event_id: evt,
        event_data_json: JSON.stringify({ track_id: trackId }),
      });
    }
  }
  return { entries };
}

async function subscribeTrackEvents(client: PTSLClient, args: any) {
  const { entries, error } = validateAndBuildEntries(args.track_ids, args.events);
  if (error) {
    return { content: [{ type: 'text', text: `subscribe_track_events validation: ${error}` }], isError: true };
  }
  try {
    const response = await client.sendRequest(CommandId.SubscribeToEvents, { events: entries });
    client.recordSubscriptions(entries);
    const trackCount = new Set(entries.map((e) => e.event_data_json)).size;
    const eventTypes = Array.from(new Set(entries.map((e) => e.event_id)));
    return {
      content: [
        {
          type: 'text',
          text:
            `**SubscribeToEvents OK**\n` +
            `- Tracks: ${trackCount}\n` +
            `- Event types: ${eventTypes.join(', ')}\n` +
            `- Total subscriptions: ${entries.length}\n` +
            `- Active subscriptions in client tracker: ${client.getActiveSubscriptionsAsEntries().length}\n` +
            `- Header status: ${response.header?.status || 'unknown'}`,
        },
      ],
    };
  } catch (e: any) {
    return { content: [{ type: 'text', text: `SubscribeToEvents failed: ${e.message || String(e)}` }], isError: true };
  }
}

async function pollEvents(client: PTSLClient, args: any) {
  const windowMs = Math.min(Math.max(Number(args.window_ms) || 3000, 100), 10000);
  const maxEvents = Math.min(Math.max(Number(args.max_events) || 100, 1), 500);

  const result = await client.collectStreamingEvents(CommandId.PollEvents, {}, windowMs, maxEvents);

  const summary = result.events
    .map((evt: any, i: number) => {
      const eid = evt?.event_id || '(unknown)';
      const data = evt?.event_data_parsed ?? evt?.event_data_json ?? evt;
      const dataStr = typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data).slice(0, 200);
      return `${i + 1}. ${eid}  ${dataStr}`;
    })
    .join('\n');

  return {
    content: [
      {
        type: 'text',
        text:
          `**PollEvents result**\n` +
          `- Events: ${result.events.length}\n` +
          `- Elapsed: ${result.elapsedMs} ms\n` +
          `- Closed reason: ${result.closedReason}\n` +
          (result.error ? `- Error: ${result.error}\n` : '') +
          (result.events.length > 0 ? `\n${summary}\n` : '\n(no events received in window)'),
      },
    ],
  };
}

async function unsubscribeEvents(client: PTSLClient, args: any) {
  let entries: Array<{ event_id: string; event_data_json: string }>;
  if (Array.isArray(args.track_ids) && args.track_ids.length > 0) {
    const { entries: built, error } = validateAndBuildEntries(args.track_ids, args.events);
    if (error) {
      return { content: [{ type: 'text', text: `unsubscribe_events validation: ${error}` }], isError: true };
    }
    entries = built;
  } else {
    entries = client.getActiveSubscriptionsAsEntries();
    if (entries.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: '**UnsubscribeFromEvents**\nNo active subscriptions tracked client-side. Nothing to send.',
          },
        ],
      };
    }
  }

  try {
    const response = await client.sendRequest(CommandId.UnsubscribeFromEvents, { events: entries });
    client.clearSubscriptions(entries);
    return {
      content: [
        {
          type: 'text',
          text:
            `**UnsubscribeFromEvents**\n` +
            `- Entries cancelled: ${entries.length}\n` +
            `- Active subscriptions remaining: ${client.getActiveSubscriptionsAsEntries().length}\n` +
            `- Header status: ${response.header?.status || 'unknown'}`,
        },
      ],
    };
  } catch (e: any) {
    return { content: [{ type: 'text', text: `UnsubscribeFromEvents failed: ${e.message || String(e)}` }], isError: true };
  }
}
