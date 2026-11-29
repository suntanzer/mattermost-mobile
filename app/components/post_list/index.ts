// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';
import {of as of$} from 'rxjs';
import {map, switchMap} from 'rxjs/operators';

import {observeIsChannelAutotranslated} from '@queries/servers/channel';
import {queryAllCustomEmojis} from '@queries/servers/custom_emoji';
import {observeIsPostAcknowledgementsEnabled} from '@queries/servers/post';
import {querySavedPostsPreferences} from '@queries/servers/preference';
import {observeConfigBooleanValue} from '@queries/servers/system';
import {observeCurrentUser} from '@queries/servers/user';
import {mapCustomEmojiNames} from '@utils/emoji/helpers';
import {getTimezone} from '@utils/user';

import PostList from './post_list';

import type {WithDatabaseArgs} from '@typings/database/database';

type OwnProps = {
    channelId: string;
} & WithDatabaseArgs;

const enhancedWithoutPosts = withObservables(['channelId'], ({database, channelId}: OwnProps) => {
    const currentUser = observeCurrentUser(database);
    const isChannelAutotranslated = observeIsChannelAutotranslated(database, channelId);
    return {
        appsEnabled: observeConfigBooleanValue(database, 'FeatureFlagAppsEnabled'),
        currentTimezone: currentUser.pipe((switchMap((user) => of$(getTimezone(user?.timezone || null))))),
        currentUserId: currentUser.pipe((switchMap((user) => of$(user?.id)))),
        currentUsername: currentUser.pipe((switchMap((user) => of$(user?.username)))),
        customEmojiNames: queryAllCustomEmojis(database).observeWithColumns(['name']).pipe(
            switchMap((customEmojis) => of$(mapCustomEmojiNames(customEmojis))),
        ),
        isPostAcknowledgementEnabled: observeIsPostAcknowledgementsEnabled(database),
        isChannelAutotranslated,
    };
});

// Keep this subscription independent of the posts array. withObservables renders
// no updates while resubscribing, delaying background sync, pagination and new
// messages behind an unrelated saved-preference query. Saved IDs are server scoped.
const toSavedIds = (preferences: Array<{name: string}>) => new Set(preferences.map((preference) => preference.name));

const enhanced = withObservables([], ({database}: WithDatabaseArgs) => {
    return {
        savedPostIds: querySavedPostsPreferences(database).observeWithColumns(['name']).pipe(
            map(toSavedIds),
        ),
    };
});

export default React.memo(withDatabase(enhancedWithoutPosts(enhanced(PostList))));
