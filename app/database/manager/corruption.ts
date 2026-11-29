// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {deleteAsync, getInfoAsync, writeAsStringAsync} from 'expo-file-system';

// A server database can be corrupted ("database disk image is malformed"), for
// example when another SQLite copy in the process touched the file mid-write.
// Its contents are a cache of server data, so recovery is to drop the file on the
// next launch and let the normal entry flow download everything again. Login
// credentials live outside this file and are kept.

const MARKER_SUFFIX = '.corrupt';
const DATABASE_FILE_SUFFIXES = ['.db', '.db-journal', '.db-wal', '.db-shm'];

const CORRUPTION_PATTERN = /database disk image is malformed|SQLITE_CORRUPT|sqlite error 11\b/i;

export function isDatabaseCorruptionError(error: unknown) {
    if (!(error instanceof Error)) {
        return false;
    }
    return CORRUPTION_PATTERN.test(`${error.message}\n${error.stack ?? ''}`);
}

export async function markDatabaseCorrupt(directory: string, databaseName: string) {
    await writeAsStringAsync(`${directory}${databaseName}${MARKER_SUFFIX}`, String(Date.now()));
}

// Returns true when the database files were removed and will be recreated empty.
export async function resetDatabaseIfMarkedCorrupt(directory: string, databaseName: string) {
    const marker = `${directory}${databaseName}${MARKER_SUFFIX}`;
    const info = await getInfoAsync(marker);
    if (!info.exists) {
        return false;
    }
    for (const suffix of DATABASE_FILE_SUFFIXES) {
        // eslint-disable-next-line no-await-in-loop
        await deleteAsync(`${directory}${databaseName}${suffix}`, {idempotent: true});
    }
    await deleteAsync(marker, {idempotent: true});
    return true;
}
