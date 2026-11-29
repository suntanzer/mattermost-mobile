// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {of as of$, type ObservedValueOf} from 'rxjs';
import {switchMap, distinctUntilChanged} from 'rxjs/operators';

import {observeChannel, observeChannelInfo} from '@queries/servers/channel';
import {observeConfigBooleanValue, observeConfigIntValue} from '@queries/servers/system';

import type {Database} from '@nozbe/watermelondb';
import type ChannelInfoModel from '@typings/database/models/servers/channel_info';

export const getPostInputObservables = (database: Database, channelId: string) => {
    const timeBetweenUserTypingUpdatesMilliseconds = observeConfigIntValue(database, 'TimeBetweenUserTypingUpdatesMilliseconds');
    const enableUserTypingMessage = observeConfigBooleanValue(database, 'EnableUserTypingMessages');
    const maxNotificationsPerChannel = observeConfigIntValue(database, 'MaxNotificationsPerChannel');

    const channel = observeChannel(database, channelId);

    const channelDisplayName = channel.pipe(
        switchMap((c) => of$(c?.displayName)),
    );

    const membersInChannel = channel.pipe(
        switchMap((c) => (c ? observeChannelInfo(database, c.id) : of$({memberCount: 0}))),
        switchMap((i: ChannelInfoModel) => of$(i.memberCount)),
        distinctUntilChanged(),
    );

    return {
        timeBetweenUserTypingUpdatesMilliseconds,
        enableUserTypingMessage,
        maxNotificationsPerChannel,
        channelDisplayName,
        membersInChannel,
    };
};

export type PostInputData = {
    [K in keyof ReturnType<typeof getPostInputObservables>]: ObservedValueOf<ReturnType<typeof getPostInputObservables>[K]>;
};
