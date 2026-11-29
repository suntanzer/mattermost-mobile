// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act, fireEvent} from '@testing-library/react-native';
import React from 'react';

import * as sheet from '@components/topics/options_sheet';
import {renderWithIntlAndTheme} from '@test/intl-test-helper';
import * as topics from '@utils/topics';

import TopicHeader from './topic_header';

const serverUrl = 'https://topic-header.test.com';
const summary = {name: 'SMG管理', count: 9, unread: 0, subs: [{name: 'Yim审批', count: 1}, {name: 'SMG商务', count: 3}, {name: '其他', count: 0}]};

afterEach(() => {
    jest.restoreAllMocks();
    topics.setActiveTopic(null);
});

it('shows the topic, a subtopic dropdown with counts, and goes back to all threads', async () => {
    const open = jest.spyOn(sheet, 'showOptionsSheet').mockImplementation(() => undefined);
    topics.setActiveTopic({serverUrl, top: 'SMG管理', sub: ''});
    const {getByText, getByTestId} = renderWithIntlAndTheme(
        <TopicHeader
            serverUrl={serverUrl}
            summary={summary}
            sub=''
        />,
    );
    expect(getByText('SMG管理')).toBeTruthy();
    expect(getByText('All (9)')).toBeTruthy();

    fireEvent.press(getByTestId('global_threads.topic.filter.button'));
    const args = open.mock.calls[0][1];
    expect(args.options.map((o) => o.label)).toEqual(['All (9)', 'Yim审批 (1)', 'SMG商务 (3)']);
    act(() => args.onSelect('SMG商务'));
    expect(topics.getActiveTopic()).toEqual({serverUrl, top: 'SMG管理', sub: 'SMG商务'});

    fireEvent.press(getByTestId('global_threads.topic.back'));
    expect(topics.getActiveTopic()).toBeNull();
});

it('has no dropdown when the topic has no subtopics in use', () => {
    const {queryByTestId} = renderWithIntlAndTheme(
        <TopicHeader
            serverUrl={serverUrl}
            summary={{name: '测试闲聊', count: 48, unread: 0, subs: []}}
            sub=''
        />,
    );
    expect(queryByTestId('global_threads.topic.filter.button')).toBeNull();
});
