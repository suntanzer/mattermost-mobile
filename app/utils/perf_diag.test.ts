// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {logInfo} from '@utils/log';

import {
    beginConversationOpen,
    markConversationContent,
    markConversationOpen,
    noteConversationOpen,
    NO_CONTENT_TIMEOUT_MS,
    PERF_DIAG_TAG,
    recordMarkdownParse,
    recordCacheEvent,
    recordConversationRowMount,
    recordMarkdownRender,
    resetPerfDiagForTests,
} from './perf_diag';

jest.mock('@utils/log', () => ({logInfo: jest.fn()}));

const lastSummary = () => {
    const calls = jest.mocked(logInfo).mock.calls;
    const line = calls[calls.length - 1][0] as string;
    expect(line.startsWith(`${PERF_DIAG_TAG} `)).toBe(true);
    return JSON.parse(line.slice(PERF_DIAG_TAG.length + 1));
};

describe('perf_diag', () => {
    let clock = 0;

    beforeEach(() => {
        jest.useFakeTimers();
        jest.mocked(logInfo).mockClear();
        clock = 1000;
        jest.spyOn(performance, 'now').mockImplementation(() => clock);
        resetPerfDiagForTests();
    });

    afterEach(() => {
        resetPerfDiagForTests();
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    it('writes one line with relative marks, notes and markdown totals', () => {
        beginConversationOpen('channel', 'c1');
        clock = 1020;
        markConversationOpen('channel', 'switched', 'c1');
        clock = 1030;
        markConversationOpen('channel', 'push');
        clock = 1040;
        markConversationOpen('channel', 'push');
        noteConversationOpen('channel', 'c1', 'warm', 'hit');
        noteConversationOpen('channel', 'c1', 'warm', 'miss');
        recordMarkdownParse(2);
        recordMarkdownParse(5);
        recordMarkdownRender(4);
        recordMarkdownRender(1);
        recordConversationRowMount();
        recordConversationRowMount();
        clock = 1150;
        markConversationContent('channel', 'c1');

        expect(logInfo).toHaveBeenCalledTimes(1);
        expect(lastSummary()).toEqual({
            v: 1,
            kind: 'channel',
            id: 'c1',
            outcome: 'content',
            ms: {switched: 20, push: 30, content: 150},
            warm: 'hit',
            md: {n: 2, total: 7, max: 5, renderTotal: 5, renderMax: 4},
            js: {maxGap: 0, stall: 0},
            mounted: 2,
            slide: 'before_end',
        });
    });

    it('flags content laid out after the slide-in finished', () => {
        beginConversationOpen('channel', 'c1');
        markConversationOpen('channel', 'push');
        clock = 1000 + 281;
        markConversationContent('channel', 'c1');
        expect(lastSummary().slide).toBe('after_end');
    });

    it('ignores marks for a different conversation or kind', () => {
        beginConversationOpen('thread', 'r1');
        markConversationOpen('channel', 'push');
        markConversationOpen('thread', 'batch_ready', 'other');
        markConversationContent('thread', 'other');
        expect(logInfo).not.toHaveBeenCalled();

        markConversationContent('thread', 'r1');
        expect(lastSummary().ms).toEqual({content: 0});
    });

    it('closes an unfinished open when another starts', () => {
        beginConversationOpen('channel', 'c1');
        beginConversationOpen('channel', 'c2');
        expect(lastSummary()).toMatchObject({id: 'c1', outcome: 'superseded'});
    });

    it('reports no_content after the timeout and ignores later content', () => {
        beginConversationOpen('channel', 'c1');
        jest.advanceTimersByTime(NO_CONTENT_TIMEOUT_MS);
        expect(lastSummary()).toMatchObject({id: 'c1', outcome: 'no_content'});

        markConversationContent('channel', 'c1');
        expect(logInfo).toHaveBeenCalledTimes(1);
    });

    it('measures JS thread stalls while an open is in progress', () => {
        beginConversationOpen('thread', 'r1');
        clock += 16;
        jest.advanceTimersByTime(16);
        clock += 216;
        jest.advanceTimersByTime(16);
        markConversationContent('thread', 'r1');
        expect(lastSummary().js).toEqual({maxGap: 216, stall: 200});

        clock += 500;
        jest.advanceTimersByTime(100);
        expect(logInfo).toHaveBeenCalledTimes(1);
    });

    it('does not record markdown outside an open', () => {
        recordMarkdownParse(3);
        recordMarkdownRender(3);
        beginConversationOpen('channel', 'c1');
        markConversationContent('channel', 'c1');
        expect(lastSummary().md).toEqual({n: 0, total: 0, max: 0, renderTotal: 0, renderMax: 0});
    });

    it('records cache events with ids and counts only', () => {
        recordCacheEvent('channel_posts_deleted', {id: 'c1', posts: 300, chunks: 2});
        expect(lastSummary()).toEqual({v: 1, kind: 'cache', event: 'channel_posts_deleted', id: 'c1', posts: 300, chunks: 2});
    });
});
