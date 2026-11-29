// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {Q, type Database} from '@nozbe/watermelondb';
import {combineLatest, of as of$} from 'rxjs';
import {catchError, distinctUntilChanged, map, switchMap} from 'rxjs/operators';

import {MM_TABLES} from '@constants/database';
import {observeChannel, observeIsChannelAutotranslated} from '@queries/servers/channel';
import {observePost} from '@queries/servers/post';
import {observeThreadReplyPreview} from '@queries/servers/system';
import {observeUser} from '@queries/servers/user';

import {pickLastReply} from './last_reply';

import type PostModel from '@typings/database/models/servers/post';

const {SERVER: {POST}} = MM_TABLES;

// Everything a Threads list row shows besides the thread record itself, keyed by
// the root post id (shared by the Threads list and the topic/channel card lists).
export function observeThreadRowData(database: Database, threadId: string) {
    const post = observePost(database, threadId);

    // Observe the most recent reply — wrapped with catchError to handle DB corruption gracefully
    const lastReplyPost = database.get<PostModel>(POST).query(
        Q.where('root_id', threadId),
        Q.where('delete_at', Q.eq(0)),
        Q.sortBy('create_at', Q.desc),
        Q.take(1),
    ).observe().pipe(
        catchError(() => of$([] as PostModel[])),
        switchMap((posts) => (posts.length ? posts[0].observe().pipe(catchError(() => of$(undefined))) : of$(undefined))),
    );

    // Newest reply shown on the card: the locally stored reply, or the
    // plugin-provided preview when the server has a newer one (replies are not
    // downloaded just for the list).
    const lastReply = combineLatest([lastReplyPost, observeThreadReplyPreview(database, threadId)]).pipe(
        map(([local, preview]) => pickLastReply(local, preview)),
        distinctUntilChanged((a, b) => a?.id === b?.id && a?.message === b?.message),
    );

    const lastReplyAuthor = lastReply.pipe(
        switchMap((r) => (r?.userId ? observeUser(database, r.userId) : of$(undefined))),
        catchError(() => of$(undefined)),
    );

    return {
        post,
        channel: post.pipe(
            switchMap((p) => (p?.channelId ? observeChannel(database, p.channelId) : of$(undefined))),
        ),
        author: post.pipe(
            switchMap((u) => (u?.userId ? observeUser(database, u.userId) : of$(undefined))),
        ),
        isChannelAutotranslated: post.pipe(
            switchMap((p) => (p?.channelId ? observeIsChannelAutotranslated(database, p.channelId) : of$(undefined))),
        ),
        lastReply,
        lastReplyAuthor,
    };
}
