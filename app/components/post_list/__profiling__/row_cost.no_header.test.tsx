// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {profileRows, ROW_PROFILE_ENABLED} from './row_cost';

jest.mock('@components/post_list/post/header', () => () => null);
jest.mock('@components/post_list/post/header/header', () => () => null);

const maybe = ROW_PROFILE_ENABLED ? it : it.skip;

maybe('row cost: no_header', async () => {
    await profileRows('no_header');
}, 30000);
