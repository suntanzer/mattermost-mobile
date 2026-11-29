// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useCallback, useEffect, useRef, type RefObject} from 'react';
import {Dimensions} from 'react-native';
import {runOnJS, useAnimatedReaction, useSharedValue, type SharedValue} from 'react-native-reanimated';

import {noteListScroll, recentListScroll, recordListEvent} from '@utils/perf_diag';

import type {FlatList} from '@stream-io/flat-list-mvcp';

// Distance from the newest message (scrollPosition is 0 there, even with the
// keyboard open) that still counts as "at the newest message".
export const PIN_THRESHOLD = 60;

// Row count drop that is reported as a sudden shrink, and how long the lowest
// count is remembered so a later jump can show that the list had shrunk.
const SHRINK_ROWS = 5;
const SHRINK_MEMORY_MS = 2000;

type Options = {
    listRef: RefObject<FlatList<unknown>>;
    scrollPosition: SharedValue<number>;
    keyboardHeight: SharedValue<number>;
    inputAccessoryHeight: SharedValue<number>;

    // Channels and threads stay on the newest message unless the user scrolls
    // away; permalink/highlight views do not pin.
    enabled: boolean;
    rows: number;
    diagKind?: string;
    diagId?: string;
};

// Chat-style anchoring: while the reader has not scrolled away from the newest
// message, every content change (refresh, new replies, rows resizing) keeps the
// view on the newest message. Only the user's own drag/fling unpins it, and
// returning to the newest message pins it again.
export function usePinToNewest({listRef, scrollPosition, keyboardHeight, inputAccessoryHeight, enabled, rows, diagKind, diagId}: Options) {
    const pinned = useRef(enabled);
    const interacting = useSharedValue(false);
    const lastHeight = useRef(0);
    const rowHistory = useRef<Array<{rows: number; at: number}>>([]);

    const settle = useCallback(() => {
        pinned.current = enabled && scrollPosition.value <= PIN_THRESHOLD;
    }, [enabled, scrollPosition]);

    const onScrollBeginDrag = useCallback(() => {
        interacting.value = true;
    }, [interacting]);

    // Momentum, if any, starts right after and marks interaction again.
    const onScrollEndDrag = useCallback(() => {
        interacting.value = false;
        settle();
    }, [interacting, settle]);

    const onMomentumScrollBegin = useCallback(() => {
        interacting.value = true;
    }, [interacting]);

    const onMomentumScrollEnd = useCallback(() => {
        interacting.value = false;
        settle();
    }, [interacting, settle]);

    const scrollToNewest = useCallback((source: string, animated = false) => {
        const offset = -Math.max(keyboardHeight.value, inputAccessoryHeight.value);
        noteListScroll(source);
        listRef.current?.scrollToOffset({offset, animated});
    }, [inputAccessoryHeight, keyboardHeight, listRef]);

    const pin = useCallback(() => {
        pinned.current = enabled;
    }, [enabled]);

    const unpin = useCallback((source: string) => {
        pinned.current = false;
        noteListScroll(source);
    }, []);

    const onContentSizeChange = useCallback((height: number) => {
        const changed = height !== lastHeight.current;
        lastHeight.current = height;
        if (changed && pinned.current && !interacting.value) {
            scrollToNewest('pin');
        }
    }, [interacting, scrollToNewest]);

    const minRecentRows = () => {
        const cutoff = Date.now() - SHRINK_MEMORY_MS;
        const recent = rowHistory.current.filter((r) => r.at >= cutoff);
        return recent.length ? Math.min(...recent.map((r) => r.rows)) : rows;
    };

    useEffect(() => {
        const history = rowHistory.current;
        const previous = history[history.length - 1]?.rows;
        const at = Date.now();
        rowHistory.current = [...history.filter((r) => r.at >= at - SHRINK_MEMORY_MS), {rows, at}];
        if (previous !== undefined && previous - rows >= SHRINK_ROWS && diagKind) {
            recordListEvent('list_shrink', {conv: diagKind, id: diagId, from: previous, to: rows, pinned: pinned.current});
        }
    }, [rows, diagKind, diagId]);

    const reportJump = useCallback((from: number, to: number) => {
        if (!diagKind) {
            return;
        }
        recordListEvent('list_jump', {
            conv: diagKind,
            id: diagId,
            from: Math.round(from),
            to: Math.round(to),
            rows,
            minRows2s: minRecentRows(),
            source: recentListScroll(1000) ?? 'none',
            pinned: pinned.current,
        });

    // minRecentRows reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [diagKind, diagId, rows]);

    const jumpThreshold = Dimensions.get('window').height * 1.5;
    useAnimatedReaction(
        () => scrollPosition.value,
        (current, previous) => {
            if (previous !== null && !interacting.value && Math.abs(current - previous) > jumpThreshold) {
                runOnJS(reportJump)(previous, current);
            }
        },
        [jumpThreshold, reportJump],
    );

    return {
        onContentSizeChange,
        onMomentumScrollBegin,
        onMomentumScrollEnd,
        onScrollBeginDrag,
        onScrollEndDrag,
        pin,
        scrollToNewest,
        unpin,
        isPinned: () => pinned.current,
    };
}
