// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {combineLatest, of as of$, Subscription} from 'rxjs';
import {map, switchMap} from 'rxjs/operators';

import {Screens} from '@constants';
import {observePost} from '@queries/servers/post';
import {observeIsCRTEnabled} from '@queries/servers/thread';
import {observeCurrentUser} from '@queries/servers/user';
import {logDebug} from '@utils/log';
import {preparePostList} from '@utils/post_list';
import {getTimezone} from '@utils/user';

import {createInitialPostBatch, type InitialPostBatch} from './initial_post_batch';
import {observeChannelHistory, observeShowJoinLeaveMessages, observeThreadHistory} from './observe_conversation_posts';

import type {Database} from '@nozbe/watermelondb';
import type PostModel from '@typings/database/models/servers/post';

export type ConversationScreen = typeof Screens.CHANNEL | typeof Screens.THREAD;

export const MAX_WARM_CONVERSATIONS = 30;
const MAX_WARM_POSTS = 40;
const WARM_LIFETIME = 60_000;

type WarmSnapshot = {
    batch: InitialPostBatch;

    // Only seed the screen with a complete local range. Large conversations
    // reuse the prepared rows once the normal history observer emits.
    posts?: PostModel[];
    root?: PostModel;
    isCRTEnabled: boolean;
};

type WarmEntry = {
    subscription: Subscription;
    ready: Promise<void>;
    snapshot?: WarmSnapshot;
};

const warmConversations = new WeakMap<Database, Partial<Record<ConversationScreen, Map<string, WarmEntry>>>>();

export function getWarmConversation(database: Database, screen: ConversationScreen, id: string) {
    return warmConversations.get(database)?.[screen]?.get(id)?.snapshot;
}

export function warmConversation(database: Database, screen: ConversationScreen, id: string) {
    let entries = warmConversations.get(database);
    if (!entries) {
        entries = {};
        warmConversations.set(database, entries);
    }
    const cache = entries[screen] ?? new Map<string, WarmEntry>();
    entries[screen] = cache;
    const existing = cache.get(id);
    if (existing) {
        cache.delete(id);
        cache.set(id, existing);
        return existing.ready;
    }
    if (cache.size >= MAX_WARM_CONVERSATIONS) {
        cache.values().next().value?.subscription.unsubscribe();
    }

    let finish!: () => void;
    const entry: WarmEntry = {
        subscription: new Subscription(),
        ready: new Promise((resolve) => {
            finish = resolve;
        }),
    };
    cache.set(id, entry);
    const timer = setTimeout(() => entry.subscription.unsubscribe(), WARM_LIFETIME);
    entry.subscription.add(() => {
        clearTimeout(timer);
        cache.delete(id);
        finish();
    });

    const isThread = screen === Screens.THREAD;
    const crt = observeIsCRTEnabled(database);
    const history = isThread ? combineLatest({
        posts: observeThreadHistory(database, id, MAX_WARM_POSTS),
        isCRTEnabled: crt,
    }) : observeChannelHistory(database, id, crt, MAX_WARM_POSTS);
    const rootPost = isThread ? observePost(database, id) : of$(undefined);
    const showJoinLeave = isThread ? of$(false) : observeShowJoinLeaveMessages(database);

    entry.subscription.add(combineLatest([history, rootPost, showJoinLeave, observeCurrentUser(database)]).pipe(
        switchMap(([{posts, isCRTEnabled}, root, showJoinLeaveMessages, user]) => {
            entry.snapshot = undefined;
            if (!user || (isThread ? !root || Boolean(root.deleteAt) : !posts.length)) {
                return of$(undefined);
            }

            const messages = root ? [...posts, root] : posts;
            const ordered = preparePostList(messages, 0, false, user.id, user.username, showJoinLeaveMessages, getTimezone(user.timezone || null), isThread);
            const batch = createInitialPostBatch(database, ordered, screen, isCRTEnabled);
            const snapshot = {batch, posts: posts.length < MAX_WARM_POSTS ? posts : undefined, root, isCRTEnabled};
            return batch.source ? batch.source.pipe(map(() => snapshot)) : of$(snapshot);
        }),
    ).subscribe({
        next: (snapshot) => {
            entry.snapshot = snapshot;
            finish();
        },
        error: (error: unknown) => {
            logDebug('Unable to prepare local conversation', error);
            entry.subscription.unsubscribe();
        },
    }));

    return entry.ready;
}
