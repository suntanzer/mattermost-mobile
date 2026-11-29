// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {profileRows, ROW_PROFILE_ENABLED} from './row_cost';

jest.mock('@components/post_list/post/body', () => {
    const {Text} = jest.requireActual('react-native');
    const react = jest.requireActual('react');
    return () => react.createElement(Text, null, 'Result: see');
});

const maybe = ROW_PROFILE_ENABLED ? it : it.skip;

maybe('row cost: no_body', async () => {
    await profileRows('no_body');
}, 30000);
