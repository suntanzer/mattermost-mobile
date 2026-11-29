// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act, render} from '@testing-library/react-native';
import React, {type ComponentProps} from 'react';
import {Platform} from 'react-native';

import NavigationHeader from '@components/navigation_header';
import {useChannelSwitch} from '@hooks/channel_switch';
import {useIsTablet} from '@hooks/device';

import Channel from './channel';
import ChannelContent from './channel_content';
import ChannelHeader from './header';

jest.mock('@components/navigation_header', () => 'NavigationHeader');
jest.mock('@actions/app/global');
jest.mock('@actions/remote/post');
jest.mock('@calls/components/floating_call_container', () => 'FloatingCallContainer');
jest.mock('@components/freeze_screen', () => ({children}: {children: React.ReactNode}) => children);
jest.mock('@context/server', () => ({useServerUrl: () => 'https://cache.test'}));
jest.mock('@hooks/android_back_handler');
jest.mock('@hooks/channel_switch');
jest.mock('@hooks/device');
jest.mock('@hooks/header', () => ({useDefaultHeaderHeight: () => 44}));
jest.mock('@hooks/team_switch', () => ({useTeamSwitch: () => false}));
jest.mock('@hooks/use_screen_visibility', () => ({useIsScreenVisible: () => true}));
jest.mock('./channel_content', () => 'ChannelContent');
jest.mock('./header', () => 'ChannelHeader');
jest.mock('./use_gm_as_dm_notice');

const props: ComponentProps<typeof Channel> = {
    channelId: 'cached-channel',
    showJoinCallBanner: false,
    isInACall: false,
    isCallsEnabledInChannel: false,
    groupCallsAllowed: false,
    showIncomingCalls: false,
    dismissedGMasDMNotice: [],
    currentUserId: 'user',
    channelType: 'O',
    hasGMasDMFeature: false,
    includeChannelBanner: false,
    scheduledPostCount: 0,
};

beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    jest.mocked(useIsTablet).mockReturnValue(false);
    jest.mocked(useChannelSwitch).mockReturnValue(false);
});

it('keeps phone messages mounted while a channel switch is starting', () => {
    const {UNSAFE_getByType: getByType, rerender} = render(<Channel {...props}/>);
    const cachedContent = getByType(ChannelContent);
    jest.mocked(useChannelSwitch).mockReturnValue(true);
    rerender(<Channel {...props}/>);
    expect(getByType(ChannelContent)).toBe(cachedContent);
});

it('preserves the tablet switch guard', () => {
    jest.mocked(useIsTablet).mockReturnValue(true);
    jest.mocked(useChannelSwitch).mockReturnValue(true);
    const {UNSAFE_queryByType: queryByType} = render(<Channel {...props}/>);
    expect(queryByType(ChannelContent)).toBeNull();
});

it('does not render messages without an active channel', () => {
    const {UNSAFE_queryByType: queryByType} = render(
        <Channel
            {...props}
            channelId=''
        />,
    );
    expect(queryByType(ChannelContent)).toBeNull();
});

it('does not reuse a header observer holding the previous channel title for a new channel', () => {
    const {UNSAFE_getByType: getByType, rerender} = render(<Channel {...props}/>);
    const oldHeader = getByType(ChannelHeader);
    rerender(
        <Channel
            {...props}
            channelId='other-channel'
        />,
    );
    expect(getByType(ChannelHeader)).not.toBe(oldHeader);
    expect(getByType(ChannelHeader).props.channelId).toBe('other-channel');
});

it('updates the same navigation bar when full data arrives, and ignores old-channel callbacks', () => {
    const {UNSAFE_getByType: getByType, UNSAFE_getAllByType: getAllByType, rerender} = render(
        <Channel
            {...props}
            channelSummary={{id: props.channelId, displayName: 'Cached channel'}}
        />,
    );
    const bar = getByType(NavigationHeader);
    expect(bar.props.title).toBe('Cached channel');
    expect(bar.props.subtitle).toBe(' ');
    const oldUpdate = getByType(ChannelHeader).props.onNavigationHeaderChange;
    act(() => oldUpdate(props.channelId, {title: 'Resolved channel', subtitle: '3 members'}));
    expect(getAllByType(NavigationHeader)).toHaveLength(1);
    expect(getByType(NavigationHeader)).toBe(bar);
    expect(bar.props.title).toBe('Resolved channel');
    rerender(
        <Channel
            {...props}
            channelId='other'
            channelSummary={{id: 'other', displayName: 'Other channel'}}
        />,
    );
    expect(getByType(NavigationHeader)).toBe(bar);
    expect(bar.props.title).toBe('Other channel');
    act(() => getByType(ChannelHeader).props.onNavigationHeaderChange('other', {title: 'Resolved other', subtitle: '2 members'}));
    expect(bar.props.title).toBe('Resolved other');
    act(() => oldUpdate(props.channelId, {title: 'STALE'}));
    expect(getAllByType(NavigationHeader)).toHaveLength(1);
    expect(getByType(NavigationHeader)).toBe(bar);
    expect(bar.props.title).toBe('Resolved other');
});
