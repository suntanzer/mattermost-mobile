// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';

import {observeThreadRowData} from './row_data';
import Thread from './thread';

import type {WithDatabaseArgs} from '@typings/database/database';
import type ThreadModel from '@typings/database/models/servers/thread';

const enhanced = withObservables([], ({database, thread}: WithDatabaseArgs & {thread: ThreadModel}) => ({
    ...observeThreadRowData(database, thread.id),
    thread: thread.observe(),
}));

export default withDatabase(enhanced(Thread));
