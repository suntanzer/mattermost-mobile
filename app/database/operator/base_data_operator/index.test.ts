// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import DatabaseManager from '@database/manager';
import {logWarning} from '@utils/log';

import type Model from '@nozbe/watermelondb/Model';

jest.mock('@utils/log', () => ({...jest.requireActual('@utils/log'), logWarning: jest.fn()}));

describe('batchRecords', () => {
    const serverUrl = 'batch.test.com';

    afterEach(() => DatabaseManager.destroyServerDatabase(serverUrl));

    it('logs the failure message instead of an empty error object', async () => {
        await DatabaseManager.init([serverUrl]);
        const {database, operator} = DatabaseManager.serverDatabases[serverUrl]!;
        jest.spyOn(database, 'write').mockRejectedValueOnce(new Error('Cannot update a record with pending changes'));

        await operator.batchRecords([{} as Model], 'fetchPostThread');

        expect(logWarning).toHaveBeenCalledWith('batchRecords error ', 'fetchPostThread', 'Error: Cannot update a record with pending changes');
    });
});
