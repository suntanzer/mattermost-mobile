// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {waitFor} from '@testing-library/react-native';

import {switchToThread} from '@actions/local/thread';
import {fetchThreadUpdates} from '@actions/remote/post';
import DatabaseManager from '@database/manager';
import AppsManager from '@managers/apps_manager';
import {getPostById} from '@queries/servers/post';
import {getIsCRTEnabled} from '@queries/servers/thread';
import TestHelper from '@test/test_helper';

import {fetchAndSwitchToThread} from './thread';

jest.mock('@actions/local/thread');
jest.mock('@actions/remote/post');
jest.mock('@managers/apps_manager');
jest.mock('@queries/servers/post');
jest.mock('@queries/servers/thread');

const serverUrl = 'https://cached-thread.test';
const rootId = 'root-post';

beforeEach(async () => {
    jest.clearAllMocks();
    await DatabaseManager.init([serverUrl]);
    jest.mocked(getIsCRTEnabled).mockResolvedValue(false);
    jest.mocked(AppsManager.isAppsEnabled).mockResolvedValue(false);
});

afterEach(async () => {
    await DatabaseManager.destroyServerDatabase(serverUrl);
});

it('opens a cached thread while its remote refresh is still pending', async () => {
    jest.mocked(getPostById).mockResolvedValue(TestHelper.fakePostModel({id: rootId, deleteAt: 0}));
    let complete!: (value: {posts: Post[]}) => void;
    jest.mocked(fetchThreadUpdates).mockReturnValueOnce(new Promise((resolve) => {
        complete = resolve;
    }));
    const action = fetchAndSwitchToThread(serverUrl, rootId);
    try {
        await waitFor(() => expect(switchToThread).toHaveBeenCalledWith(serverUrl, rootId, false));
    } finally {
        complete({posts: []});
        await action;
    }
});

it('shares a pending entry refresh and permits another fetch after it finishes', async () => {
    jest.mocked(getPostById).mockResolvedValue(TestHelper.fakePostModel({id: rootId, deleteAt: 0}));
    let complete!: (value: {posts: Post[]}) => void;
    const pending = new Promise<{posts: Post[]}>((resolve) => {
        complete = resolve;
    });
    jest.mocked(fetchThreadUpdates).mockReturnValueOnce(pending).mockResolvedValueOnce({posts: []});
    try {
        await fetchAndSwitchToThread(serverUrl, rootId);
        await fetchAndSwitchToThread(serverUrl, rootId);
        expect(fetchThreadUpdates).toHaveBeenCalledTimes(1);
    } finally {
        complete({posts: []});
        await pending;
    }

    await fetchAndSwitchToThread(serverUrl, rootId);
    expect(fetchThreadUpdates).toHaveBeenCalledTimes(2);
});

it('waits for the first download when there is no cached root post', async () => {
    jest.mocked(getPostById).mockResolvedValue(undefined);
    let complete!: (value: {posts: Post[]}) => void;
    jest.mocked(fetchThreadUpdates).mockReturnValueOnce(new Promise((resolve) => {
        complete = resolve;
    }));
    const action = fetchAndSwitchToThread(serverUrl, rootId);
    await waitFor(() => expect(fetchThreadUpdates).toHaveBeenCalled());
    expect(switchToThread).not.toHaveBeenCalled();
    complete({posts: []});
    await action;
    expect(switchToThread).toHaveBeenCalledWith(serverUrl, rootId, false);
});

it('can open cached history when the remote refresh fails', async () => {
    jest.mocked(getPostById).mockResolvedValue(TestHelper.fakePostModel({id: rootId, deleteAt: 0}));
    jest.mocked(fetchThreadUpdates).mockResolvedValueOnce({error: new Error('offline')});
    await fetchAndSwitchToThread(serverUrl, rootId);
    expect(switchToThread).toHaveBeenCalledWith(serverUrl, rootId, false);
});

it('returns first-load errors without navigating to a nonexistent thread', async () => {
    jest.mocked(getPostById).mockResolvedValue(undefined);
    const error = new Error('offline');
    jest.mocked(fetchThreadUpdates).mockResolvedValueOnce({error});
    expect(await fetchAndSwitchToThread(serverUrl, rootId)).toEqual({error});
    expect(switchToThread).not.toHaveBeenCalled();
});
