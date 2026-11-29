// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {profileRows, ROW_PROFILE_ENABLED} from './row_cost';

jest.mock('@components/markdown/markdown_link', () => ({children}: {children: unknown}) => children);
jest.mock('@components/markdown/at_mention', () => {
    const {Text} = jest.requireActual('react-native');
    const react = jest.requireActual('react');
    return ({mentionName}: {mentionName: string}) => react.createElement(Text, null, `@${mentionName}`);
});
jest.mock('@components/markdown/channel_mention', () => {
    const {Text} = jest.requireActual('react-native');
    const react = jest.requireActual('react');
    return ({channelName}: {channelName: string}) => react.createElement(Text, null, `~${channelName}`);
});

const maybe = ROW_PROFILE_ENABLED ? it : it.skip;

maybe('row cost: no_md_entities', async () => {
    await profileRows('no_md_entities');
}, 30000);
