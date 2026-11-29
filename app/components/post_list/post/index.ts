// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React, {type ComponentProps, useContext} from 'react';
import {combineLatest} from 'rxjs';

import {observeCurrentUser} from '@queries/servers/user';

import {getPostObservables, type PostObservationProps, type PostObservedData} from './observables';
import {PostObservationCacheContext, type PostObservationCache} from './observation_cache';
import Post from './post';

import type {WithDatabaseArgs} from '@typings/database/database';

type RowProps = Omit<ComponentProps<typeof Post>, keyof PostObservedData> & {rowData: PostObservedData};
const ResolvedPost = ({rowData, ...props}: RowProps) => React.createElement(Post, {...props, ...rowData});

const withSystem = withObservables(['observationCache'], ({database, observationCache}: WithDatabaseArgs & {observationCache?: PostObservationCache}) => ({
    currentUser: observationCache?.currentUser ?? observeCurrentUser(database),
}));

const withPost = withObservables(
    ['currentUser', 'isCRTEnabled', 'post', 'previousPost', 'nextPost', 'location', 'observationCache'],
    (props: PostObservationProps & {observationCache?: PostObservationCache}) => {
        const cached = props.observationCache?.rows.get(props.post.id);
        const seed = cached?.props;
        const matches = seed && seed.database === props.database && seed.currentUser === props.currentUser &&
            seed.post === props.post && seed.previousPost === props.previousPost && seed.nextPost === props.nextPost &&
            seed.isCRTEnabled === props.isCRTEnabled && seed.location === props.location;
        return {
            rowData: matches ? cached.data : combineLatest(getPostObservables(props)),
        };
    },
);

const ObservedPost = withDatabase(withSystem(withPost(ResolvedPost)));
const PostWithCache = (props: ComponentProps<typeof ObservedPost>) => {
    const observationCache = useContext(PostObservationCacheContext);
    return React.createElement(ObservedPost, {...props, observationCache});
};

export default React.memo(PostWithCache);
