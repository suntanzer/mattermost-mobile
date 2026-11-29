// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React from 'react';

import {getPostInputObservables} from './observables';
import PostInput from './post_input';

import type {WithDatabaseArgs} from '@typings/database/database';

type OwnProps = {
    channelId: string;
}

const enhanced = withObservables(['channelId'], ({database, channelId}: WithDatabaseArgs & OwnProps) => getPostInputObservables(database, channelId));

export default React.memo(withDatabase(enhanced(PostInput)));
