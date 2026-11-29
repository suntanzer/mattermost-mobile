// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {profileRows, ROW_PROFILE_ENABLED} from './row_cost';

const maybe = ROW_PROFILE_ENABLED ? it : it.skip;

maybe('row cost: warm (rows prepared ahead)', async () => {
    await profileRows('warm', {warm: true});
}, 30000);
