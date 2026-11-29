// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// A Threads-list row for any root post id: uses the stored thread record when
// there is one, otherwise a minimal stand-in (root posts without replies, or
// threads not synced to this device), so topic and channel card lists render
// exactly like the Threads list.

import {Q} from '@nozbe/watermelondb';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';
import {of as of$} from 'rxjs';
import {catchError, switchMap} from 'rxjs/operators';

import {MM_TABLES} from '@constants/database';
import {observeThreadRowData} from '@screens/global_threads/threads_list/thread/row_data';
import Thread from '@screens/global_threads/threads_list/thread/thread';

import type {WithDatabaseArgs} from '@typings/database/database';
import type ThreadModel from '@typings/database/models/servers/thread';
import type {AvailableScreens} from '@typings/screens/navigation';

const {SERVER: {THREAD}} = MM_TABLES;

type OuterProps = {
    threadId: string;
    location: AvailableScreens;
    teammateNameDisplay: string;
    testID: string;

    // Used when the device has no thread record for this root post.
    fallbackReplyCount?: number;
    fallbackLastReplyAt?: number;
};

type InnerProps = OuterProps & Omit<React.ComponentProps<typeof Thread>, 'thread' | 'location' | 'teammateNameDisplay' | 'testID'> & {
    threadRecord?: ThreadModel;
};

export function standInThread(threadId: string, replyCount = 0, lastReplyAt = 0) {
    return {id: threadId, replyCount, lastReplyAt, unreadReplies: 0, unreadMentions: 0, isFollowing: false} as unknown as ThreadModel;
}

function ThreadCard({threadRecord, threadId, fallbackReplyCount, fallbackLastReplyAt, post, ...rest}: InnerProps) {
    const thread = threadRecord || standInThread(threadId, fallbackReplyCount || 0, fallbackLastReplyAt || post?.createAt || 0);
    return (
        <Thread
            {...rest}
            post={post}
            thread={thread}
        />
    );
}

const enhanced = withObservables(['threadId'], ({database, threadId}: WithDatabaseArgs & OuterProps) => ({
    ...observeThreadRowData(database, threadId),
    threadRecord: database.get<ThreadModel>(THREAD).query(Q.where('id', threadId)).observe().pipe(
        switchMap((rows) => (rows.length ? rows[0].observe() : of$(undefined))),
        catchError(() => of$(undefined)),
    ),
}));

export default withDatabase(enhanced(ThreadCard));
