// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {deleteAsync, getInfoAsync, writeAsStringAsync} from 'expo-file-system';

import {isDatabaseCorruptionError, markDatabaseCorrupt, resetDatabaseIfMarkedCorrupt} from './corruption';

jest.mock('expo-file-system', () => ({
    deleteAsync: jest.fn(),
    getInfoAsync: jest.fn(),
    writeAsStringAsync: jest.fn(),
}));

describe('database corruption recovery', () => {
    beforeEach(() => jest.clearAllMocks());

    it('recognises SQLite corruption errors only', () => {
        expect(isDatabaseCorruptionError(new Error('Failed to get a row for query - sqlite error 11 (database disk image is malformed)'))).toBe(true);
        expect(isDatabaseCorruptionError(new Error('SQLITE_CORRUPT: whatever'))).toBe(true);
        expect(isDatabaseCorruptionError(new Error('sqlite error 110 (something else)'))).toBe(false);
        expect(isDatabaseCorruptionError(new Error('Network request failed'))).toBe(false);
        expect(isDatabaseCorruptionError('database disk image is malformed')).toBe(false);
    });

    it('marks the database next to its file', async () => {
        await markDatabaseCorrupt('/files/databases/', 'abc');
        expect(writeAsStringAsync).toHaveBeenCalledWith('/files/databases/abc.corrupt', expect.any(String));
    });

    it('removes the database files and marker only when marked', async () => {
        jest.mocked(getInfoAsync).mockResolvedValueOnce({exists: false} as never);
        expect(await resetDatabaseIfMarkedCorrupt('/d/', 'abc')).toBe(false);
        expect(deleteAsync).not.toHaveBeenCalled();

        jest.mocked(getInfoAsync).mockResolvedValueOnce({exists: true} as never);
        expect(await resetDatabaseIfMarkedCorrupt('/d/', 'abc')).toBe(true);
        expect(jest.mocked(deleteAsync).mock.calls.map(([path]) => path)).toEqual([
            '/d/abc.db', '/d/abc.db-journal', '/d/abc.db-wal', '/d/abc.db-shm', '/d/abc.corrupt',
        ]);
    });
});
