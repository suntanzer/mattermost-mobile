// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {combineLatest} from 'rxjs';
import {shareReplay, switchMap, take} from 'rxjs/operators';

import {observeCurrentUser} from '@queries/servers/user';

import {INITIAL_BATCH_TO_RENDER} from './config';
import {getPostObservables} from './post/observables';

import type {PostObservationCache} from './post/observation_cache';
import type {Database} from '@nozbe/watermelondb';
import type {PostList} from '@typings/components/post_list';

export function getInitialPostRows(items: PostList) {
    return items.slice(0, INITIAL_BATCH_TO_RENDER).filter((item) => item.type === 'post');
}

export function createInitialPostBatch(database: Database, items: PostList, location: string, isCRTEnabled?: boolean) {
    const firstPosts = getInitialPostRows(items);
    const cache: PostObservationCache = {
        rows: new Map(),
        currentUser: observeCurrentUser(database).pipe(shareReplay({bufferSize: 1, refCount: true})),
    };
    const source = firstPosts.length ? combineLatest([
        cache.currentUser,
        cache.currentUser.pipe(
            take(1),
            switchMap((currentUser) => {
                const rows = firstPosts.map(({value}) => {
                    const props = {
                        database,
                        currentUser,
                        isCRTEnabled,
                        location,
                        post: value.currentPost,
                        previousPost: value.previousPost,
                        nextPost: value.nextPost,
                    };
                    const data = combineLatest(getPostObservables(props)).pipe(shareReplay({bufferSize: 1, refCount: true}));
                    cache.rows.set(props.post.id, {props, data});
                    return data;
                });
                return combineLatest(rows);
            }),
        ),
    ]).pipe(shareReplay({bufferSize: 1, refCount: true})) : undefined;

    return {cache, source};
}

export type InitialPostBatch = ReturnType<typeof createInitialPostBatch>;

export function matchesInitialPostBatch(batch: InitialPostBatch, items: PostList, location: string, isCRTEnabled?: boolean, currentUserId?: string) {
    const rows = getInitialPostRows(items);
    return rows.length > 0 && rows.every(({value}) => {
        const props = batch.cache.rows.get(value.currentPost.id)?.props;
        return props && props.post === value.currentPost && props.previousPost === value.previousPost &&
            props.nextPost === value.nextPost && props.location === location && props.isCRTEnabled === isCRTEnabled &&
            props.currentUser?.id === currentUserId;
    });
}
