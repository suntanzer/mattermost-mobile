// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {combineLatest, type ObservedValueOf} from 'rxjs';
import {shareReplay} from 'rxjs/operators';

import {observeConfigBooleanValue, observeConfigIntValue, observeIfHighlightWithoutNotificationHasLicense} from '@queries/servers/system';
import {observeCurrentUser} from '@queries/servers/user';

import type {Database} from '@nozbe/watermelondb';

// Resolve text and its markdown configuration before the message row is mounted.
// Nested withObservables wrappers initially render null, leaving a header-only row.
const createPostTextData = (database: Database) => combineLatest({
    currentUser: observeCurrentUser(database),
    isHighlightWithoutNotificationLicensed: observeIfHighlightWithoutNotificationHasLicense(database),
    markdownOptions: combineLatest({
        enableLatex: observeConfigBooleanValue(database, 'EnableLatex'),
        enableInlineLatex: observeConfigBooleanValue(database, 'EnableInlineLatex'),
        maxNodes: observeConfigIntValue(database, 'MaxMarkdownNodes'),
        minimumHashtagLength: observeConfigIntValue(database, 'MinimumHashtagLength'),
    }),
}).pipe(shareReplay({bufferSize: 1, refCount: true}));

const postTextData = new WeakMap<Database, ReturnType<typeof createPostTextData>>();

export const observePostTextData = (database: Database) => {
    let data = postTextData.get(database);
    if (!data) {
        data = createPostTextData(database);
        postTextData.set(database, data);
    }
    return data;
};

export type PostTextData = ObservedValueOf<ReturnType<typeof observePostTextData>>;
