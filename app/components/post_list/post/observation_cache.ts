// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {createContext} from 'react';

import type {PostObservationProps, PostObservedData} from './observables';
import type UserModel from '@typings/database/models/servers/user';
import type {Observable} from 'rxjs';

export type PostObservationCache = {
    currentUser: Observable<UserModel | undefined>;
    rows: Map<string, {
        props: PostObservationProps;
        data: Observable<PostObservedData>;
    }>;
};

export const PostObservationCacheContext = createContext<PostObservationCache | undefined>(undefined);
