// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React, {type ComponentProps} from 'react';
import {of as of$, Subject} from 'rxjs';

import {Screens} from '@constants';
import {renderWithEverything, waitFor} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import {getPostInputObservables} from '../post_input/observables';

import ConnectedDraftInput from './index';

jest.mock('../post_input/observables', () => ({getPostInputObservables: jest.fn()}));
jest.mock('../post_input', () => 'ObservedPostInput');
jest.mock('../post_input/post_input', () => 'ResolvedPostInput');
jest.mock('../quick_actions', () => 'QuickActions');
jest.mock('../send_button', () => 'SendAction');
jest.mock('../uploads', () => 'Uploads');
jest.mock('../voice_recorder', () => 'VoiceRecorder');
jest.mock('@hooks/persistent_notification_props', () => ({
    usePersistentNotificationProps: () => ({persistentNotificationsEnabled: false, noMentionsError: false, mentionsList: []}),
}));

it('waits for the real text input before mounting a measurable composer', async () => {
    const {database} = await TestHelper.setupServerDatabase();
    const memberCount = new Subject<number>();
    jest.mocked(getPostInputObservables).mockReturnValue({
        membersInChannel: memberCount,
        channelDisplayName: of$('Cached channel'),
        timeBetweenUserTypingUpdatesMilliseconds: of$(5000),
        enableUserTypingMessage: of$(true),
        maxNotificationsPerChannel: of$(1000),
    });
    const props: ComponentProps<typeof ConnectedDraftInput> = {
        testID: 'draft',
        channelId: TestHelper.basicChannel!.id,
        currentUserId: TestHelper.basicUser!.id,
        postPriority: {priority: ''},
        updatePostPriority: jest.fn(),
        updatePostBoRStatus: jest.fn(),
        persistentNotificationInterval: 0,
        persistentNotificationMaxRecipients: 0,
        updateCursorPosition: jest.fn(),
        cursorPosition: 0,
        sendMessage: jest.fn(),
        canSend: true,
        maxMessageLength: 4000,
        files: [],
        value: 'Cached draft',
        uploadFileError: null,
        updateValue: jest.fn(),
        addFiles: jest.fn(),
        updatePostInputTop: jest.fn(),
        setIsFocused: jest.fn(),
        location: Screens.CHANNEL,
    };
    try {
        const screen = renderWithEverything(<ConnectedDraftInput {...props}/>, {database});
        const {UNSAFE_getByType: getByType, UNSAFE_queryByType: queryByType} = screen;
        await waitFor(() => expect(getPostInputObservables).toHaveBeenCalledTimes(1));
        expect(screen.queryByTestId('draft')).toBeNull();
        const inputType = 'ResolvedPostInput' as unknown as React.ComponentType;
        act(() => memberCount.next(2));
        await waitFor(() => expect(screen.getByTestId('draft')).toBeTruthy());
        const input = getByType(inputType);
        expect(input.props.value).toBe('Cached draft');
        expect(input.props.channelDisplayName).toBe('Cached channel');
        expect(queryByType('ObservedPostInput' as unknown as React.ComponentType)).toBeNull();
        act(() => memberCount.next(3));
        expect(getByType(inputType)).toBe(input);
        expect(input.props.membersInChannel).toBe(3);
    } finally {
        memberCount.complete();
        await TestHelper.tearDown();
    }
});
