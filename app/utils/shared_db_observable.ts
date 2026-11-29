// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {shareReplay} from 'rxjs/operators';

import type {Database} from '@nozbe/watermelondb';
import type {Observable} from 'rxjs';

// Many components inside every message row (markdown links, @mentions, ~channel
// mentions, avatars, reactions) observe the same database values: config,
// current user, current team channels. Each subscription used to run its own
// query, and with JSI those queries block the JS thread while a conversation
// opens. Sharing one replayed source per database and key runs the query once
// while any row is subscribed; later subscribers receive the value immediately.
// refCount keeps it live only while subscribed, so values are never stale.

const MAX_KEYS = 500;
const shared = new WeakMap<Database, Map<string, Observable<unknown>>>();

export function sharedDatabaseObservable<T>(database: Database, key: string, create: () => Observable<T>): Observable<T> {
    let entries = shared.get(database);
    if (!entries) {
        entries = new Map();
        shared.set(database, entries);
    }

    let observable = entries.get(key) as Observable<T> | undefined;
    if (!observable) {
        if (entries.size >= MAX_KEYS) {
            // Evicted entries keep serving their current subscribers.
            const oldest = entries.keys().next().value;
            if (oldest !== undefined) {
                entries.delete(oldest);
            }
        }
        observable = create().pipe(shareReplay({bufferSize: 1, refCount: true}));
        entries.set(key, observable);
    }
    return observable;
}
