// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import {switchMap} from 'rxjs/operators';

import {queryAllChannelsForTeam} from '@queries/servers/channel';
import {observeCurrentTeamId} from '@queries/servers/system';
import {observeTeam} from '@queries/servers/team';
import {sharedDatabaseObservable} from '@utils/shared_db_observable';

import ChannelMention from './channel_mention';

import type {Database} from '@nozbe/watermelondb';
import type {WithDatabaseArgs} from '@typings/database/database';
import type {Observable} from 'rxjs';

const observeTeamChannels = (database: Database, currentTeamId: Observable<string>) => currentTeamId.pipe(
    switchMap((id) => queryAllChannelsForTeam(database, id).observeWithColumns(['display_name'])),
);

const observeCurrentTeam = (database: Database, currentTeamId: Observable<string>) => currentTeamId.pipe(
    switchMap((id) => observeTeam(database, id)),
);

const enhance = withObservables([], ({database}: WithDatabaseArgs) => {
    const currentTeamId = sharedDatabaseObservable(database, 'currentTeamId', () => observeCurrentTeamId(database));
    const channels = sharedDatabaseObservable(database, 'currentTeamChannelsByDisplayName', () => observeTeamChannels(database, currentTeamId));
    const team = sharedDatabaseObservable(database, 'currentTeam', () => observeCurrentTeam(database, currentTeamId));

    return {
        channels,
        currentTeamId,
        team,
    };
});

export default withDatabase(enhance(ChannelMention));
