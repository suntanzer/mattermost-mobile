// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Live bridge status per thread, pushed by the thread-topic plugin
// (WebSocket event + GET on open) and shown in the thread header.

export const THREAD_STATUS_EVENT = 'custom_com.custom.thread-topic_thread_status';
export const BOT_TYPING_WINDOW_MS = 10_000;
export const NO_RESPONSE_AFTER_MS = 30_000;
export const STEER_NOTICE_MS = 30_000;
export const LAST_RESULT_MS = 10 * 60_000;

export type BridgeSnapshot = {
    active?: {state: 'running' | 'waiting_input' | 'waiting_approval'; started_at?: number; activity?: string; waiting_since?: number} | null;
    queued?: {count: number; position: number; reason: 'same_thread' | 'slots_full'} | null;
    steered?: number;
    last?: {state: 'completed' | 'failed' | 'cancelled'; at: number} | null;
    ttl_ms?: number;
};

export type BridgeStatus = {
    threadId: string;
    channelId: string;
    botId: string;
    botName: string;
    snapshot: BridgeSnapshot;
    updatedAt: number; // server time
    receivedAt: number; // local time
    steeredAt?: number; // local time the steered count last grew
};

type Listener = (serverUrl: string, threadId: string) => void;

const statuses = new Map<string, Map<string, BridgeStatus>>();
const listeners = new Set<Listener>();
const keyOf = (serverUrl: string, threadId: string) => `${serverUrl}|${threadId}`;

type RawStatus = {thread_id: string; channel_id: string; bot_id: string; bot_name: string; snapshot: BridgeSnapshot; updated_at: number};

export function setThreadStatus(serverUrl: string, raw: RawStatus, now = Date.now()) {
    if (!raw?.thread_id || !raw.bot_id || !raw.snapshot) {
        return;
    }
    const key = keyOf(serverUrl, raw.thread_id);
    const byBot = statuses.get(key) || new Map<string, BridgeStatus>();
    const prev = byBot.get(raw.bot_id);
    if (prev && prev.updatedAt > raw.updated_at) {
        return; // out of order
    }
    const steered = raw.snapshot.steered || 0;
    byBot.set(raw.bot_id, {
        threadId: raw.thread_id,
        channelId: raw.channel_id,
        botId: raw.bot_id,
        botName: raw.bot_name,
        snapshot: raw.snapshot,
        updatedAt: raw.updated_at,
        receivedAt: now,
        steeredAt: steered > (prev?.snapshot.steered || 0) ? now : prev?.steeredAt,
    });
    statuses.set(key, byBot);
    listeners.forEach((l) => l(serverUrl, raw.thread_id));
}

export function getThreadStatuses(serverUrl: string, threadId: string): BridgeStatus[] {
    return Array.from(statuses.get(keyOf(serverUrl, threadId))?.values() || []);
}

export function subscribeThreadStatus(listener: Listener) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function clearThreadStatusesForTests() {
    statuses.clear();
}

// ---- what to show ----

export type TypingEntry = {userId: string; username: string; at: number; isBot: boolean};

export type StatusItem =
    | {kind: 'human_typing'; names: string[]}
    | {kind: 'bot_typing'; name: string}
    | {kind: 'waiting'; botName: string; since: number}
    | {kind: 'running'; botName: string; startedAt: number; activity: string; silentMs: number}
    | {kind: 'queued'; count: number; position: number; reason: 'same_thread' | 'slots_full'}
    | {kind: 'steered'; count: number}
    | {kind: 'last'; state: 'completed' | 'failed' | 'cancelled'; at: number}
    | {kind: 'summary'; replyCount: number; lastReplyAt: number};

export type StatusView = {items: StatusItem[]; pinned: boolean; tone: 'normal' | 'attention' | 'muted'};

type ViewInput = {
    statuses: BridgeStatus[];
    typing: TypingEntry[];
    replyCount: number;
    lastReplyAt: number;
    now: number;
};

function isLive(s: BridgeStatus, now: number) {
    const ttl = s.snapshot.ttl_ms || 90_000;
    return now - s.receivedAt <= ttl;
}

// Ordered items for the header's second line. Human typing and "waiting for
// you" are pinned; otherwise the line rotates through the live items.
export function buildStatusView({statuses: threadStatuses, typing, replyCount, lastReplyAt, now}: ViewInput): StatusView {
    const humans = typing.filter((t) => !t.isBot);
    if (humans.length) {
        return {items: [{kind: 'human_typing', names: humans.map((h) => h.username)}], pinned: true, tone: 'normal'};
    }

    const waiting = threadStatuses.find((s) => s.snapshot.active?.state?.startsWith('waiting'));
    if (waiting) {
        return {
            items: [{kind: 'waiting', botName: waiting.botName, since: waiting.snapshot.active?.waiting_since || waiting.receivedAt}],
            pinned: true,
            tone: 'attention',
        };
    }

    const items: StatusItem[] = [];
    let tone: StatusView['tone'] = 'normal';
    const botTyping = typing.filter((t) => t.isBot && now - t.at <= BOT_TYPING_WINDOW_MS);
    for (const t of botTyping) {
        items.push({kind: 'bot_typing', name: t.username});
    }
    for (const s of threadStatuses) {
        const active = s.snapshot.active;
        if (active?.state === 'running' && isLive(s, now)) {
            // Bridges send typing every few seconds while running; a long gap means it may be stuck.
            const lastTyping = typing.filter((t) => t.isBot && t.userId === s.botId).reduce((m, t) => Math.max(m, t.at), 0);
            const silentMs = lastTyping ? now - lastTyping : 0;
            const silent = silentMs > NO_RESPONSE_AFTER_MS;
            if (silent) {
                tone = 'muted';
            }
            items.push({kind: 'running', botName: s.botName, startedAt: active.started_at || s.receivedAt, activity: active.activity || '', silentMs: silent ? silentMs : 0});
            if ((s.snapshot.steered || 0) > 0 && s.steeredAt && now - s.steeredAt <= STEER_NOTICE_MS) {
                items.push({kind: 'steered', count: s.snapshot.steered || 0});
            }
        }
        const queued = s.snapshot.queued;
        if (queued && queued.count > 0 && isLive(s, now)) {
            items.push({kind: 'queued', count: queued.count, position: queued.position, reason: queued.reason});
        }
    }
    if (items.length) {
        return {items, pinned: items.length === 1, tone};
    }

    const last = threadStatuses.
        map((s) => s.snapshot.last).
        filter((l): l is NonNullable<BridgeSnapshot['last']> => Boolean(l)).
        sort((a, b) => b.at - a.at)[0];
    if (last && now - last.at <= LAST_RESULT_MS) {
        return {items: [{kind: 'last', state: last.state, at: last.at}], pinned: true, tone: last.state === 'failed' ? 'attention' : 'normal'};
    }
    if (replyCount > 0) {
        return {items: [{kind: 'summary', replyCount, lastReplyAt}], pinned: true, tone: 'muted'};
    }
    return {items: [], pinned: true, tone: 'normal'};
}
