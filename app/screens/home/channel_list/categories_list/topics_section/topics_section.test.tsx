// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act, fireEvent} from '@testing-library/react-native';
import React from 'react';
import {StyleSheet} from 'react-native';

import * as threadLocal from '@actions/local/thread';
import {renderWithEverything} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';
import * as topics from '@utils/topics';

import {TopicsSection} from './index';

import type {Database} from '@nozbe/watermelondb';

const serverUrl = 'https://topics-section.test.com';
let database: Database;

beforeAll(async () => {
    database = (await TestHelper.setupServerDatabase(serverUrl)).database;
});

beforeEach(() => {
    topics.resetTopicsForTests();
    jest.spyOn(topics, 'refreshTopics').mockResolvedValue();
    jest.spyOn(threadLocal, 'switchToGlobalThreads').mockResolvedValue({} as never);
    topics.setTopicData(serverUrl, {
        loaded: true,
        tree: [{name: 'SMG管理', children: ['Yim审批']}, {name: '服务器运维', children: []}],
        assignments: {t1: {primary: 'SMG管理/Yim审批'}, t2: {primary: 'SMG管理'}, t3: {primary: '服务器运维'}},
    });
});

afterEach(() => jest.restoreAllMocks());

it('lists top-level topics with counts, bold when unread, and opens topic mode', async () => {
    const {getByText, getByTestId} = renderWithEverything(<TopicsSection unreadIds={['t3']}/>, {database, serverUrl});
    expect(getByText('Topics')).toBeTruthy();
    expect(getByText('2')).toBeTruthy();
    expect(StyleSheet.flatten(getByText('服务器运维').props.style).fontWeight).toBe('600');
    expect(StyleSheet.flatten(getByText('SMG管理').props.style).fontWeight).not.toBe('600');

    await act(async () => fireEvent.press(getByTestId('channel_list.topics.SMG管理')));
    expect(topics.getActiveTopic()).toEqual({serverUrl, top: 'SMG管理', sub: ''});
    expect(threadLocal.switchToGlobalThreads).toHaveBeenCalledWith(serverUrl);
});

it('collapses to the active and unread topics only', async () => {
    const {getByTestId, queryByText} = renderWithEverything(<TopicsSection unreadIds={['t3']}/>, {database, serverUrl});
    await act(async () => fireEvent.press(getByTestId('channel_list.topics.header')));
    expect(queryByText('SMG管理')).toBeNull();
    expect(queryByText('服务器运维')).toBeTruthy();
    await act(async () => fireEvent.press(getByTestId('channel_list.topics.header')));
});

it('renders nothing before topics load', () => {
    topics.resetTopicsForTests();
    const {queryByTestId} = renderWithEverything(<TopicsSection unreadIds={[]}/>, {database, serverUrl});
    expect(queryByTestId('channel_list.topics')).toBeNull();
});
