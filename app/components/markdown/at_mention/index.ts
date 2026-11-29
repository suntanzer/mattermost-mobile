// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import {switchMap} from 'rxjs/operators';

import {queryGroupsByName, queryGroupMembershipForMember} from '@queries/servers/group';
import {observeCurrentUserId} from '@queries/servers/system';
import {observeTeammateNameDisplay, queryUsersLike} from '@queries/servers/user';
import {sharedDatabaseObservable} from '@utils/shared_db_observable';

import AtMention from './at_mention';

import type {Database} from '@nozbe/watermelondb';
import type {WithDatabaseArgs} from '@typings/database/database';
import type {Observable} from 'rxjs';

const observeMyGroupMemberships = (database: Database, currentUserId: Observable<string>) => currentUserId.pipe(
    switchMap((userId) => queryGroupMembershipForMember(database, userId).observe()),
);

const enhance = withObservables(['mentionName'], ({database, mentionName}: {mentionName: string} & WithDatabaseArgs) => {
    const currentUserId = sharedDatabaseObservable(database, 'currentUserId', () => observeCurrentUserId(database));
    const teammateNameDisplay = sharedDatabaseObservable(database, 'teammateNameDisplay', () => observeTeammateNameDisplay(database));

    let mn = mentionName.toLowerCase();
    if ((/[._-]$/).test(mn)) {
        mn = mn.substring(0, mn.length - 1);
    }

    return {
        currentUserId,
        teammateNameDisplay,
        users: sharedDatabaseObservable(database, `usersLike:${mn}`, () => queryUsersLike(database, mn).observeWithColumns(['username'])),
        groups: sharedDatabaseObservable(database, `groupsByName:${mn}`, () => queryGroupsByName(database, mn).observeWithColumns(['name'])),
        groupMemberships: sharedDatabaseObservable(database, 'currentUserGroupMemberships', () => observeMyGroupMemberships(database, currentUserId)),
    };
});

export default withDatabase(enhance(AtMention));
