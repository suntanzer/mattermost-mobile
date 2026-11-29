// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {buildStatusView, clearThreadStatusesForTests, getThreadStatuses, setThreadStatus, subscribeThreadStatus, type BridgeStatus} from './index';

const NOW = 1_000_000;
const status = (snapshot: BridgeStatus['snapshot'], extra: Partial<BridgeStatus> = {}): BridgeStatus => ({
    threadId: 't', channelId: 'c', botId: 'bot1', botName: 'Ali Claude', snapshot, updatedAt: NOW, receivedAt: NOW - 1000, ...extra,
});
const view = (input: Partial<Parameters<typeof buildStatusView>[0]>) => buildStatusView({statuses: [], typing: [], replyCount: 0, lastReplyAt: 0, now: NOW, ...input});

describe('buildStatusView', () => {
    it('pins human typing above everything', () => {
        const v = view({
            typing: [{userId: 'u', username: 'jet', at: NOW, isBot: false}],
            statuses: [status({active: {state: 'waiting_input'}})],
        });
        expect(v).toEqual({items: [{kind: 'human_typing', names: ['jet']}], pinned: true, tone: 'normal'});
    });

    it('pins waiting for the user in attention tone', () => {
        const v = view({statuses: [status({active: {state: 'waiting_input', waiting_since: NOW - 5000}})]});
        expect(v.pinned).toBe(true);
        expect(v.tone).toBe('attention');
        expect(v.items[0]).toMatchObject({kind: 'waiting', botName: 'Ali Claude'});
    });

    it('rotates bot typing, running, steered and queued while a bridge works', () => {
        const v = view({
            typing: [{userId: 'bot1', username: 'Ali Claude', at: NOW - 2000, isBot: true}],
            statuses: [status({active: {state: 'running', started_at: NOW - 180_000, activity: 'Bash: npm test'}, queued: {count: 1, position: 1, reason: 'same_thread'}, steered: 1}, {steeredAt: NOW - 5000})],
        });
        expect(v.pinned).toBe(false);
        expect(v.items.map((i) => i.kind)).toEqual(['bot_typing', 'running', 'steered', 'queued']);
        expect(v.items[1]).toMatchObject({startedAt: NOW - 180_000, activity: 'Bash: npm test', silentMs: 0});
    });

    it('flags a running bridge whose typing stopped for over 30s', () => {
        const v = view({
            typing: [{userId: 'bot1', username: 'Ali Claude', at: NOW - 45_000, isBot: true}],
            statuses: [status({active: {state: 'running', started_at: NOW - 600_000}})],
        });
        expect(v.tone).toBe('muted');
        expect(v.items).toEqual([expect.objectContaining({kind: 'running', silentMs: 45_000})]);
    });

    it('ignores a running state that was not refreshed within its ttl', () => {
        const v = view({statuses: [status({active: {state: 'running', started_at: NOW - 999_999}, ttl_ms: 90_000}, {receivedAt: NOW - 120_000})], replyCount: 3, lastReplyAt: NOW - 120_000});
        expect(v.items).toEqual([{kind: 'summary', replyCount: 3, lastReplyAt: NOW - 120_000}]);
    });

    it('shows the last result for ten minutes, then the reply summary', () => {
        const recent = view({statuses: [status({last: {state: 'completed', at: NOW - 60_000}})], replyCount: 5, lastReplyAt: NOW - 60_000});
        expect(recent.items).toEqual([{kind: 'last', state: 'completed', at: NOW - 60_000}]);
        const failed = view({statuses: [status({last: {state: 'failed', at: NOW - 60_000}})]});
        expect(failed.tone).toBe('attention');
        const old = view({statuses: [status({last: {state: 'completed', at: NOW - (11 * 60_000)}})], replyCount: 5, lastReplyAt: NOW - (11 * 60_000)});
        expect(old.items[0].kind).toBe('summary');
        expect(view({}).items).toEqual([]);
    });
});

describe('thread status store', () => {
    beforeEach(() => clearThreadStatusesForTests());

    it('keeps the newest snapshot per bot, notifies listeners and tracks steer time', () => {
        const seen: string[] = [];
        const unsubscribe = subscribeThreadStatus((url, id) => seen.push(`${url}|${id}`));
        const raw = (updated: number, steered = 0) => ({thread_id: 't', channel_id: 'c', bot_id: 'b', bot_name: 'bot', snapshot: {steered}, updated_at: updated});
        setThreadStatus('srv', raw(10), 100);
        setThreadStatus('srv', raw(5, 3), 200); // older: ignored
        expect(getThreadStatuses('srv', 't')[0].updatedAt).toBe(10);
        setThreadStatus('srv', raw(20, 1), 300);
        expect(getThreadStatuses('srv', 't')[0]).toMatchObject({updatedAt: 20, steeredAt: 300});
        setThreadStatus('srv', raw(30, 1), 400);
        expect(getThreadStatuses('srv', 't')[0].steeredAt).toBe(300);
        expect(seen).toEqual(['srv|t', 'srv|t', 'srv|t']);
        unsubscribe();
    });
});
