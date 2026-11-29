// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';
import {concat, of as of$} from 'rxjs';
import {distinctUntilChanged, filter, map, shareReplay, switchMap, take} from 'rxjs/operators';

import {getWarmConversation} from '@components/post_list/conversation_warmup';
import {observeChannelHistory, observeShowJoinLeaveMessages} from '@components/post_list/observe_conversation_posts';
import {Screens} from '@constants';
import {observeMyChannel} from '@queries/servers/channel';
import {observeIsCRTEnabled} from '@queries/servers/thread';

import ChannelPostList from './channel_post_list';

import type {WithDatabaseArgs} from '@typings/database/database';

const enhanced = withObservables(['channelId'], ({database, channelId}: {channelId: string} & WithDatabaseArgs) => {
    const isCRTEnabledObserver = observeIsCRTEnabled(database).pipe(shareReplay({bufferSize: 1, refCount: true}));
    const history = observeChannelHistory(database, channelId, isCRTEnabledObserver).pipe(map(({posts}) => posts));
    const warm = getWarmConversation(database, Screens.CHANNEL, channelId);
    const warmPosts = warm?.posts;
    const initialHistory = isCRTEnabledObserver.pipe(
        take(1),
        filter((isCRTEnabled) => isCRTEnabled === warm?.isCRTEnabled),
        map(() => warmPosts!),
    );

    return {
        isCRTEnabled: isCRTEnabledObserver,
        lastViewedAt: observeMyChannel(database, channelId).pipe(
            switchMap((myChannel) => of$(myChannel?.viewedAt)),
            distinctUntilChanged(),
        ),
        posts: warmPosts ? concat(initialHistory, history) : history,
        shouldShowJoinLeaveMessages: observeShowJoinLeaveMessages(database),
    };
});

export default React.memo(withDatabase(enhanced(ChannelPostList)));
