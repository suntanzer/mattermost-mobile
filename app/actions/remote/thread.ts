// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {markTeamThreadsAsRead, markThreadAsViewed, processReceivedThreads, switchToThread, updateTeamThreadsSync, updateThread} from '@actions/local/thread';
import {fetchThreadUpdates} from '@actions/remote/post';
import {fetchUsersByIds} from '@actions/remote/user';
import {General} from '@constants';
import {SYSTEM_IDENTIFIERS} from '@constants/database';
import DatabaseManager from '@database/manager';
import {removeDuplicatesModels} from '@helpers/database';
import PushNotifications from '@init/push_notifications';
import AppsManager from '@managers/apps_manager';
import NetworkManager from '@managers/network_manager';
import {getPostById} from '@queries/servers/post';
import {getConfigValue, getCurrentChannelId, getCurrentTeamId, getThreadReplyPreviews, type ThreadReplyPreviewMap} from '@queries/servers/system';
import {getIsCRTEnabled, getThreadById, getTeamThreadsSyncData} from '@queries/servers/thread';
import {getCurrentUser} from '@queries/servers/user';
import {getFullErrorMessage} from '@utils/errors';
import {logDebug, logError} from '@utils/log';
import {beginConversationOpen, noteConversationOpen, perfDiagNow, recordCacheEvent} from '@utils/perf_diag';
import {showThreadFollowingSnackbar} from '@utils/snack_bar';
import {getThreadsListEdges} from '@utils/thread';
import {setThreadStatus} from '@utils/thread_status';

import {forceLogoutIfNecessary} from './session';

import type {Client} from '@client/rest';
import type {Database} from '@nozbe/watermelondb';
import type Model from '@nozbe/watermelondb/Model';

type FetchThreadsOptions = {
    before?: string;
    after?: string;
    perPage?: number;
    deleted?: boolean;
    unread?: boolean;
    since?: number;
    totalsOnly?: boolean;
    excludeDirect?: boolean;
};

enum Direction {
    Up,
    Down,
}

const threadEntryRefreshes = new WeakMap<Database, Map<string, ReturnType<typeof fetchThreadUpdates>>>();

function refreshThreadOnEntry(database: Database, serverUrl: string, rootId: string) {
    let pending = threadEntryRefreshes.get(database);
    if (!pending) {
        pending = new Map();
        threadEntryRefreshes.set(database, pending);
    }
    const requests = pending;

    // Only replies newer than the newest stored one are fetched; an up to date
    // thread costs one small request and no database write.
    const refresh = requests.get(rootId) ?? fetchThreadUpdates(serverUrl, rootId).finally(() => {
        requests.delete(rootId);
    });
    requests.set(rootId, refresh);
    return refresh;
}

const MAX_PREVIEW_THREADS = 200;
const MAX_STORED_PREVIEWS = 500;

// The Threads list shows each thread's newest reply. The stock threads API
// only returns root posts, so this asks the custom thread-topic plugin for the
// newest reply of every listed thread in one request and stores the previews
// (plus any missing authors) in a single write. Replies are not downloaded;
// without the plugin the list falls back to locally stored replies.
export async function syncThreadReplyPreviews(serverUrl: string, threads: Thread[], groupLabel?: RequestGroupLabel) {
    const ids = threads.filter((t) => t.reply_count > 0).map((t) => t.id).slice(0, MAX_PREVIEW_THREADS);
    if (!ids.length) {
        return {previews: 0};
    }
    const started = perfDiagNow();
    try {
        const {database, operator} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
        const client = NetworkManager.getClient(serverUrl);
        const {previews = []} = await client.getThreadPreviews(ids, groupLabel);

        const stored = await getThreadReplyPreviews(database);
        const merged: ThreadReplyPreviewMap = {...stored};
        for (const p of previews) {
            merged[p.thread_id] = {post_id: p.post_id, user_id: p.user_id, message: p.message, create_at: p.create_at};
        }
        const trimmed = Object.fromEntries(
            Object.entries(merged).sort(([, a], [, b]) => b.create_at - a.create_at).slice(0, MAX_STORED_PREVIEWS),
        );

        const userIds = [...new Set(previews.map((p) => p.user_id))];
        const {users = []} = await fetchUsersByIds(serverUrl, userIds, true, groupLabel);
        const models: Model[] = [];
        if (users.length) {
            models.push(...await operator.handleUsers({users, prepareRecordsOnly: true}));
        }
        models.push(...await operator.handleSystem({
            systems: [{id: SYSTEM_IDENTIFIERS.THREAD_REPLY_PREVIEWS, value: trimmed}],
            prepareRecordsOnly: true,
        }));
        await operator.batchRecords(models, 'syncThreadReplyPreviews');

        recordCacheEvent('thread_previews', {requested: ids.length, returned: previews.length, users: users.length, ms: Math.round(perfDiagNow() - started)});
        return {previews: previews.length};
    } catch (error) {
        recordCacheEvent('thread_previews_failed', {requested: ids.length, ms: Math.round(perfDiagNow() - started)});
        logDebug('error on syncThreadReplyPreviews', getFullErrorMessage(error));
        return {error};
    }
}

export const fetchAndSwitchToThread = async (serverUrl: string, rootId: string, isFromNotification = false, groupLabel?: RequestGroupLabel) => {
    const database = DatabaseManager.serverDatabases[serverUrl]?.database;
    if (!database) {
        return {error: `${serverUrl} database not found`};
    }

    beginConversationOpen('thread', rootId);
    const cachedPost = await getPostById(database, rootId);
    noteConversationOpen('thread', rootId, 'root', cachedPost && !cachedPost.deleteAt ? 'cached' : 'fetch');
    const refresh = isFromNotification || groupLabel ? fetchThreadUpdates(serverUrl, rootId, {groupLabel}) : refreshThreadOnEntry(database, serverUrl, rootId);
    if (cachedPost && !cachedPost.deleteAt) {
        // Open the local thread immediately; database observers apply the refresh.
        refresh.catch((error) => logDebug('Background thread refresh failed', getFullErrorMessage(error)));
    } else {
        // A first visit still needs the root post before navigation can render it.
        const result = await refresh;
        if (result.error) {
            return {error: result.error};
        }
    }

    // Mark thread as read
    const isCRTEnabled = await getIsCRTEnabled(database);
    if (isCRTEnabled) {
        const post = await getPostById(database, rootId);
        if (post) {
            const thread = await getThreadById(database, rootId);
            if (thread?.isFollowing) {
                markThreadAsViewed(serverUrl, thread.id);
            }
        }
    }

    await switchToThread(serverUrl, rootId, isFromNotification);

    if (await AppsManager.isAppsEnabled(serverUrl)) {
        // Getting the post again in case we didn't had it at the beginning
        const post = await getPostById(database, rootId);
        const currentChannelId = await getCurrentChannelId(database);

        if (post) {
            if (currentChannelId === post?.channelId) {
                AppsManager.copyMainBindingsToThread(serverUrl, currentChannelId);
            } else {
                AppsManager.fetchBindings(serverUrl, post.channelId, true, groupLabel);
            }
        }
    }

    return {};
};

export const fetchThread = async (serverUrl: string, teamId: string, threadId: string, extended?: boolean) => {
    try {
        const client = NetworkManager.getClient(serverUrl);
        const thread = await client.getThread('me', teamId, threadId, extended);

        await processReceivedThreads(serverUrl, [thread], teamId);

        return {data: thread};
    } catch (error) {
        logDebug('error on fetchThread', getFullErrorMessage(error));
        forceLogoutIfNecessary(serverUrl, error);
        return {error};
    }
};

export const updateTeamThreadsAsRead = async (serverUrl: string, teamId: string) => {
    try {
        const client = NetworkManager.getClient(serverUrl);
        const data = await client.updateTeamThreadsAsRead('me', teamId);

        // Update locally
        await markTeamThreadsAsRead(serverUrl, teamId);

        return {data};
    } catch (error) {
        logDebug('error on updateTeamThreadsAsRead', getFullErrorMessage(error));
        forceLogoutIfNecessary(serverUrl, error);
        return {error};
    }
};

export const markThreadAsRead = async (serverUrl: string, teamId: string | undefined, threadId: string, updateLastViewed = true) => {
    try {
        const client = NetworkManager.getClient(serverUrl);
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);

        const timestamp = Date.now();

        // DM/GM doesn't have a teamId, so we pass the current team id
        let threadTeamId = teamId;
        if (!threadTeamId) {
            threadTeamId = await getCurrentTeamId(database);
        }
        const data = await client.markThreadAsRead('me', threadTeamId, threadId, timestamp);

        // Update locally
        await updateThread(serverUrl, threadId, {
            last_viewed_at: updateLastViewed ? timestamp : undefined,
            unread_replies: 0,
            unread_mentions: 0,
        });

        const isCRTEnabled = await getIsCRTEnabled(database);
        const post = await getPostById(database, threadId);
        if (post) {
            if (isCRTEnabled) {
                PushNotifications.removeThreadNotifications(serverUrl, threadId);
            } else {
                PushNotifications.removeChannelNotifications(serverUrl, post.channelId);
            }
        }

        return {data};
    } catch (error) {
        logDebug('error on markThreadAsRead', getFullErrorMessage(error));
        forceLogoutIfNecessary(serverUrl, error);
        return {error};
    }
};

export const markThreadAsUnread = async (serverUrl: string, teamId: string, threadId: string, postId: string) => {
    try {
        const client = NetworkManager.getClient(serverUrl);
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);

        // DM/GM doesn't have a teamId, so we pass the current team id
        let threadTeamId = teamId;
        if (!threadTeamId) {
            threadTeamId = await getCurrentTeamId(database);
        }

        const data = await client.markThreadAsUnread('me', threadTeamId, threadId, postId);

        // Update locally
        const post = await getPostById(database, postId);
        if (post) {
            await updateThread(serverUrl, threadId, {
                last_viewed_at: post.createAt - 1,
                viewed_at: post.createAt - 1,
            });
        }

        return {data};
    } catch (error) {
        logDebug('error on markThreadAsUnread', getFullErrorMessage(error));
        forceLogoutIfNecessary(serverUrl, error);
        return {error};
    }
};

export const updateThreadFollowing = async (serverUrl: string, teamId: string, threadId: string, state: boolean, showSnackBar: boolean) => {
    try {
        const client = NetworkManager.getClient(serverUrl);
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);

        // DM/GM doesn't have a teamId, so we pass the current team id
        let threadTeamId = teamId;
        if (!threadTeamId) {
            threadTeamId = await getCurrentTeamId(database);
        }

        const data = await client.updateThreadFollow('me', threadTeamId, threadId, state);

        // Update locally
        await updateThread(serverUrl, threadId, {is_following: state});

        if (showSnackBar) {
            const onUndo = () => updateThreadFollowing(serverUrl, teamId, threadId, !state, false);
            showThreadFollowingSnackbar(state, onUndo);
        }

        return {data};
    } catch (error) {
        logDebug('error on updateThreadFollowing', getFullErrorMessage(error));
        forceLogoutIfNecessary(serverUrl, error);
        return {error};
    }
};

export const fetchThreads = async (
    serverUrl: string,
    teamId: string,
    options: FetchThreadsOptions,
    direction?: Direction,
    pages?: number,
    groupLabel?: RequestGroupLabel,
) => {
    const operator = DatabaseManager.serverDatabases[serverUrl]?.operator;
    if (!operator) {
        return {error: `${serverUrl} database not found`};
    }
    const {database} = operator;

    let client: Client;
    try {
        client = NetworkManager.getClient(serverUrl);
    } catch (error) {
        return {error};
    }

    const fetchDirection = direction ?? Direction.Up;

    const currentUser = await getCurrentUser(database);
    if (!currentUser) {
        return {error: 'currentUser not found'};
    }

    const version = await getConfigValue(database, 'Version');
    const threadsData: Thread[] = [];

    let currentPage = 0;
    const fetchThreadsFunc = async (opts: FetchThreadsOptions) => {
        const {before, after, perPage = General.CRT_CHUNK_SIZE, deleted, unread, since, excludeDirect = false} = opts;

        currentPage++;
        const {threads} = await client.getThreads(
            currentUser.id, teamId,
            before, after, perPage,
            deleted, unread, since, false, version,
            excludeDirect, groupLabel,
        );
        if (threads.length) {
            // Mark all fetched threads as following
            for (const thread of threads) {
                thread.is_following = thread.is_following ?? true;
            }

            threadsData.push(...threads);

            if (threads.length === perPage && (pages == null || currentPage < pages!)) {
                const newOptions: FetchThreadsOptions = {perPage, deleted, unread, since};
                if (fetchDirection === Direction.Down) {
                    const last = threads[threads.length - 1];
                    newOptions.before = last.id;
                } else {
                    const first = threads[0];
                    newOptions.after = first.id;
                }
                await fetchThreadsFunc(newOptions);
            }
        }
    };

    try {
        await fetchThreadsFunc(options);
    } catch (error) {
        logDebug('error on fetchThreads', getFullErrorMessage(error));
        if (__DEV__) {
            throw error;
        }
        return {error};
    }

    return {error: false, threads: threadsData};
};

export const syncThreadsIfNeeded = async (
    serverUrl: string, isCRTEnabled: boolean, teams?: Team[],
    fetchOnly = false, groupLabel?: RequestGroupLabel,
) => {
    try {
        if (!isCRTEnabled) {
            return {models: []};
        }

        const {operator} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
        const promises = [];
        const models: Model[][] = [];

        if (teams?.length) {
            for (const team of teams) {
                promises.push(syncTeamThreads(serverUrl, team.id, {excludeDirect: true, fetchOnly: true, groupLabel}));
            }
        }

        if (promises.length) {
            const results = await Promise.all(promises);
            for (const r of results) {
                if (r.models?.length) {
                    models.push(r.models);
                }
            }
        }

        const flat = removeDuplicatesModels(models.flat());
        if (!fetchOnly && flat.length) {
            await operator.batchRecords(flat, 'syncThreadsIfNeeded');
        }

        return {models: flat};
    } catch (error) {
        logError('syncThreadsIfNeeded: Error', error);
        return {error, models: undefined};
    }
};

type SyncThreadOptions = {
    excludeDirect?: boolean;
    fetchOnly?: boolean;
    refresh?: boolean;
    groupLabel?: RequestGroupLabel;
}

export const syncTeamThreads = async (
    serverUrl: string,
    teamId: string,
    {
        excludeDirect = false,
        fetchOnly = false,
        refresh = false,
        groupLabel,
    }: SyncThreadOptions = {},
) => {
    try {
        const {database, operator} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
        const syncData = await getTeamThreadsSyncData(database, teamId);
        const syncDataUpdate = {
            id: teamId,
        } as TeamThreadsSync;

        const threads: Thread[] = [];

        /**
         * If Syncing for the first time,
         *     - Get all unread threads to show the right badges
         *     - Get latest threads to show by default in the global threads screen
         * Else
         *     - Get all threads since last sync
         */
        if (!syncData || !syncData?.latest) {
            const [allUnreadThreads, latestThreads] = await Promise.all([
                fetchThreads(
                    serverUrl,
                    teamId,
                    {unread: true, excludeDirect},
                    Direction.Down,
                    undefined,
                    groupLabel,
                ),
                fetchThreads(
                    serverUrl,
                    teamId,
                    {excludeDirect},
                    undefined,
                    1,
                    groupLabel,
                ),
            ]);
            if (allUnreadThreads.error || latestThreads.error) {
                return {error: allUnreadThreads.error || latestThreads.error};
            }

            if (latestThreads.threads?.length) {
                // We are fetching the threads for the first time. We get "latest" and "earliest" values.
                // At this point we may receive threads without replies, so we also check the post.create_at timestamp.
                const {earliestThread, latestThread} = getThreadsListEdges(latestThreads.threads);
                syncDataUpdate.latest = Math.max(latestThread.last_viewed_at, latestThread.last_reply_at, latestThread.post.create_at);
                syncDataUpdate.earliest = earliestThread.last_reply_at || earliestThread.post.create_at;

                threads.push(...latestThreads.threads);
            }
            if (allUnreadThreads.threads?.length) {
                const dedupe = new Set(latestThreads.threads?.map((t) => t.id));
                const unread = allUnreadThreads.threads.filter((u) => !dedupe.has(u.id));
                threads.push(...unread);
            }
        } else {
            const [allUnreadThreads, allNewThreads] = await Promise.all([
                fetchThreads(
                    serverUrl,
                    teamId,
                    {unread: true, excludeDirect},
                    Direction.Down,
                    undefined,
                    groupLabel,
                ),
                fetchThreads(
                    serverUrl,
                    teamId,
                    {deleted: true, since: refresh ? undefined : syncData.latest + 1, excludeDirect},
                    Direction.Down,
                    undefined,
                    groupLabel,
                ),
            ]);

            if (allNewThreads.error) {
                return {error: allNewThreads.error};
            }
            if (allNewThreads.threads?.length) {
                // As we are syncing, we get all new threads and we will update the "latest" value.
                const {latestThread} = getThreadsListEdges(allNewThreads.threads);
                const latestDate = Math.max(latestThread.last_reply_at, latestThread.last_viewed_at, latestThread.post.create_at);
                syncDataUpdate.latest = Math.max(syncData.latest, latestDate);

                threads.push(...allNewThreads.threads);
            }
            if (allUnreadThreads.threads?.length) {
                const dedupe = new Set(allNewThreads.threads?.map((t) => t.id));
                const unread = allUnreadThreads.threads.filter((u) => !dedupe.has(u.id));
                threads.push(...unread);
            }
        }

        const models: Model[] = [];

        if (threads.length) {
            const {error, models: threadModels = []} = await processReceivedThreads(serverUrl, threads, teamId, true);
            if (error) {
                return {error};
            }

            if (threadModels?.length) {
                models.push(...threadModels);
            }

            if (syncDataUpdate.earliest || syncDataUpdate.latest) {
                const {models: updateModels} = await updateTeamThreadsSync(serverUrl, syncDataUpdate, true);
                if (updateModels?.length) {
                    models.push(...updateModels);
                }
            }

            if (!fetchOnly && models?.length) {
                try {
                    await operator.batchRecords(models, 'syncTeamThreads');
                } catch (err) {
                    if (__DEV__) {
                        throw err;
                    }
                    return {error: err};
                }
            }
        }

        // Newest-reply previews for the thread list: one request, one write.
        syncThreadReplyPreviews(serverUrl, threads);

        return {error: false, models};
    } catch (error) {
        return {error};
    }
};

export const loadEarlierThreads = async (serverUrl: string, teamId: string, lastThreadId: string, prepareRecordsOnly = false) => {
    try {
        const {operator} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);

        /*
         * - We will fetch one page of old threads
         * - Update the sync data with the earliest thread last_reply_at timestamp
         */
        const fetchedThreads = await fetchThreads(
            serverUrl,
            teamId,
            {
                before: lastThreadId,
            },
            undefined,
            1,
        );
        if (fetchedThreads.error) {
            return {error: fetchedThreads.error};
        }

        const models: Model[] = [];
        const threads = fetchedThreads.threads || [];

        if (threads?.length) {
            const {error, models: threadModels = []} = await processReceivedThreads(serverUrl, threads, teamId, true);
            if (error) {
                return {error};
            }

            if (threadModels?.length) {
                models.push(...threadModels);
            }

            const {earliestThread} = getThreadsListEdges(threads);
            const syncDataUpdate = {
                id: teamId,
                earliest: earliestThread.last_reply_at,
            } as TeamThreadsSync;
            const {models: updateModels} = await updateTeamThreadsSync(serverUrl, syncDataUpdate, true);
            if (updateModels?.length) {
                models.push(...updateModels);
            }

            if (!prepareRecordsOnly && models?.length) {
                try {
                    await operator.batchRecords(models, 'loadEarlierThreads');
                } catch (err) {
                    if (__DEV__) {
                        throw err;
                    }
                    return {error: err};
                }
            }
        }

        // Newest-reply previews for newly loaded threads: one request, one write.
        syncThreadReplyPreviews(serverUrl, threads);

        return {models, threads};
    } catch (error) {
        return {error};
    }
};

const handlePostDeletedForChannelIfNeededBatch: Record<string, {
    timeout: NodeJS.Timeout | undefined;
    teamIds: Set<string>;
}> = {};

const handlePostDeletedForChannelIfNeededBatchTimeout = 500;

export const batchTeamThreadSync = async (serverUrl: string, teamId: string) => {
    try {
        const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
        const isCRTEnabled = await getIsCRTEnabled(database);
        if (!isCRTEnabled) {
            return;
        }

        let existingBatch = handlePostDeletedForChannelIfNeededBatch[serverUrl];
        if (!existingBatch) {
            existingBatch = {
                timeout: undefined,
                teamIds: new Set(),
            };
            handlePostDeletedForChannelIfNeededBatch[serverUrl] = existingBatch;
        }

        clearTimeout(existingBatch.timeout);

        existingBatch.teamIds.add(teamId);

        existingBatch.timeout = setTimeout(async () => {
            const batch = handlePostDeletedForChannelIfNeededBatch[serverUrl];
            if (!batch) {
                return;
            }
            delete handlePostDeletedForChannelIfNeededBatch[serverUrl];

            const includeDirect = batch.teamIds.has('');
            const teamIds = Array.from(batch.teamIds).filter((t) => t !== '');
            const promises = teamIds.map((t, idx) => syncTeamThreads(serverUrl, t, {excludeDirect: !includeDirect || idx !== 0, refresh: true, fetchOnly: false}));
            const results = await Promise.all(promises);
            for (const r of results) {
                if (r.error) {
                    logError('batchTeamThreadSync: Error', r.error);
                }
            }
        }, handlePostDeletedForChannelIfNeededBatchTimeout);
    } catch (error) {
        logError('handlePostDeletedForChannelIfNeeded: Error', error);
    }
};

// Live bridge status for an opened thread (the WebSocket keeps it current afterwards).
export async function fetchThreadBridgeStatus(serverUrl: string, threadId: string) {
    try {
        const client = NetworkManager.getClient(serverUrl);
        const {statuses = []} = await client.getThreadBridgeStatus(threadId);
        for (const raw of statuses as Array<Parameters<typeof setThreadStatus>[1]>) {
            setThreadStatus(serverUrl, raw);
        }
        return {count: statuses.length};
    } catch (error) {
        logDebug('fetchThreadBridgeStatus', getFullErrorMessage(error));
        return {error};
    }
}
