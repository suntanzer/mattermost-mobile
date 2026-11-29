// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import {of as of$} from 'rxjs';
import {startWith, switchMap} from 'rxjs/operators';

import {getWarmConversation} from '@components/post_list/conversation_warmup';
import {observeThreadHistory} from '@components/post_list/observe_conversation_posts';
import {Screens} from '@constants';
import {observeMyChannel, observeChannel} from '@queries/servers/channel';
import {observeConfigValue} from '@queries/servers/system';
import {observeIsCRTEnabled, observeThreadById} from '@queries/servers/thread';

import ThreadPostList from './thread_post_list';

import type {WithDatabaseArgs} from '@typings/database/database';
import type PostModel from '@typings/database/models/servers/post';

type Props = WithDatabaseArgs & {
    rootPost: PostModel;
};

const enhanced = withObservables(['rootPost'], ({database, rootPost}: Props) => {
    const history = observeThreadHistory(database, rootPost.id);
    const warmPosts = getWarmConversation(database, Screens.THREAD, rootPost.id)?.posts;
    return {
        isCRTEnabled: observeIsCRTEnabled(database),
        channelLastViewedAt: observeMyChannel(database, rootPost.channelId).pipe(
            switchMap((myChannel) => of$(myChannel?.viewedAt)),
        ),
        posts: warmPosts ? history.pipe(startWith(warmPosts)) : history,
        teamId: observeChannel(database, rootPost.channelId).pipe(
            switchMap((channel) => of$(channel?.teamId)),
        ),
        thread: observeThreadById(database, rootPost.id),
        version: observeConfigValue(database, 'Version'),
    };
});

export default withDatabase(enhanced(ThreadPostList));
