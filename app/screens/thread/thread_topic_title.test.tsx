// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act, waitFor} from '@testing-library/react-native';
import React from 'react';
import {DeviceEventEmitter, StyleSheet} from 'react-native';

import * as threadActions from '@actions/remote/thread';
import {Events} from '@constants';
import {renderWithEverything} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';
import {clearThreadStatusesForTests, setThreadStatus} from '@utils/thread_status';

import ThreadStatusLine from './thread_status_line';
import ThreadTopicTitle from './thread_topic_title';

import type {Database} from '@nozbe/watermelondb';

const serverUrl = 'https://thread-title.test.com';
let database: Database;

beforeAll(async () => {
    const server = await TestHelper.setupServerDatabase(serverUrl);
    database = server.database;
    await server.operator.handleUsers({users: [TestHelper.fakeUser({id: 'botuser', username: 'aliclaude', is_bot: true})], prepareRecordsOnly: false});
});

beforeEach(() => {
    clearThreadStatusesForTests();
    jest.spyOn(threadActions, 'fetchThreadBridgeStatus').mockResolvedValue({count: 0});
});

afterEach(() => {
    jest.restoreAllMocks();
});

const render = (rootId = 'mx') => renderWithEverything(
    <ThreadTopicTitle
        topic='MX server'
        channelId='axi'
        rootId={rootId}
    />,
    {database, serverUrl},
);

it('keeps human typing beside the channel in a fixed row and filters other conversations', async () => {
    const {getByTestId, findByText, queryByText} = render();
    const rowStyle = () => StyleSheet.flatten(getByTestId('thread.title.status_row').props.style);
    const initialStyle = rowStyle();
    expect(initialStyle.height).toBe(24);
    const typing = {channelId: 'axi', rootId: 'mx', userId: 'human', username: 'Alex', now: 1};
    act(() => DeviceEventEmitter.emit(Events.USER_TYPING, {...typing, rootId: 'other'}));
    act(() => DeviceEventEmitter.emit(Events.USER_TYPING, typing));
    expect(await findByText('Alex is typing...')).toBeTruthy();
    expect(getByTestId('thread.title.typing')).toContainElement(getByTestId('thread.status.human_typing'));
    expect(rowStyle()).toEqual(initialStyle);
    expect(queryByText('Ali Claude is typing...')).toBeNull();
});

it('rotates bot typing and the running status', async () => {
    const {findByTestId, getByTestId} = renderWithEverything(
        <ThreadStatusLine
            channelId='axi'
            rootId='mx'
            rotateMs={400}
        />,
        {database, serverUrl},
    );
    act(() => {
        setThreadStatus(serverUrl, {thread_id: 'mx', channel_id: 'axi', bot_id: 'botuser', bot_name: 'aliclaude', snapshot: {active: {state: 'running', started_at: Date.now() - 200_000, activity: 'Bash: npm test'}}, updated_at: 1});
    });
    expect((await findByTestId('thread.status.running')).props.children).toBe('⚙ Running · 3 min · Bash: npm test');
    act(() => DeviceEventEmitter.emit(Events.USER_TYPING, {channelId: 'axi', rootId: 'mx', userId: 'botuser', username: 'aliclaude', now: 2}));
    await waitFor(() => expect(getByTestId('thread.status.bot_typing')).toBeTruthy(), {timeout: 2000});
    await waitFor(() => expect(getByTestId('thread.status.running')).toBeTruthy(), {timeout: 2000});
    await waitFor(() => expect(getByTestId('thread.status.bot_typing')).toBeTruthy(), {timeout: 2000});
});

it('pins waiting for an answer', async () => {
    const {findByText} = render();
    act(() => {
        setThreadStatus(serverUrl, {thread_id: 'mx', channel_id: 'axi', bot_id: 'botuser', bot_name: 'aliclaude', snapshot: {active: {state: 'waiting_input'}}, updated_at: 1});
    });
    expect(await findByText('❓ aliclaude is waiting for your answer')).toBeTruthy();
});
