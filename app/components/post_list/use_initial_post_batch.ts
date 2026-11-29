// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useDatabase} from '@nozbe/watermelondb/react';
import {useEffect, useMemo, useState} from 'react';

import {Screens} from '@constants';
import {noteConversationOpen} from '@utils/perf_diag';

import {getWarmConversation} from './conversation_warmup';
import {createInitialPostBatch, getInitialPostRows, type InitialPostBatch, matchesInitialPostBatch} from './initial_post_batch';

import type {PostList} from '@typings/components/post_list';

// Prepare the same first batch the native list mounts so date rows do not
// appear ahead of the actual messages. Adopt an already prepared batch when
// its posts and layout inputs still match the live list.
export const useInitialPostBatch = (identity: string, items: PostList, location: string, isCRTEnabled?: boolean, conversationId?: string, currentUserId?: string) => {
    const database = useDatabase();
    const state = useMemo((): {
        database: typeof database;
        identity: string;
        batch?: InitialPostBatch;
        signature?: string;
        presented?: boolean;
    } => ({database, identity}), [database, identity]);
    const [readySource, setReadySource] = useState<InitialPostBatch['source']>();
    const [failure, setFailure] = useState<{state: typeof state; error: unknown}>();

    const firstPosts = getInitialPostRows(items);
    const signature = JSON.stringify([location, isCRTEnabled, firstPosts.map(({value}) => [value.currentPost.id, value.previousPost?.id, value.nextPost?.id])]);
    if (!state.presented && state.signature !== signature) {
        state.signature = signature;
        const isConversation = location === Screens.CHANNEL || location === Screens.THREAD;
        const warm = conversationId && isConversation ? getWarmConversation(database, location, conversationId)?.batch : undefined;

        const warmMatches = Boolean(warm && matchesInitialPostBatch(warm, items, location, isCRTEnabled, currentUserId));
        if (conversationId && isConversation) {
            let warmState = warm ? 'stale' : 'miss';
            if (warmMatches) {
                warmState = 'hit';
            }
            noteConversationOpen(location === Screens.CHANNEL ? 'channel' : 'thread', conversationId, 'warm', warmState);
        }
        if (warm && warmMatches) {
            state.batch = warm;
            state.presented = true;
        } else {
            state.batch = createInitialPostBatch(database, items, location, isCRTEnabled);
        }
    }
    const batch = state.batch!;
    const source = batch.source;
    useEffect(() => {
        const subscription = source?.subscribe({
            next: () => {
                if (!state.presented && state.batch === batch) {
                    state.presented = true;
                    setReadySource(source);
                }
            },
            error: (error: unknown) => setFailure({state, error}),
        });
        return () => subscription?.unsubscribe();
    }, [batch, source, state]);

    if (failure?.state === state) {
        throw failure.error;
    }
    return {ready: !source || state.presented || readySource === source, cache: batch.cache};
};
