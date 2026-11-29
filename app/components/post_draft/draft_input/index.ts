// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import {combineLatest} from 'rxjs';

import {observeScheduledPostEnabled} from '@queries/servers/scheduled_post';

import {getPostInputObservables} from '../post_input/observables';

import DraftInput from './draft_input';

import type {WithDatabaseArgs} from '@typings/database/database';

const enhanced = withObservables(['channelId'], ({database, channelId}: WithDatabaseArgs & {channelId: string}) => {
    const scheduledPostsEnabled = observeScheduledPostEnabled(database);
    return {
        scheduledPostsEnabled,
        postInputData: combineLatest(getPostInputObservables(database, channelId)),
    };
});

export default withDatabase(enhanced(DraftInput));
