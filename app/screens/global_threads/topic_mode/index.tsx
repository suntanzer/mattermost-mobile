// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React, {useEffect, useState} from 'react';

import {observeTeammateNameDisplay} from '@queries/servers/user';
import {getTopicData, refreshTopics, subscribeTopics, summarizeTopics, threadsForTopic} from '@utils/topics';

import TopicHeader from './topic_header';
import TopicThreadsList from './topic_threads_list';

import type {WithDatabaseArgs} from '@typings/database/database';

const nextTick = (n: number) => n + 1;

type Props = {
    serverUrl: string;
    top: string;
    sub: string;
    teammateNameDisplay: string;
};

export function TopicMode({serverUrl, top, sub, teammateNameDisplay}: Props) {
    const [, setTick] = useState(0);
    useEffect(() => {
        refreshTopics(serverUrl);
        const bump = (url: string) => url === serverUrl && setTick(nextTick);
        return subscribeTopics(bump);
    }, [serverUrl]);

    const data = getTopicData(serverUrl);
    const summary = summarizeTopics(data.tree, data.assignments, new Set()).find((s) => s.name === top);
    if (!summary) {
        return null;
    }
    const threads = threadsForTopic(top, sub, data.assignments, data.catalog);
    return (
        <>
            <TopicHeader
                serverUrl={serverUrl}
                summary={summary}
                sub={sub}
            />
            <TopicThreadsList
                serverUrl={serverUrl}
                threads={threads}
                teammateNameDisplay={teammateNameDisplay}
            />
        </>
    );
}

const enhanced = withObservables([], ({database}: WithDatabaseArgs) => ({
    teammateNameDisplay: observeTeammateNameDisplay(database),
}));

export default withDatabase(enhanced(TopicMode));
