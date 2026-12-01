import type { CapturedReport } from './live';

export const DEFAULT_REPORT_TOOL = 'file_incident_report';

export interface CaptureReportOptions {
  /** True when officer hands-free auto-submit is enabled. */
  handsFree?: boolean;
}

export interface ToolCallItem {
  type?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
}

export interface LiveEvent {
  type?: string;
  event_id?: string;
  client_event_id?: string;
  delta?: string;
  start_ms?: number;
  end_ms?: number;
  reason?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  item?: ToolCallItem;
  error?: { code?: string; message?: string; type?: string; param?: string };
  event?: { type?: string; item?: ToolCallItem; call_id?: string; name?: string; arguments?: string };
  delegation?: { id?: string; target?: string };
}

/**
 * Extract a completed function call from either a GPT-Live `response.event`
 * wrapper or a top-level Realtime `response.function_call_arguments.done` /
 * `response.output_item.done` event.
 */
export function extractToolCall(ev: LiveEvent, fallbackToolName = DEFAULT_REPORT_TOOL): ToolCallItem | null {
  if (ev.type === 'response.event') {
    const inner = ev.event;
    if (inner?.type === 'response.output_item.done' && inner.item?.type === 'function_call') {
      return inner.item;
    }
    if (inner?.type === 'response.function_call_arguments.done' && typeof inner.call_id === 'string' && inner.call_id) {
      return {
        type: 'function_call',
        call_id: inner.call_id,
        name: typeof inner.name === 'string' && inner.name ? inner.name : fallbackToolName,
        arguments: typeof inner.arguments === 'string' ? inner.arguments : '{}',
      };
    }
    return null;
  }
  if (ev.type === 'response.output_item.done' && ev.item?.type === 'function_call') {
    return ev.item;
  }
  if (ev.type === 'response.function_call_arguments.done' && typeof ev.call_id === 'string' && ev.call_id) {
    return {
      type: 'function_call',
      call_id: ev.call_id,
      name: typeof ev.name === 'string' && ev.name ? ev.name : fallbackToolName,
      arguments: typeof ev.arguments === 'string' ? ev.arguments : '{}',
    };
  }
  return null;
}

/**
 * Resolve one OpenAI Live/Realtime function call over the data channel:
 * deduplicate by `call_id`, emit `response.item.create` (`function_call_output`)
 * followed by `response.create` so the session never deadlocks, and then notify
 * the UI callback inside a try/catch.
 */
export function dispatchLiveToolCall(opts: {
  item: ToolCallItem;
  toolName: string;
  handsFree: boolean;
  handledCalls: Set<string>;
  send: (payload: Record<string, unknown>) => boolean;
  onReport?: (report: CapturedReport) => void;
}): boolean {
  const callId = typeof opts.item.call_id === 'string' ? opts.item.call_id : '';
  if (!callId || opts.handledCalls.has(callId)) return false;
  opts.handledCalls.add(callId);

  const name = opts.item.name ?? '';
  let report: CapturedReport | null = null;
  let result: Record<string, unknown>;
  if (name !== opts.toolName) {
    result = { filed: false, error: `Unknown tool: ${name || '(unnamed)'}` };
  } else {
    try {
      const parsed = JSON.parse(opts.item.arguments || '{}') as unknown;
      const captured = captureReport(parsed, { handsFree: opts.handsFree });
      report = captured.report;
      result = captured.result;
    } catch {
      result = { filed: false, error: 'The arguments were not valid JSON; nothing was filed.' };
    }
  }

  opts.send({
    type: 'response.item.create',
    event_id: `tool-${callId}`,
    item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(result) },
  });
  opts.send({ type: 'response.create', event_id: `continue-${callId}` });

  if (report) {
    try {
      opts.onReport?.(report);
    } catch (err) {
      console.error('[live] onReport callback failed:', err);
    }
  }
  return true;
}

/**
 * The interviewer's `file_incident_report` tool, run in the browser by either
 * voice line: check the fields, hand the report to the draft, and say what to
 * read back. `args` comes from the model, so nothing in it is trusted.
 */
export function captureReport(
  args: unknown,
  opts: CaptureReportOptions = {},
): { report: CapturedReport | null; result: Record<string, unknown> } {
  const a = (args && typeof args === 'object' ? args : {}) as Partial<CapturedReport>;
  if (typeof a.category !== 'string' || typeof a.description !== 'string' || !a.description.trim()) {
    return { report: null, result: { filed: false, error: 'category and description are required; nothing was filed.' } };
  }
  const priority = typeof a.priority === 'number' ? a.priority : typeof a.priority === 'string' ? Number(a.priority) : undefined;
  const report: CapturedReport = {
    ...a,
    category: a.category,
    description: a.description.trim(),
    priority: priority && priority >= 1 && priority <= 4 ? priority : undefined,
    location_hint: typeof a.location_hint === 'string' ? a.location_hint.trim() : undefined,
    subjects: Array.isArray(a.subjects) ? a.subjects.slice(0, 6) : [],
    vehicles: Array.isArray(a.vehicles) ? a.vehicles.slice(0, 6) : [],
  };
  return {
    report,
    result: {
      filed: true,
      category: report.category,
      priority: report.priority ?? null,
      location_hint: report.location_hint || (report.at_reporter_location ? "the caller's business" : null),
      note: opts.handsFree
        ? "The report is queued for hands-free auto-submission on the officer's screen."
        : "The draft report is on the caller's screen; they will review it, add photos and press send to get it to the officers.",
    },
  };
}
