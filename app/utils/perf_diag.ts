// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {CONVERSATION_SLIDE_MS} from '@constants/navigation';
import {logInfo} from '@utils/log';

// Field timing for opening a channel or thread, collected without ADB.
// Only IDs and millisecond offsets are recorded, never message content.
// Each open writes one `[perfdiag]` JSON line to the app log, which release
// builds persist and Settings > Report a problem > App logs can export.

export type PerfDiagKind = 'channel' | 'thread';

export const PERF_DIAG_TAG = '[perfdiag]';

export const NO_CONTENT_TIMEOUT_MS = 10000;

// JS thread stall sampling while an open is in progress. A tick arriving more
// than STALL_THRESHOLD_MS late means the JS thread was busy for that long.
const STALL_TICK_MS = 16;
const STALL_THRESHOLD_MS = 50;

type Session = {
    kind: PerfDiagKind;
    id: string;
    start: number;
    marks: Record<string, number>;
    notes: Record<string, string>;
    markdown: {count: number; total: number; max: number; renderTotal: number; renderMax: number};
    js: {lastTick: number; maxGap: number; stall: number};
    rowMounts: number;
    timer?: ReturnType<typeof setTimeout>;
    sampler?: ReturnType<typeof setInterval>;
};

let active: Session | undefined;

const now = () => performance.now();
const round = (value: number) => Math.round(value * 10) / 10;

const matches = (kind: PerfDiagKind, id?: string): boolean => {
    return Boolean(active && active.kind === kind && (id === undefined || active.id === id));
};

function flush(outcome: string) {
    const session = active;
    if (!session) {
        return;
    }
    active = undefined;
    if (session.timer) {
        clearTimeout(session.timer);
    }
    if (session.sampler) {
        clearInterval(session.sampler);
    }

    const ms: Record<string, number> = {};
    for (const [mark, at] of Object.entries(session.marks)) {
        ms[mark] = round(at - session.start);
    }

    const summary: Record<string, unknown> = {
        v: 1,
        kind: session.kind,
        id: session.id,
        outcome,
        ms,
        ...session.notes,
        md: {
            n: session.markdown.count,
            total: round(session.markdown.total),
            max: round(session.markdown.max),
            renderTotal: round(session.markdown.renderTotal),
            renderMax: round(session.markdown.renderMax),
        },
        js: {
            maxGap: round(session.js.maxGap),
            stall: round(session.js.stall),
        },
        mounted: session.rowMounts,
    };

    // Whether the newest row was laid out before the Android slide-in finished.
    // JS sees the layout slightly after the native frame, so this is an estimate.
    if (ms.push !== undefined && ms.content !== undefined) {
        summary.slide = (ms.content - ms.push) <= CONVERSATION_SLIDE_MS ? 'before_end' : 'after_end';
    }

    logInfo(`${PERF_DIAG_TAG} ${JSON.stringify(summary)}`);
}

export function beginConversationOpen(kind: PerfDiagKind, id: string) {
    if (active) {
        flush('superseded');
    }
    const start = now();
    const session: Session = {
        kind,
        id,
        start,
        marks: {},
        notes: {},
        markdown: {count: 0, total: 0, max: 0, renderTotal: 0, renderMax: 0},
        js: {lastTick: start, maxGap: 0, stall: 0},
        rowMounts: 0,
    };
    session.timer = setTimeout(() => {
        if (active === session) {
            flush('no_content');
        }
    }, NO_CONTENT_TIMEOUT_MS);
    session.sampler = setInterval(() => {
        const tick = now();
        const gap = tick - session.js.lastTick;
        session.js.lastTick = tick;
        session.js.maxGap = Math.max(session.js.maxGap, gap);
        if (gap > STALL_THRESHOLD_MS) {
            session.js.stall += gap - STALL_TICK_MS;
        }
    }, STALL_TICK_MS);
    active = session;
}

// The first occurrence of each mark wins; later re-renders do not move it.
export function markConversationOpen(kind: PerfDiagKind, mark: string, id?: string) {
    if (active && matches(kind, id) && active.marks[mark] === undefined) {
        active.marks[mark] = now();
    }
}

export function noteConversationOpen(kind: PerfDiagKind, id: string, key: string, value: string) {
    if (active && matches(kind, id) && active.notes[key] === undefined) {
        active.notes[key] = value;
    }
}

// The first laid-out newest message row ends the open (see Post onLayout).
export function markConversationContent(kind: PerfDiagKind, id: string) {
    if (!matches(kind, id)) {
        return;
    }
    markConversationOpen(kind, 'content', id);
    flush('content');
}

export function recordMarkdownParse(durationMs: number) {
    if (!active) {
        return;
    }
    active.markdown.count += 1;
    active.markdown.total += durationMs;
    active.markdown.max = Math.max(active.markdown.max, durationMs);
}

export function recordMarkdownRender(durationMs: number) {
    if (!active) {
        return;
    }
    active.markdown.renderTotal += durationMs;
    active.markdown.renderMax = Math.max(active.markdown.renderMax, durationMs);
}

// Message rows mounted while the open is in progress (first commit and any
// rows added before the newest row was laid out).
export function recordConversationRowMount() {
    if (active) {
        active.rowMounts += 1;
    }
}

type DiagFields = Record<string, string | number | boolean | undefined>;

// One-off cache events (posts or chunks removed). IDs and counts only.
export function recordCacheEvent(event: string, fields: DiagFields) {
    logInfo(`${PERF_DIAG_TAG} ${JSON.stringify({v: 1, kind: 'cache', event, ...fields})}`);
}

// Unexpected list movement (jumps, sudden shrinks). Offsets and counts only.
export function recordListEvent(event: string, fields: DiagFields) {
    logInfo(`${PERF_DIAG_TAG} ${JSON.stringify({v: 1, kind: 'list', event, ...fields})}`);
}

// The most recent programmatic list scroll and who issued it, so a recorded
// jump can name its likely source.
let lastListScroll: {source: string; at: number} | undefined;

export function noteListScroll(source: string) {
    lastListScroll = {source, at: now()};
}

export function recentListScroll(withinMs: number) {
    if (lastListScroll && now() - lastListScroll.at <= withinMs) {
        return lastListScroll.source;
    }
    return undefined;
}

export function perfDiagNow() {
    return now();
}

export function resetPerfDiagForTests() {
    if (active?.timer) {
        clearTimeout(active.timer);
    }
    if (active?.sampler) {
        clearInterval(active.sampler);
    }
    active = undefined;
    lastListScroll = undefined;
}
