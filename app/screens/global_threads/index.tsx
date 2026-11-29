// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import {distinctUntilChanged, switchMap} from '@nozbe/watermelondb/utils/rx';
import React, {type ComponentProps} from 'react';
import {View} from 'react-native';
import {of as of$} from 'rxjs';

import {observeCurrentTeamId, observeGlobalThreadsTab} from '@queries/servers/system';
import {queryThreadsInTeam} from '@queries/servers/thread';

import GlobalThreads from './global_threads';
import GlobalThreadsNavigationHeader from './navigation_header';

import type {WithDatabaseArgs} from '@typings/database/database';

const enhanced = withObservables([], ({database}: WithDatabaseArgs) => {
    const teamId = observeCurrentTeamId(database);
    const unreadsCount = teamId.pipe(switchMap((id) => queryThreadsInTeam(database, id, {onlyUnreads: true, hasReplies: true, isFollowing: true}).observeCount(false)));
    const hasUnreads = unreadsCount.pipe(
        switchMap((count) => of$(count > 0)),
        distinctUntilChanged(),
    );
    return {
        teamId,
        hasUnreads,
        globalThreadsTab: observeGlobalThreadsTab(database),
    };
});

const ObservedGlobalThreads = withDatabase(enhanced(GlobalThreads));

// The navigation bar is independent of tabs and unread-count queries. Mount it
// immediately and keep the same native view when the observed content arrives.
const GlobalThreadsScreen = (props: ComponentProps<typeof ObservedGlobalThreads>) => (
    <View style={{flex: 1}}>
        <GlobalThreadsNavigationHeader componentId={props.componentId}/>
        <ObservedGlobalThreads
            {...props}
            showHeader={false}
        />
    </View>
);

export default GlobalThreadsScreen;
