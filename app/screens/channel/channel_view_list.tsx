// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Thread cards (default) or the message list, per channel; switched from the
// channel header and remembered on this device.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';

import {observeChannelViewModeForChannel} from '@queries/servers/channel';
import {type ChannelViewMode} from '@queries/servers/system';

import ChannelCards from './channel_cards';
import ChannelPostList from './channel_post_list';

import type {WithDatabaseArgs} from '@typings/database/database';
import type PostModel from '@typings/database/models/servers/post';
import type {FlatList, GestureResponderEvent} from 'react-native';

type Props = {
    channelId: string;
    viewMode: ChannelViewMode;
    listRef: React.RefObject<FlatList<string | PostModel>>;
    onTouchMove?: (event: GestureResponderEvent) => void;
    onTouchEnd?: () => void;
};

export function ChannelViewList({channelId, viewMode, listRef, onTouchMove, onTouchEnd}: Props) {
    if (viewMode === 'cards') {
        return (
            <ChannelCards
                channelId={channelId}
                onTouchMove={onTouchMove}
                onTouchEnd={onTouchEnd}
            />
        );
    }
    return (
        <ChannelPostList
            channelId={channelId}
            listRef={listRef}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
        />
    );
}

const enhanced = withObservables(['channelId'], ({database, channelId}: WithDatabaseArgs & {channelId: string}) => ({
    viewMode: observeChannelViewModeForChannel(database, channelId),
}));

export default withDatabase(enhanced(ChannelViewList));
