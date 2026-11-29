// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {type Database, Q} from '@nozbe/watermelondb';
import {combineLatest, type Observable, of as of$} from 'rxjs';
import {distinctUntilChanged, map, switchMap} from 'rxjs/operators';

import {Preferences} from '@constants';
import {getAdvanceSettingPreferenceAsBool} from '@helpers/api/preference';
import {queryPostsBetween, queryPostsInChannel, queryRecentPostsInChannel, queryThreadReplies} from '@queries/servers/post';
import {queryAdvanceSettingsPreferences} from '@queries/servers/preference';

import type PostModel from '@typings/database/models/servers/post';

// With CRT the newest cached chunk can hold only replies (no displayable root
// posts) until the first page is refetched. Fall back to the newest of the next
// chunks that does have roots so the cached history shows instead of an empty
// channel; once the refetch merges the chunks the newest one is used again.
const CRT_FALLBACK_CHUNKS = 3;
const firstNonEmpty = (results: PostModel[][]) => results.find((posts) => posts.length) ?? results[0];

// Local posts shown when no cached chunk has displayable posts. Chunk
// bookkeeping can be reset or narrowed (reconnects after missed events,
// concurrent writes) while the posts are still stored; showing them avoids an
// empty channel until the network refresh rebuilds the chunk.
export const CHANNEL_FALLBACK_POSTS = 60;

export function observeChannelHistory(database: Database, channelId: string, crt: Observable<boolean>, limit = 0) {
    const chunks = queryPostsInChannel(database, channelId).observeWithColumns(['earliest', 'latest']);
    return combineLatest([crt, chunks]).pipe(
        switchMap(([isCRTEnabled, ranges]) => {
            const rootId = isCRTEnabled ? '' : undefined;
            const fallback = () => queryRecentPostsInChannel(database, channelId, limit || CHANNEL_FALLBACK_POSTS, rootId).observe();
            if (!ranges.length) {
                return fallback().pipe(map((posts) => ({posts, isCRTEnabled})));
            }
            const candidates = ranges.slice(0, isCRTEnabled ? CRT_FALLBACK_CHUNKS : 1).map(({earliest, latest}) => {
                const query = queryPostsBetween(database, earliest, latest, Q.desc, '', channelId, rootId);
                return (limit ? query.extend(Q.take(limit)) : query).observe();
            });
            return combineLatest(candidates).pipe(
                switchMap((results) => {
                    const posts = firstNonEmpty(results);
                    return posts.length ? of$(posts) : fallback();
                }),
                map((posts) => ({posts, isCRTEnabled})),
            );
        }),
    );
}

// Diagnostics: shape of the local channel cache, e.g. "2|0/3,58/60|r120" means
// two chunks, newest has 0 root posts out of 3 posts, the next 58 of 60, and
// 120 root posts are stored locally for the channel in total.
export async function describeChannelCache(database: Database, channelId: string) {
    const ranges = await queryPostsInChannel(database, channelId).fetch();
    const shapes = await Promise.all(ranges.slice(0, CRT_FALLBACK_CHUNKS).map(async ({earliest, latest}) => {
        const [roots, all] = await Promise.all([
            queryPostsBetween(database, earliest, latest, null, '', channelId, '').fetchCount(),
            queryPostsBetween(database, earliest, latest, null, '', channelId).fetchCount(),
        ]);
        return `${roots}/${all}`;
    }));
    const stored = await queryRecentPostsInChannel(database, channelId, 0, '').fetchCount();
    return `${ranges.length}|${shapes.join(',')}|r${stored}`;
}

// A thread shows every stored reply. Thread chunks are only a hint for
// pagination; when one was narrowed or lost the list used to shrink (down to
// the root alone) and re-grow, which looked like a refresh jumping to the top.
export function observeThreadHistory(database: Database, rootId: string, limit = 0) {
    return queryThreadReplies(database, rootId, limit).observe();
}

export function observeShowJoinLeaveMessages(database: Database) {
    const name = Preferences.ADVANCED_FILTER_JOIN_LEAVE;
    return queryAdvanceSettingsPreferences(database, name).observeWithColumns(['value']).pipe(
        map((preferences) => getAdvanceSettingPreferenceAsBool(preferences, name, true)),
        distinctUntilChanged(),
    );
}
