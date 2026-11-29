// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {of as of$, type Observable, type ObservedValueOf} from 'rxjs';
import {map, shareReplay, switchMap} from 'rxjs/operators';

import {getDisplayNamePreferenceAsBool} from '@helpers/api/preference';
import {observePost, observePostAuthor, queryPostReplies} from '@queries/servers/post';
import {queryDisplayNamePreferences} from '@queries/servers/preference';
import {observeConfigBooleanValue} from '@queries/servers/system';
import {observeTeammateNameDisplay, observeUser} from '@queries/servers/user';

import type {Database} from '@nozbe/watermelondb';
import type PostModel from '@typings/database/models/servers/post';

function createHeaderSettings(database: Database) {
    const share = <T>(source: Observable<T>) => source.pipe(shareReplay({bufferSize: 1, refCount: true}));
    return {
        enablePostUsernameOverride: share(observeConfigBooleanValue(database, 'EnablePostUsernameOverride')),
        isCustomStatusEnabled: share(observeConfigBooleanValue(database, 'EnableCustomUserStatuses')),
        isMilitaryTime: share(queryDisplayNamePreferences(database).observeWithColumns(['value']).pipe(
            map((prefs) => getDisplayNamePreferenceAsBool(prefs, 'use_military_time')),
        )),
        teammateNameDisplay: share(observeTeammateNameDisplay(database)),
        hideGuestTags: share(observeConfigBooleanValue(database, 'HideGuestTags')),
    };
}

const headerSettings = new WeakMap<Database, ReturnType<typeof createHeaderSettings>>();

export const getPostHeaderObservables = (database: Database, post: PostModel, differentThreadSequence: boolean) => {
    let settings = headerSettings.get(database);
    if (!settings) {
        settings = createHeaderSettings(database);
        headerSettings.set(database, settings);
    }

    const author = observePostAuthor(database, post);
    const commentCount = queryPostReplies(database, post.rootId || post.id).observeCount();
    const rootPostAuthor = differentThreadSequence ? observePost(database, post.rootId).pipe(switchMap((root) => {
        if (root) {
            return observeUser(database, root.userId);
        }

        return of$(null);
    })) : of$(null);

    return {
        ...settings,
        author,
        commentCount,
        rootPostAuthor,
    };
};

export type PostHeaderData = {
    [K in keyof ReturnType<typeof getPostHeaderObservables>]: ObservedValueOf<ReturnType<typeof getPostHeaderObservables>[K]>;
};
