// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {BehaviorSubject, defer} from 'rxjs';

import {sharedDatabaseObservable} from './shared_db_observable';

import type {Database} from '@nozbe/watermelondb';

describe('sharedDatabaseObservable', () => {
    it('runs one source per database and key and replays it to later subscribers', () => {
        const database = {} as Database;
        const value = new BehaviorSubject('a');
        let subscriptions = 0;
        const create = jest.fn(() => defer(() => {
            subscriptions += 1;
            return value;
        }));

        const first = sharedDatabaseObservable(database, 'k', create);
        const second = sharedDatabaseObservable(database, 'k', create);
        expect(second).toBe(first);

        const seen: string[] = [];
        const s1 = first.subscribe((v) => seen.push(`1:${v}`));
        const s2 = second.subscribe((v) => seen.push(`2:${v}`));
        value.next('b');
        expect(create).toHaveBeenCalledTimes(1);
        expect(subscriptions).toBe(1);
        expect(seen).toEqual(['1:a', '2:a', '1:b', '2:b']);

        // refCount: once unused the source is released and re-run on next use.
        s1.unsubscribe();
        s2.unsubscribe();
        const s3 = first.subscribe(() => undefined);
        expect(subscriptions).toBe(2);
        s3.unsubscribe();
    });

    it('keeps databases and keys apart', () => {
        const a = {} as Database;
        const b = {} as Database;
        const create = () => new BehaviorSubject(1);
        expect(sharedDatabaseObservable(a, 'k', create)).not.toBe(sharedDatabaseObservable(b, 'k', create));
        expect(sharedDatabaseObservable(a, 'k', create)).not.toBe(sharedDatabaseObservable(a, 'other', create));
    });
});
